-- Två behörighetsluckor för kunder (user_type = 'kund'), hittade i appens UI-granskning:
--  1. Releaser: skrivpolicyn använde can_access_project (projektmedlem), inte can_manage_project,
--     så en kund som var projektmedlem kunde skapa/ändra/ta bort releaser via API:t.
--     Kunder ska bara kunna läsa releaser.
--  2. Tidrapportering: time_insert tillät alla (user_id = auth.uid()), så en kund som var
--     projektmedlem kunde registrera tid på ett ärende. Kunder ska aldrig registrera tid.

drop policy if exists "releases_write" on public.releases;
create policy "releases_write" on public.releases for all to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

drop policy if exists "time_insert" on public.time_entries;
create policy "time_insert" on public.time_entries for insert to authenticated with check (
  not public.is_customer() and (user_id = auth.uid() or public.has_role('{admin}'))
);
