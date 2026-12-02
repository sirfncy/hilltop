-- =====================================================================
-- Epics (som i Jira) och "tilldelad av".
--  · En epic hör till ett projekt; en task kan ha en epic i samma projekt.
--  · När någon byter person på en task sparas vem som gjorde det och när.
-- =====================================================================

-- ---------- Epics ----------
create table if not exists public.epics (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

alter table public.tasks add column if not exists epic_id uuid references public.epics(id) on delete set null;
create index if not exists tasks_epic_idx on public.tasks (epic_id);

-- RLS: alla inloggade ser epics; alla inloggade kan skapa (som i Jira);
-- admin/projektledare ändrar och tar bort.
alter table public.epics enable row level security;

drop policy if exists "epics_read" on public.epics;
create policy "epics_read" on public.epics for select to authenticated using (true);

drop policy if exists "epics_insert" on public.epics;
create policy "epics_insert" on public.epics for insert to authenticated
  with check (created_by = auth.uid());

drop policy if exists "epics_update" on public.epics;
create policy "epics_update" on public.epics for update to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

drop policy if exists "epics_delete" on public.epics;
create policy "epics_delete" on public.epics for delete to authenticated
  using (public.has_role('{admin,projektledare}'));

grant select, insert, update, delete on public.epics to authenticated;

-- ---------- Tilldelad av ----------
alter table public.tasks
  add column if not exists assigned_by uuid references public.profiles(id) on delete set null,
  add column if not exists assigned_at timestamptz;

-- Befintliga tasks: den som skapade tasken räknas som den som tilldelade
update public.tasks set assigned_by = created_by, assigned_at = created_at
where assignee_id is not null and assigned_by is null;

create or replace function public.track_task_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Vem tilldelade?
  if tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id then
    if new.assignee_id is null then
      new.assigned_by := null;
      new.assigned_at := null;
    else
      new.assigned_by := coalesce(auth.uid(), new.assigned_by);
      new.assigned_at := now();
    end if;
  end if;

  -- Epic måste höra till samma projekt som tasken
  if new.epic_id is not null and not exists (
    select 1 from public.epics e where e.id = new.epic_id and e.project_id = new.project_id
  ) then
    raise exception 'Epicen hör till ett annat projekt';
  end if;
  return new;
end $$;

drop trigger if exists tasks_track_changes on public.tasks;
create trigger tasks_track_changes
  before insert or update of assignee_id, epic_id, project_id on public.tasks
  for each row execute function public.track_task_changes();

revoke execute on function public.track_task_changes() from public, anon, authenticated;
