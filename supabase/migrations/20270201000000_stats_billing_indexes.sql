-- Snabbare statistik och fakturering när datamängden växer.
-- Inga nya tabeller, så RLS-policies påverkas inte.

-- Statistik: godkänd tid för en vecka/månad (alla personer)
create index if not exists time_entries_approved_date_idx on public.time_entries (date) where status = 'approved';

-- Fakturering: skickade fakturor för en månad (fakturans period)
create index if not exists invoices_status_period_idx on public.invoices (status, period_end);
