-- =====================================================================
-- Semester: man får ansöka om fler dagar än man har kvar.
-- Överskottet räknas som obetald ledighet (appen varnar innan man skickar),
-- så databasen ska inte längre stoppa ansökan.
-- RLS: oförändrat – absence_insert/absence_update gäller som tidigare.
-- =====================================================================
drop trigger if exists absence_check_vacation on public.absence_requests;
drop function if exists public.check_vacation_balance();
