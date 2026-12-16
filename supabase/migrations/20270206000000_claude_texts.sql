-- Claude i Hilltop: en admininställning för hela teamet, och texter som Claude skriver automatiskt
-- (sammanfattning på fakturan, release notes) men som en människa alltid kan ändra fritt.

-- 1. Admin slår på/av Claude-funktionerna (dagssammanfattning, releasetext, fakturatext) för alla.
--    Skrivs via befintlig policy på app_settings (bara admin får uppdatera), läses av alla inloggade.
alter table public.app_settings add column if not exists claude_enabled boolean not null default true;

-- 2. Fakturan: Claudes sammanfattning av månadens arbete ("Den här månaden har vi …").
--    summary_basis = fingeravtryck av underlaget texten skrevs från – ändras underlaget skrivs texten om.
--    summary_edited = en människa har ändrat texten – då skriver Claude aldrig över den.
--    Följer med till Fortnox i fältet Remarks (Övrig information), före kundens fasta fakturatext.
alter table public.invoices add column if not exists summary_text text check (summary_text is null or length(summary_text) <= 1000);
alter table public.invoices add column if not exists summary_basis text;
alter table public.invoices add column if not exists summary_edited boolean not null default false;

-- Samma regler som övriga uppgifter på fakturan: bara utkast, bara admin eller kundens projektledare
-- (policyn "invoices_update" gäller redan hela raden). Här öppnas bara de nya kolumnerna för uppdatering.
grant update (summary_text, summary_basis, summary_edited) on public.invoices to authenticated;

-- 3. Releasen: release notes som Claude skrev och ingen människa har ändrat än (true) skrivs om
--    när ärenden läggs till eller tas bort. När någon ändrar texten blir den false och lämnas i fred.
--    Skrivs via befintlig policy "releases_write" (den som får hantera projektet).
alter table public.releases add column if not exists notes_auto boolean not null default false;
