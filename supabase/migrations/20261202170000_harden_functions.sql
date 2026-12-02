-- =====================================================================
-- Säkerhet (från Supabase säkerhetskontroll):
--  · Triggerfunktioner ska inte gå att anropa via API:t.
--  · Hjälpfunktionerna för rättigheter behövs av inloggade (RLS), inte av utloggade.
--  · Fast search_path på två äldre funktioner.
-- RLS-reglerna är oförändrade. Triggrar fortsätter fungera (rättighet
-- kontrolleras när triggern skapas, inte när den körs).
-- =====================================================================
revoke execute on function public.create_project_board()  from public, anon, authenticated;
revoke execute on function public.rename_project_board()  from public, anon, authenticated;
revoke execute on function public.prepare_project_task()  from public, anon, authenticated;
revoke execute on function public.handle_new_user()       from public, anon, authenticated;

revoke execute on function public.has_role(app_role[])     from public, anon;
revoke execute on function public.is_project_member(uuid)  from public, anon;
grant  execute on function public.has_role(app_role[])     to authenticated;
grant  execute on function public.is_project_member(uuid)  to authenticated;

alter function public.set_updated_at() set search_path = public;
alter function public.protect_role()   set search_path = public;
