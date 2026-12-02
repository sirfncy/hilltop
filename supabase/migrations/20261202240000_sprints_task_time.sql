-- =====================================================================
-- Sprintar och tid per ärende
--
-- Sprintar (per projekt, högst en aktiv åt gången):
--  · Starta: alla oavslutade ärenden i projektet läggs i sprinten.
--    Ärenden som skapas under sprinten hamnar också i den.
--  · Stänga: klara ärenden stannar i sprinten och försvinner från brädet.
--    Oavslutade ärenden lämnar sprinten och ligger kvar på brädet.
--  · Bara admin och projektledare startar och stänger (görs via funktionerna
--    nedan, så att allt sker på en gång).
--
-- Tid per ärende:
--  · Medarbetare ser bara sin egen tid (time_read). Summan per ärende ska
--    ändå synas för alla som ser ärendet, därför en funktion som bara
--    lämnar ut summor – aldrig enskilda rader.
-- =====================================================================

create table if not exists public.sprints (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  status     text not null default 'active' check (status in ('active', 'closed')),
  starts_on  date not null default current_date,
  ends_on    date,
  started_at timestamptz not null default now(),
  started_by uuid references public.profiles(id) on delete set null default auth.uid(),
  closed_at  timestamptz,
  closed_by  uuid references public.profiles(id) on delete set null
);

create unique index if not exists sprints_one_active on public.sprints (project_id) where status = 'active';
create index if not exists sprints_project_idx on public.sprints (project_id);

alter table public.tasks add column if not exists sprint_id uuid references public.sprints(id) on delete set null;
create index if not exists tasks_sprint_idx on public.tasks (sprint_id);

-- RLS: alla inloggade ser sprintar; admin/projektledare ändrar
alter table public.sprints enable row level security;

drop policy if exists "sprints_read" on public.sprints;
create policy "sprints_read" on public.sprints for select to authenticated using (true);

drop policy if exists "sprints_write" on public.sprints;
create policy "sprints_write" on public.sprints for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

grant select, insert, update, delete on public.sprints to authenticated;

-- ---------- Starta sprint ----------
create or replace function public.start_sprint(p_project uuid, p_name text, p_ends_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.has_role('{admin,projektledare}') then
    raise exception 'Bara admin och projektledare kan starta en sprint';
  end if;
  if exists (select 1 from public.sprints where project_id = p_project and status = 'active') then
    raise exception 'Projektet har redan en aktiv sprint';
  end if;

  insert into public.sprints (project_id, name, ends_on, started_by)
  values (p_project, trim(p_name), p_ends_on, auth.uid())
  returning id into v_id;

  update public.tasks set sprint_id = v_id
  where project_id = p_project and sprint_id is null and status <> 'done';

  return v_id;
end $$;

-- ---------- Stäng sprint ----------
create or replace function public.close_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
begin
  if not public.has_role('{admin,projektledare}') then
    raise exception 'Bara admin och projektledare kan stänga en sprint';
  end if;

  update public.sprints set status = 'closed', closed_at = now(), closed_by = auth.uid()
  where id = p_sprint and status = 'active'
  returning project_id into v_project;
  if v_project is null then
    raise exception 'Sprinten finns inte eller är redan stängd';
  end if;

  -- Oavslutat lämnar sprinten; allt klart i projektet arkiveras med sprinten
  update public.tasks set sprint_id = null where sprint_id = p_sprint and status <> 'done';
  update public.tasks set sprint_id = p_sprint
  where project_id = v_project and sprint_id is null and status = 'done';
end $$;

-- ---------- Nya ärenden hamnar i projektets aktiva sprint ----------
create or replace function public.task_join_active_sprint()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sprint_id is null and new.project_id is not null then
    select id into new.sprint_id from public.sprints
    where project_id = new.project_id and status = 'active';
  end if;
  return new;
end $$;

drop trigger if exists tasks_join_active_sprint on public.tasks;
create trigger tasks_join_active_sprint
  before insert on public.tasks
  for each row execute function public.task_join_active_sprint();

-- ---------- Summa tid per ärende ----------
-- Samma villkor som tasks_read: du får summan för ärenden du får se.
create or replace function public.task_time_totals(task_ids uuid[])
returns table (task_id uuid, hours numeric)
language sql stable security definer set search_path = public as $$
  select te.task_id, sum(te.hours)
  from public.time_entries te
  join public.tasks t on t.id = te.task_id
  where te.task_id = any(task_ids)
    and (
      t.assignee_id = auth.uid() or t.created_by = auth.uid()
      or (t.project_id is not null and public.is_project_member(t.project_id))
      or public.has_role('{admin,projektledare}')
    )
  group by te.task_id
$$;

revoke execute on function public.start_sprint(uuid, text, date) from public, anon;
revoke execute on function public.close_sprint(uuid) from public, anon;
revoke execute on function public.task_time_totals(uuid[]) from public, anon;
revoke execute on function public.task_join_active_sprint() from public, anon, authenticated;
grant execute on function public.start_sprint(uuid, text, date) to authenticated;
grant execute on function public.close_sprint(uuid) to authenticated;
grant execute on function public.task_time_totals(uuid[]) to authenticated;
