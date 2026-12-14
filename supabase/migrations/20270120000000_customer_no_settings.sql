-- Kunder (profiles.user_type = 'kund') får aldrig ändra en kunds inställningar – inte heller
-- projekt (subprojects) med timpris och budget, även om kontot av misstag har rollen admin.
-- Själva kunden (projects) skyddas redan: can_manage_project() är falsk för kunder.
drop policy if exists "subprojects_write" on public.subprojects;
create policy "subprojects_write" on public.subprojects for all to authenticated
  using (public.is_admin() and not public.is_customer())
  with check (public.is_admin() and not public.is_customer());
