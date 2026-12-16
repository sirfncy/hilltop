-- Rättningar efter kodgranskning (december 2026). Allt går att köra flera gånger.

-- ---------- Frånvaro ----------
-- VAB registreras som godkänd direkt (precis som sjuk), men regeln släppte bara igenom sjuk –
-- så varje VAB-anmälan nekades med "Ansökan kunde inte skickas."
drop policy if exists "absence_insert" on public.absence_requests;
create policy "absence_insert" on public.absence_requests for insert to authenticated with check (
  user_id = (select auth.uid())
  and decided_by is null
  and (status = 'pending' or (kind in ('sjuk', 'vab') and status = 'approved'))
);

-- Samma regel som i 20270105 (som inte var körd i databasen): frånvaro som en admin har godkänt
-- kan man inte ta bort själv – bara väntande ansökningar och egen sjuk/VAB som inte passerat.
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated using (
  (user_id = (select auth.uid()) or (select public.has_role('{admin}')))
  and (
    status = 'pending'
    or (status = 'approved' and kind in ('sjuk', 'vab') and end_date >= public.user_today())
  )
);

-- ---------- Fakturarader ----------
-- En egen rad gick att flytta till en annan faktura (även en godkänd eller skickad) via API:t:
-- kontrollen efter ändringen såg bara på radtypen, och tabellen hade kvar en allmän ändringsrätt
-- som gjorde kolumnlistan verkningslös.
revoke update on public.invoice_rows from authenticated;
grant update (description, quantity, unit, unit_price, position) on public.invoice_rows to authenticated;

drop policy if exists "invoice_rows_update" on public.invoice_rows;
create policy "invoice_rows_update" on public.invoice_rows for update to authenticated using (
  kind = 'manual' and exists (select 1 from public.invoices i where i.id = invoice_id and i.status = 'utkast'
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
) with check (
  kind = 'manual' and exists (select 1 from public.invoices i where i.id = invoice_id and i.status = 'utkast'
          and ((select public.is_admin()) or i.project_id = any ((select public.billing_project_ids())::uuid[])))
);

-- ---------- Projekt ----------
-- Kunder ska inte kunna skapa projekt (stoppades tidigare bara av en bieffekt i en annan regel)
alter policy "projects_insert" on public.projects with check (not (select public.is_customer()));

-- ---------- Städning (Supabases egna råd) ----------
-- Triggerfunktioner ska inte gå att anropa utifrån
revoke execute on function public.sprints_allocation_trigger() from public, anon, authenticated;
revoke execute on function public.tasks_sprint_allocation_trigger() from public, anon, authenticated;

-- Två likadana index på samma kolumn – ett räcker
drop index if exists public.projects_project_manager_idx;

-- Index som saknades på två kopplingar
create index if not exists invoices_approved_by_idx on public.invoices (approved_by);
create index if not exists invoices_sent_by_idx on public.invoices (sent_by);
