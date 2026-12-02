-- =====================================================================
-- Ge inloggade användare (rollen "authenticated") åtkomst till tabellerna.
-- Nya Supabase-projekt delar inte ut detta automatiskt längre.
-- Vem som ser/ändrar vilka rader styrs fortfarande av RLS-policies
-- (se init-filen) – utan en policy ger grant ingen åtkomst alls.
-- Utloggade ("anon") får ingenting.
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Samma sak för tabeller som skapas i framtida databasfiler
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;
