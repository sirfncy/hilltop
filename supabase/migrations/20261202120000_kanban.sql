-- =====================================================================
-- Kanban: kolumner kan styra task-status + ett första bräde att börja med
-- Kör efter init-filen: SQL Editor → klistra in → Run  (eller: supabase db push)
-- =====================================================================

-- När en task dras till kolumnen sätts dess status (t.ex. "Klart" → done).
alter table public.board_columns
  add column if not exists task_status task_status;

-- Snabb hämtning av kort per kolumn i rätt ordning
create index if not exists tasks_board_column_idx on public.tasks (board_column_id, sort_order);

-- Rättigheter: tabellerna har redan RLS (se init-filen).
--  · Alla inloggade ser bräden och kolumner; admin/projektledare ändrar dem.
--  · Tasks: man flyttar sina egna, sitt projekts, eller alla som admin/projektledare.
-- Här kompletteras tasks_update med en with check så att man inte kan flytta en
-- task till ett projekt man inte har tillgång till.
drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks for update to authenticated
  using (
    assignee_id = auth.uid() or created_by = auth.uid()
    or (project_id is not null and public.is_project_member(project_id))
    or public.has_role('{admin,projektledare}')
  )
  with check (
    assignee_id = auth.uid() or created_by = auth.uid()
    or (project_id is not null and public.is_project_member(project_id))
    or public.has_role('{admin,projektledare}')
  );

-- ---------- Startdata: ett internt projekt med ett bräde ----------
do $$
declare
  p_id uuid;
  b_id uuid;
begin
  insert into public.projects (name, code, status)
  values ('Internt', 'INT', 'aktivt')
  on conflict (code) do nothing;
  select id into p_id from public.projects where code = 'INT';

  if not exists (select 1 from public.boards where project_id = p_id) then
    insert into public.boards (project_id, name) values (p_id, 'Internt') returning id into b_id;
    insert into public.board_columns (board_id, name, position, task_status) values
      (b_id, 'Att göra',   0, 'todo'),
      (b_id, 'Pågår',      1, 'in_progress'),
      (b_id, 'Granskning', 2, 'in_progress'),
      (b_id, 'Klart',      3, 'done');
  end if;
end $$;
