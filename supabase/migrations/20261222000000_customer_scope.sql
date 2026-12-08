-- Kunder (profiles.user_type = 'kund') får bara skapa ärenden i projekt de är medlemmar i.
-- Övriga roller behåller sin nuvarande frihet.
create or replace function public.is_customer()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select user_type = 'kund' from public.profiles where id = auth.uid()), false)
$$;
revoke execute on function public.is_customer() from public, anon;
grant  execute on function public.is_customer() to authenticated;

drop policy if exists "tasks_insert" on public.tasks;
create policy "tasks_insert" on public.tasks for insert to authenticated with check (
  not public.is_customer()
  or (project_id is not null and public.is_project_member(project_id))
);
