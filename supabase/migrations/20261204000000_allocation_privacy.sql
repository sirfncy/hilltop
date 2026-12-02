-- Allokering är personlig: man ser och ändrar bara sin egen. Admin ser och ändrar allas.
drop policy if exists "alloc_read" on public.allocations;
drop policy if exists "alloc_write" on public.allocations;
drop policy if exists "allocations_read" on public.allocations;
drop policy if exists "allocations_write" on public.allocations;

create policy "allocations_read" on public.allocations for select to authenticated
  using (user_id = (select auth.uid()) or public.has_role('{admin}'));

create policy "allocations_write" on public.allocations for all to authenticated
  using (user_id = (select auth.uid()) or public.has_role('{admin}'))
  with check (user_id = (select auth.uid()) or public.has_role('{admin}'));
