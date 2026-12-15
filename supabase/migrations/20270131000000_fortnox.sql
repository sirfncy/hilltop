-- =====================================================================
-- Fortnox-koppling
--
--  En koppling för hela företaget, som admin gör under Fakturering.
--  Nycklarna (access/refresh token) sparas krypterade i fortnox_connection.
--  Tabellen har inga regler för inloggade – bara servern (service role) läser och skriver den,
--  efter att själv ha kontrollerat att du är admin eller projektledare.
--
--  Skicka: en godkänd faktura skapas i Fortnox (som ej bokförd faktura). Hilltop sparar
--  Fortnox fakturanummer och flyttar fakturan till Skickade. Medan den skickas är den
--  "låst" (fortnox_status = 'sending') så att den inte kan skickas två gånger eller öppnas igen.
-- =====================================================================

create table if not exists public.fortnox_connection (
  id                  int primary key default 1 check (id = 1),
  access_token        text not null,
  refresh_token       text not null,
  expires_at          timestamptz not null,
  scope               text,
  company_name        text,
  organization_number text,
  connected_by        uuid references public.profiles(id) on delete set null,
  connected_at        timestamptz not null default now(),
  refreshed_at        timestamptz,
  -- Bara en förnyelse åt gången: Fortnox refresh token går bara att använda en gång
  refresh_lock_until  timestamptz,
  -- Sätts när Fortnox inte längre godtar kopplingen (t.ex. utgången) – admin behöver koppla igen
  last_error          text
);
create index if not exists fortnox_connection_connected_by_idx on public.fortnox_connection (connected_by);

alter table public.fortnox_connection enable row level security;
revoke all on public.fortnox_connection from anon, authenticated;

-- Artikel i Fortnox för tidsrader (valfri – utan den används Fortnox standardkonto)
alter table public.app_settings add column if not exists fortnox_article_number text;

-- ---------- Fakturor: skickstatus mot Fortnox ----------
alter table public.invoices
  add column if not exists fortnox_status     text check (fortnox_status in ('sending', 'sent', 'error')),
  add column if not exists fortnox_error      text,
  add column if not exists fortnox_claimed_at timestamptz;

-- Börja skicka: bara admin, bara godkända fakturor som inte redan är på väg.
-- En sändning som fastnat (äldre än 5 minuter) får tas om – Fortnox kollas då först efter en dubblett.
create or replace function public.invoice_fortnox_claim(p_invoice uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then
    raise exception 'Bara admin kan skicka fakturor' using errcode = 'P0001';
  end if;
  update public.invoices
     set fortnox_status = 'sending', fortnox_error = null, fortnox_claimed_at = now()
   where id = p_invoice and status = 'klar'
     and (fortnox_status is null or fortnox_status = 'error'
          or (fortnox_status = 'sending' and fortnox_claimed_at < now() - interval '5 minutes'));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.invoice_fortnox_claim(uuid) from public, anon;
grant execute on function public.invoice_fortnox_claim(uuid) to authenticated;

-- Resultatet: Fortnox fakturanummer (skickad) eller ett fel (fakturan stannar som godkänd)
create or replace function public.invoice_fortnox_result(p_invoice uuid, p_document_number text, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Bara admin kan skicka fakturor' using errcode = 'P0001';
  end if;
  if p_document_number is not null then
    update public.invoices
       set status = 'skickad', sent_by = auth.uid(), sent_at = now(),
           fortnox_document_number = left(p_document_number, 40), fortnox_status = 'sent', fortnox_error = null
     where id = p_invoice and status = 'klar';
  else
    update public.invoices
       set fortnox_status = 'error', fortnox_error = left(coalesce(p_error, 'Okänt fel'), 500)
     where id = p_invoice and status = 'klar';
  end if;
end $$;
revoke execute on function public.invoice_fortnox_result(uuid, text, text) from public, anon;
grant execute on function public.invoice_fortnox_result(uuid, text, text) to authenticated;

-- En faktura som håller på att skickas kan inte öppnas igen
create or replace function public.invoice_reopen(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'klar' then
    raise exception 'Bara godkända fakturor som inte är skickade kan öppnas igen' using errcode = 'P0001';
  end if;
  if inv.fortnox_status = 'sending' and inv.fortnox_claimed_at > now() - interval '5 minutes' then
    raise exception 'Fakturan skickas till Fortnox just nu' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoices where project_id = inv.project_id and status = 'utkast') then
    raise exception 'Kunden har redan ett utkast – godkänn eller ta bort det först' using errcode = 'P0001';
  end if;
  update public.invoices set status = 'utkast', approved_by = null, approved_at = null,
         fortnox_status = null, fortnox_error = null, fortnox_claimed_at = null
   where id = p_invoice;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set locked = false where invoice_id = p_invoice;
  perform set_config('hilltop.billing', 'off', true);
  -- Raderna räknas om med dagens tid och timpriser (en gång, inte per tidpost)
  perform public.invoice_rebuild(p_invoice);
end $$;
revoke execute on function public.invoice_reopen(uuid) from public, anon;
grant execute on function public.invoice_reopen(uuid) to authenticated;

-- Markera som skickad för hand (utan Fortnox) hoppar över fakturor som håller på att skickas
create or replace function public.invoice_mark_sent(p_invoices uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then
    raise exception 'Bara admin kan skicka fakturor' using errcode = 'P0001';
  end if;
  update public.invoices set status = 'skickad', sent_by = auth.uid(), sent_at = now(), fortnox_error = null
   where id = any (p_invoices) and status = 'klar'
     and not (coalesce(fortnox_status, '') = 'sending' and fortnox_claimed_at > now() - interval '5 minutes');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.invoice_mark_sent(uuid[]) from public, anon;
grant execute on function public.invoice_mark_sent(uuid[]) to authenticated;
