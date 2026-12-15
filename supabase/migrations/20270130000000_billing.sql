-- =====================================================================
-- Fakturering
--
--  Flöde i fyra steg:  Underlag → Granska (utkast) → Godkänd → Skickad
--
--  Vem:     Admin ser och gör allt. Kundens projektledare
--           (projects.project_manager_id) ser och förbereder fakturor för
--           sina egna kunder: skapar utkast, granskar och godkänner.
--           Bara admin markerar en faktura som skickad (senare: skickar
--           den till Fortnox).
--  Tid:     Godkänd, debiterbar tid på en debiterbar kund hamnar i
--           underlaget. Tid före "Fakturering från" (app_settings) räknas
--           som redan fakturerad (i Severa). Delprojekt med timpris 0 kr
--           faktureras aldrig.
--           En tidpost kan ligga på högst en faktura (invoice_id). Den kan
--           pausas (billing_hold) så att den väntar till en senare faktura,
--           och få ett annat antal debiterade timmar (invoice_hours) än de
--           arbetade – utan att den anställdas tid eller flex ändras.
--           Tiden låses när fakturan godkänns och låses upp om den öppnas igen.
--  Rader:   Tidsrader räknas fram av databasen (invoice_rebuild) utifrån
--           tidposterna och vald gruppering. Egna rader (fastpris, utlägg)
--           läggs till för hand. Raderna fryses när fakturan godkänns.
--  Fortnox: kundnummer per kund och Fortnox dokumentnummer per faktura
--           finns förberedda för kopplingen.
--
--  Rollen "ekonomi" tas bort (ingen ska ha den längre).
-- =====================================================================

-- ---------- Rollen ekonomi tas bort ----------
-- Värdet kan inte tas bort ur enum-typen utan att bygga om alla regler som använder den,
-- så i stället får ingen profil ha rollen.
update public.profiles set role = 'medarbetare' where role = 'ekonomi';
do $$ begin
  alter table public.profiles add constraint profiles_role_no_ekonomi check (role <> 'ekonomi');
exception when duplicate_object then null; end $$;

-- ---------- Inställning: från vilket datum Hilltop fakturerar ----------
alter table public.app_settings add column if not exists billing_start_date date not null default date '2026-12-01';

-- ---------- Vem får fakturera en kund ----------
create or replace function public.billing_can(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.projects where id = p and project_manager_id = auth.uid())
$$;

-- Kunderna den inloggade är projektledare för (för läsregler: räknas en gång per fråga)
create or replace function public.billing_project_ids()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.projects where project_manager_id = auth.uid()
$$;

revoke execute on function public.billing_can(uuid) from public, anon;
grant execute on function public.billing_can(uuid) to authenticated;
revoke execute on function public.billing_project_ids() from public, anon;
grant execute on function public.billing_project_ids() to authenticated;

create index if not exists projects_project_manager_idx on public.projects (project_manager_id);

-- ---------- Faktureringsuppgifter per kund ----------
create table if not exists public.project_billing (
  project_id              uuid primary key references public.projects(id) on delete cascade,
  fortnox_customer_number text,
  your_reference          text,
  order_reference         text,
  payment_terms_days      int  not null default 30 check (payment_terms_days between 0 and 365),
  invoice_text            text,
  grouping                text not null default 'work_type' check (grouping in ('project', 'work_type', 'person')),
  updated_at              timestamptz not null default now()
);

drop trigger if exists project_billing_updated_at on public.project_billing;
create trigger project_billing_updated_at before update on public.project_billing
  for each row execute function public.set_updated_at();

alter table public.project_billing enable row level security;
drop policy if exists "project_billing_read" on public.project_billing;
create policy "project_billing_read" on public.project_billing for select to authenticated
  using ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[]));
drop policy if exists "project_billing_insert" on public.project_billing;
create policy "project_billing_insert" on public.project_billing for insert to authenticated
  with check ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[]));
drop policy if exists "project_billing_update" on public.project_billing;
create policy "project_billing_update" on public.project_billing for update to authenticated
  using ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[]))
  with check ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[]));
grant select, insert, update on public.project_billing to authenticated;

-- ---------- Fakturor (tabellen fanns sedan start men har inte använts) ----------
alter table public.invoices
  add column if not exists invoice_date            date,
  add column if not exists payment_terms_days      int not null default 30 check (payment_terms_days between 0 and 365),
  add column if not exists your_reference          text,
  add column if not exists order_reference         text,
  add column if not exists invoice_text            text,
  add column if not exists grouping                text not null default 'work_type',
  add column if not exists currency                text not null default 'SEK',
  add column if not exists vat_rate                numeric(4,2) not null default 25,
  add column if not exists fortnox_customer_number text,
  add column if not exists fortnox_document_number text,
  add column if not exists approved_by             uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at             timestamptz,
  add column if not exists sent_by                 uuid references public.profiles(id) on delete set null,
  add column if not exists sent_at                 timestamptz;

do $$ begin
  alter table public.invoices add constraint invoices_grouping_check check (grouping in ('project', 'work_type', 'person'));
exception when duplicate_object then null; end $$;

update public.invoices set amount = 0 where amount is null;
alter table public.invoices alter column amount set default 0;
alter table public.invoices alter column amount set not null;

-- Högst ett utkast per kund åt gången – tid är antingen fri, på utkastet eller fakturerad
create unique index if not exists invoices_one_draft_per_project on public.invoices (project_id) where status = 'utkast';
create index if not exists invoices_project_status_idx on public.invoices (project_id, status);

-- ---------- Fakturarader ----------
create table if not exists public.invoice_rows (
  id             uuid primary key default gen_random_uuid(),
  invoice_id     uuid not null references public.invoices(id) on delete cascade,
  kind           text not null check (kind in ('time', 'manual')),
  position       int  not null default 0,
  description    text not null default '',
  quantity       numeric(10,2) not null default 1,
  unit           text not null default 'st',
  -- null = timpris saknas (bara tidsrader); fakturan kan inte godkännas då
  unit_price     numeric(12,2),
  subproject_id  uuid references public.subprojects(id) on delete set null,
  work_type_id   uuid references public.work_types(id) on delete set null,
  user_id        uuid references public.profiles(id) on delete set null,
  -- Fortnox-artikel (sätts när kopplingen finns)
  article_number text,
  created_at     timestamptz not null default now()
);
create index if not exists invoice_rows_invoice_idx on public.invoice_rows (invoice_id, position);
create index if not exists invoice_rows_subproject_idx on public.invoice_rows (subproject_id);
create index if not exists invoice_rows_work_type_idx on public.invoice_rows (work_type_id);
create index if not exists invoice_rows_user_idx on public.invoice_rows (user_id);

-- ---------- Tidposternas koppling till fakturor ----------
alter table public.time_entries
  add column if not exists invoice_id    uuid references public.invoices(id) on delete set null,
  add column if not exists invoice_hours numeric(5,2) check (invoice_hours is null or (invoice_hours >= 0 and invoice_hours <= 24)),
  add column if not exists billing_hold  boolean not null default false;
create index if not exists time_entries_invoice_idx on public.time_entries (invoice_id);
create index if not exists time_entries_billing_idx on public.time_entries (project_id, date) where invoice_id is null and billable and status = 'approved';

-- ---------- Rättigheter: fakturor och rader ----------
alter table public.invoices enable row level security;
alter table public.invoice_rows enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('invoices', 'invoice_rows') loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "invoices_read" on public.invoices for select to authenticated
  using ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[]));
-- Uppgifterna på fakturan ändras bara medan den är ett utkast. Status, belopp m.m. ändras bara av funktionerna nedan.
create policy "invoices_update" on public.invoices for update to authenticated
  using (status = 'utkast' and ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[])))
  with check (status = 'utkast' and ((select public.is_admin()) or project_id = any ((select public.billing_project_ids())::uuid[])));

revoke insert, update, delete on public.invoices from authenticated;
grant select on public.invoices to authenticated;
grant update (invoice_date, payment_terms_days, your_reference, order_reference, invoice_text, grouping) on public.invoices to authenticated;

create policy "invoice_rows_read" on public.invoice_rows for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
);
-- Egna rader (fastpris, utlägg) läggs till, ändras och tas bort medan fakturan är ett utkast
create policy "invoice_rows_insert" on public.invoice_rows for insert to authenticated with check (
  kind = 'manual' and exists (select 1 from public.invoices i where i.id = invoice_id and i.status = 'utkast'
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
);
create policy "invoice_rows_update" on public.invoice_rows for update to authenticated using (
  kind = 'manual' and exists (select 1 from public.invoices i where i.id = invoice_id and i.status = 'utkast'
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
) with check (kind = 'manual');
create policy "invoice_rows_delete" on public.invoice_rows for delete to authenticated using (
  kind = 'manual' and exists (select 1 from public.invoices i where i.id = invoice_id and i.status = 'utkast'
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
);
grant select, insert, delete on public.invoice_rows to authenticated;
grant update (description, quantity, unit, unit_price, position) on public.invoice_rows to authenticated;

-- Projektledaren ser tiden på sina kunder (för att granska underlaget)
drop policy if exists "time_read_billing" on public.time_entries;
create policy "time_read_billing" on public.time_entries for select to authenticated
  using (project_id = any ((select public.billing_project_ids())::uuid[]));

-- ---------- Beloppet följer raderna ----------
create or replace function public.invoice_sync_amount()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update public.invoices
     set amount = coalesce((select round(sum(quantity * coalesce(unit_price, 0)), 2) from public.invoice_rows where invoice_id = v_id), 0)
   where id = v_id;
  return null;
end $$;
revoke execute on function public.invoice_sync_amount() from public, anon, authenticated;

drop trigger if exists invoice_rows_sync_amount on public.invoice_rows;
create trigger invoice_rows_sync_amount after insert or update or delete on public.invoice_rows
  for each row execute function public.invoice_sync_amount();

-- ---------- Tidsraderna räknas fram ur tidposterna ----------
create or replace function public.invoice_rebuild(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_grouping text;
begin
  select grouping into v_grouping from public.invoices where id = p_invoice and status = 'utkast';
  if not found then return; end if;

  delete from public.invoice_rows where invoice_id = p_invoice and kind = 'time';

  insert into public.invoice_rows (invoice_id, kind, position, description, quantity, unit, unit_price, subproject_id, work_type_id, user_id)
  select p_invoice, 'time',
         row_number() over (order by g.sub_name nulls first, g.part_name nulls first),
         coalesce(nullif(concat_ws(' – ', g.sub_name, g.part_name), ''), 'Konsulttimmar'),
         g.qty, 'h', g.rate, g.subproject_id, g.work_type_id, g.user_id
    from (
      select e.subproject_id,
             case when v_grouping = 'work_type' then e.work_type_id end as work_type_id,
             case when v_grouping = 'person' then e.user_id end as user_id,
             s.name as sub_name,
             case v_grouping when 'work_type' then w.name when 'person' then pr.full_name end as part_name,
             coalesce(s.hourly_rate, p.hourly_rate) as rate,
             sum(coalesce(e.invoice_hours, e.hours)) as qty
        from public.time_entries e
        join public.projects p on p.id = e.project_id
        left join public.subprojects s on s.id = e.subproject_id
        left join public.work_types w on w.id = e.work_type_id
        left join public.profiles pr on pr.id = e.user_id
       where e.invoice_id = p_invoice
       group by e.subproject_id, s.name,
                case when v_grouping = 'work_type' then e.work_type_id end,
                case when v_grouping = 'person' then e.user_id end,
                case v_grouping when 'work_type' then w.name when 'person' then pr.full_name end,
                coalesce(s.hourly_rate, p.hourly_rate)
    ) g
   where g.qty > 0;

  -- Egna rader hamnar efter tidsraderna
  update public.invoice_rows r set position = 1000 + sub.n
    from (select id, row_number() over (order by position, created_at) as n from public.invoice_rows where invoice_id = p_invoice and kind = 'manual') sub
   where r.id = sub.id;

  -- Inga rader alls: beloppet blir 0 (triggern körs inte när inget raderas eller läggs till)
  update public.invoices set amount = coalesce((select round(sum(quantity * coalesce(unit_price, 0)), 2) from public.invoice_rows where invoice_id = p_invoice), 0)
   where id = p_invoice;
end $$;
revoke execute on function public.invoice_rebuild(uuid) from public, anon, authenticated;

-- Grupperingen byts på utkastet → raderna räknas om
create or replace function public.invoices_after_grouping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.invoice_rebuild(new.id);
  return null;
end $$;
revoke execute on function public.invoices_after_grouping() from public, anon, authenticated;

drop trigger if exists invoices_grouping_rebuild on public.invoices;
create trigger invoices_grouping_rebuild after update of grouping on public.invoices
  for each row when (new.grouping is distinct from old.grouping) execute function public.invoices_after_grouping();

-- ---------- Tidposter: skydd och följdändringar ----------
-- Fakturakopplingen ändras bara av faktureringsfunktionerna (de sätter hilltop.billing = on).
-- Flyttas tiden till en annan kund, blir den ej debiterbar eller inte längre godkänd, lämnar den utkastet.
create or replace function public.time_entries_billing_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Tid på en godkänd eller skickad faktura står still – även för admin – tills fakturan öppnas igen
  if tg_op in ('UPDATE', 'DELETE') and old.invoice_id is not null and old.locked
     and coalesce(current_setting('hilltop.billing', true), '') <> 'on' then
    if tg_op = 'DELETE'
       or new.hours is distinct from old.hours or new.date is distinct from old.date
       or new.project_id is distinct from old.project_id or new.subproject_id is distinct from old.subproject_id
       or new.work_type_id is distinct from old.work_type_id or new.user_id is distinct from old.user_id
       or new.billable is distinct from old.billable or new.status is distinct from old.status then
      raise exception 'Tiden ligger på en godkänd faktura och kan inte ändras' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if coalesce(current_setting('hilltop.billing', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      new.invoice_id := null; new.invoice_hours := null; new.billing_hold := false;
    elsif new.invoice_id is distinct from old.invoice_id
       or new.invoice_hours is distinct from old.invoice_hours
       or new.billing_hold is distinct from old.billing_hold then
      raise exception 'Fakturakopplingen ändras under Fakturering' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.invoice_id is not null
     and (new.project_id is distinct from old.project_id or not new.billable or new.status <> 'approved') then
    new.invoice_id := null;
    new.invoice_hours := null;
  end if;
  return new;
end $$;
revoke execute on function public.time_entries_billing_guard() from public, anon, authenticated;

drop trigger if exists time_entries_billing_guard on public.time_entries;
create trigger time_entries_billing_guard before insert or update or delete on public.time_entries
  for each row execute function public.time_entries_billing_guard();

-- Ändras tid som ligger på ett utkast (timmar, delprojekt, arbetstyp …) räknas utkastets rader om
create or replace function public.time_entries_billing_rebuild()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('hilltop.billing', true), '') = 'on' then return null; end if;
  if tg_op in ('UPDATE', 'DELETE') and old.invoice_id is not null then
    perform public.invoice_rebuild(old.invoice_id);
  end if;
  if tg_op = 'UPDATE' and new.invoice_id is not null and new.invoice_id is distinct from old.invoice_id then
    perform public.invoice_rebuild(new.invoice_id);
  end if;
  return null;
end $$;
revoke execute on function public.time_entries_billing_rebuild() from public, anon, authenticated;

drop trigger if exists time_entries_billing_rebuild on public.time_entries;
create trigger time_entries_billing_rebuild after update or delete on public.time_entries
  for each row execute function public.time_entries_billing_rebuild();

-- ---------- Hjälp: tid som är redo att faktureras för en kund ----------
create or replace function public.billing_ready_entries(p_project uuid, p_to date)
returns setof uuid language sql stable security definer set search_path = public as $$
  select e.id
    from public.time_entries e
    join public.projects p on p.id = e.project_id
    left join public.subprojects s on s.id = e.subproject_id
   where e.project_id = p_project
     and p.billable
     and e.status = 'approved'
     and e.billable
     and e.invoice_id is null
     and not e.billing_hold
     and not e.locked
     and e.date <= p_to
     and e.date >= (select billing_start_date from public.app_settings where id = 1)
     and coalesce(s.hourly_rate, p.hourly_rate, -1) <> 0
$$;
revoke execute on function public.billing_ready_entries(uuid, date) from public, anon, authenticated;

-- ---------- Steg 1: översikt över underlaget ----------
-- En rad per kund du får fakturera: redo tid, pausad tid, tid som saknar timpris och tidsförslag som inte är godkända.
create or replace function public.billing_overview(p_to date)
returns table (
  project_id      uuid,
  ready_hours     numeric,
  ready_amount    numeric,
  missing_rate_hours numeric,
  held_hours      numeric,
  pending_hours   numeric,
  oldest_date     date,
  draft_id        uuid
) language sql stable security definer set search_path = public as $$
  with start as (select billing_start_date as d from public.app_settings where id = 1),
  mine as (
    select p.* from public.projects p
     where p.billable and (public.is_admin() or p.project_manager_id = auth.uid())
  ),
  base as (
    select e.project_id, e.hours, e.billing_hold, e.date, e.status, e.invoice_id, e.locked,
           coalesce(s.hourly_rate, m.hourly_rate) as rate
      from public.time_entries e
      join mine m on m.id = e.project_id
      left join public.subprojects s on s.id = e.subproject_id
     where e.billable and e.date <= p_to and e.date >= (select d from start)
       and e.invoice_id is null and not e.locked
       and e.status in ('approved', 'pending')
       and coalesce(s.hourly_rate, m.hourly_rate, -1) <> 0
  )
  select m.id,
         coalesce(sum(b.hours) filter (where b.status = 'approved' and not b.billing_hold), 0),
         coalesce(sum(b.hours * coalesce(b.rate, 0)) filter (where b.status = 'approved' and not b.billing_hold), 0),
         coalesce(sum(b.hours) filter (where b.status = 'approved' and not b.billing_hold and b.rate is null), 0),
         coalesce(sum(b.hours) filter (where b.status = 'approved' and b.billing_hold), 0),
         coalesce(sum(b.hours) filter (where b.status = 'pending'), 0),
         min(b.date) filter (where b.status = 'approved' and not b.billing_hold),
         (select i.id from public.invoices i where i.project_id = m.id and i.status = 'utkast' limit 1)
    from mine m
    left join base b on b.project_id = m.id
   group by m.id
$$;
revoke execute on function public.billing_overview(date) from public, anon;
grant execute on function public.billing_overview(date) to authenticated;

-- ---------- Steg 1 → 2: skapa utkast ----------
create or replace function public.invoice_create(p_project uuid, p_from date, p_to date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  b public.project_billing;
begin
  if not public.billing_can(p_project) then
    raise exception 'Du kan bara fakturera kunder där du är projektledare' using errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Ogiltig period' using errcode = 'P0001';
  end if;
  select id into v_id from public.invoices where project_id = p_project and status = 'utkast';
  if v_id is not null then return v_id; end if;

  select * into b from public.project_billing where project_id = p_project;
  insert into public.invoices (project_id, period_start, period_end, status, invoice_date, payment_terms_days,
                               your_reference, order_reference, invoice_text, grouping, fortnox_customer_number, created_by)
  values (p_project, p_from, p_to, 'utkast', null, coalesce(b.payment_terms_days, 30),
          b.your_reference, b.order_reference, b.invoice_text, coalesce(b.grouping, 'work_type'), b.fortnox_customer_number, auth.uid())
  returning id into v_id;

  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_id = v_id where id in (select public.billing_ready_entries(p_project, p_to));
  perform set_config('hilltop.billing', 'off', true);

  perform public.invoice_rebuild(v_id);
  return v_id;
end $$;
revoke execute on function public.invoice_create(uuid, date, date) from public, anon;
grant execute on function public.invoice_create(uuid, date, date) to authenticated;

-- Hämta in tid som tillkommit (t.o.m. periodens slut) och räkna om raderna med dagens timpriser
create or replace function public.invoice_refresh(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Bara utkast kan uppdateras' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_id = p_invoice where id in (select public.billing_ready_entries(inv.project_id, inv.period_end));
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(p_invoice);
end $$;
revoke execute on function public.invoice_refresh(uuid) from public, anon;
grant execute on function public.invoice_refresh(uuid) to authenticated;

-- ---------- Steg 2: granska tiden ----------
-- p_action: 'hold' = vänta till en senare faktura, 'nonbillable' = faktureras aldrig, 'include' = tillbaka på fakturan
create or replace function public.invoice_entries_action(p_invoice uuid, p_entries uuid[], p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Fakturan är godkänd – öppna den igen för att ändra' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  if p_action = 'hold' then
    update public.time_entries set invoice_id = null, invoice_hours = null, billing_hold = true
     where id = any (p_entries) and invoice_id = p_invoice;
  elsif p_action = 'nonbillable' then
    update public.time_entries set invoice_id = null, invoice_hours = null, billable = false
     where id = any (p_entries) and invoice_id = p_invoice;
  elsif p_action = 'include' then
    update public.time_entries e set invoice_id = p_invoice, billing_hold = false
     where e.id = any (p_entries) and e.project_id = inv.project_id and e.invoice_id is null and not e.locked
       and e.status = 'approved' and e.date <= inv.period_end;
  else
    raise exception 'Okänd åtgärd' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(p_invoice);
end $$;
revoke execute on function public.invoice_entries_action(uuid, uuid[], text) from public, anon;
grant execute on function public.invoice_entries_action(uuid, uuid[], text) to authenticated;

-- Debiterade timmar för en tidpost (null = samma som arbetat)
create or replace function public.invoice_set_hours(p_entry uuid, p_hours numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_invoice uuid;
  v_hours numeric;
begin
  select e.invoice_id, e.hours into v_invoice, v_hours
    from public.time_entries e join public.invoices i on i.id = e.invoice_id
   where e.id = p_entry and i.status = 'utkast' and public.billing_can(i.project_id);
  if v_invoice is null then
    raise exception 'Tiden ligger inte på ett utkast du kan ändra' using errcode = 'P0001';
  end if;
  if p_hours is not null and (p_hours < 0 or p_hours > 24 or p_hours * 4 <> round(p_hours * 4)) then
    raise exception 'Ange timmar i kvartar mellan 0 och 24' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_hours = case when p_hours = v_hours then null else p_hours end where id = p_entry;
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(v_invoice);
end $$;
revoke execute on function public.invoice_set_hours(uuid, numeric) from public, anon;
grant execute on function public.invoice_set_hours(uuid, numeric) to authenticated;

-- Ta bort ett utkast: tiden blir fri igen
create or replace function public.invoice_delete(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Bara utkast kan tas bort' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_id = null, invoice_hours = null where invoice_id = p_invoice;
  perform set_config('hilltop.billing', 'off', true);
  delete from public.invoices where id = p_invoice;
end $$;
revoke execute on function public.invoice_delete(uuid) from public, anon;
grant execute on function public.invoice_delete(uuid) to authenticated;

-- ---------- Steg 2 → 3: godkänn (låser tiden och raderna) ----------
create or replace function public.invoice_approve(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Fakturan är redan godkänd' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.invoice_rows where invoice_id = p_invoice) then
    raise exception 'Fakturan har inga rader' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoice_rows where invoice_id = p_invoice and unit_price is null) then
    raise exception 'Timpris saknas på en eller flera rader' using errcode = 'P0001';
  end if;
  if inv.amount <= 0 then
    raise exception 'Fakturans belopp måste vara större än 0 kr' using errcode = 'P0001';
  end if;
  update public.invoices
     set status = 'klar', approved_by = auth.uid(), approved_at = now(),
         invoice_date = coalesce(invoice_date, public.user_today())
   where id = p_invoice;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set locked = true where invoice_id = p_invoice;
  perform set_config('hilltop.billing', 'off', true);
end $$;
revoke execute on function public.invoice_approve(uuid) from public, anon;
grant execute on function public.invoice_approve(uuid) to authenticated;

-- Öppna en godkänd (ej skickad) faktura igen: tillbaka till utkast, tiden låses upp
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
  if exists (select 1 from public.invoices where project_id = inv.project_id and status = 'utkast') then
    raise exception 'Kunden har redan ett utkast – godkänn eller ta bort det först' using errcode = 'P0001';
  end if;
  update public.invoices set status = 'utkast', approved_by = null, approved_at = null where id = p_invoice;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set locked = false where invoice_id = p_invoice;
  perform set_config('hilltop.billing', 'off', true);
  -- Raderna räknas om med dagens tid och timpriser (en gång, inte per tidpost)
  perform public.invoice_rebuild(p_invoice);
end $$;
revoke execute on function public.invoice_reopen(uuid) from public, anon;
grant execute on function public.invoice_reopen(uuid) to authenticated;

-- ---------- Steg 3 → 4: skickad (bara admin; ersätts av Fortnox-kopplingen) ----------
create or replace function public.invoice_mark_sent(p_invoices uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then
    raise exception 'Bara admin kan skicka fakturor' using errcode = 'P0001';
  end if;
  update public.invoices set status = 'skickad', sent_by = auth.uid(), sent_at = now()
   where id = any (p_invoices) and status = 'klar';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.invoice_mark_sent(uuid[]) from public, anon;
grant execute on function public.invoice_mark_sent(uuid[]) to authenticated;

-- Kundens Fortnox-kundnummer följer med till kundens fakturor som inte är skickade
create or replace function public.invoice_set_customer_number(p_project uuid, p_number text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.billing_can(p_project) then
    raise exception 'Du kan bara fakturera kunder där du är projektledare' using errcode = 'P0001';
  end if;
  update public.invoices set fortnox_customer_number = nullif(trim(p_number), '')
   where project_id = p_project and status in ('utkast', 'klar');
end $$;
revoke execute on function public.invoice_set_customer_number(uuid, text) from public, anon;
grant execute on function public.invoice_set_customer_number(uuid, text) to authenticated;

-- Startdatumet för fakturering ändras av admin (app_settings har redan en regel för det)
