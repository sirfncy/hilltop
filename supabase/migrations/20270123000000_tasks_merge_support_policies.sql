-- Ärenden hade två läsregler och två ändringsregler (vanliga + support) som båda
-- kontrollerades vid varje fråga. De slås ihop till en regel var – samma behörighet.
drop policy if exists "tasks_read" on public.tasks;
create policy "tasks_read" on public.tasks for select to authenticated using (
  assignee_id = (select auth.uid())
  or created_by = (select auth.uid())
  or (project_id is not null and public.is_project_member(project_id))
  or (select public.has_role('{admin,projektledare}'))
  or (is_support and not (select public.is_customer()))
);
drop policy if exists "tasks_read_support" on public.tasks;

drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks for update to authenticated
  using (
    assignee_id = (select auth.uid())
    or created_by = (select auth.uid())
    or (project_id is not null and public.is_project_member(project_id))
    or (select public.has_role('{admin,projektledare}'))
    or (is_support and not (select public.is_customer()))
  )
  with check (
    assignee_id = (select auth.uid())
    or created_by = (select auth.uid())
    or (project_id is not null and public.is_project_member(project_id))
    or (select public.has_role('{admin,projektledare}'))
    or (is_support and not (select public.is_customer()))
  );
drop policy if exists "tasks_update_support" on public.tasks;
