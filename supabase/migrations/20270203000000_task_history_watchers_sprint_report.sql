-- =====================================================================
-- 1. Historik på ärenden: vem ändrade vad och när.
-- 2. Följ ett ärende: aviseringar om kommentarer och ändringar utan att vara tilldelad.
-- 3. Sprintrapport: vad som fanns i sprinten när den stängdes.
-- 4. Brädet uppdateras direkt: ärenden skickas ut i realtid (RLS gäller som vanligt).
--
-- RLS:
--   task_events   – läses av den som ser ärendet (inte kunder). Skrivs bara av triggern.
--   task_watchers – du ser följarna på ärenden du ser; du lägger till och tar bort bara dig själv.
-- =====================================================================

-- ---------- 1. Historik ----------
create table if not exists public.task_events (
  id         bigint generated always as identity primary key,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  field      text not null check (field in ('status', 'assignee', 'priority', 'due_date', 'estimate', 'epic', 'sprint', 'backlog', 'title', 'description')),
  old_value  text,
  new_value  text,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events (task_id, created_at);
create index if not exists task_events_actor_idx on public.task_events (actor_id);
alter table public.task_events enable row level security;

drop policy if exists "task_events_read" on public.task_events;
create policy "task_events_read" on public.task_events for select to authenticated
  using (not (select public.is_customer()) and exists (select 1 from public.tasks t where t.id = task_id));
grant select on public.task_events to authenticated;

create or replace function public.task_status_label(p_status text)
returns text language sql immutable set search_path = public as $$
  select case p_status when 'inbox' then 'Inkorg' when 'todo' then 'Att göra' when 'in_progress' then 'Pågår' when 'done' then 'Klart' else p_status end
$$;

-- Sparar en ändring. Samma person som ändrar samma fält igen inom två minuter slås ihop till en rad
-- (t.ex. när man skriver i beskrivningen eller klickar fram och tillbaka). Blir det som förut tas raden bort.
create or replace function public.add_task_event(p_task uuid, p_field text, p_old text, p_new text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_last record;
begin
  if p_old is not distinct from p_new then return; end if;
  select id, old_value into v_last from public.task_events
  where task_id = p_task and field = p_field and actor_id is not distinct from v_actor and created_at > now() - interval '2 minutes'
  order by created_at desc limit 1;
  if v_last.id is not null then
    if v_last.old_value is not distinct from p_new then
      delete from public.task_events where id = v_last.id;
    else
      update public.task_events set new_value = p_new, created_at = now() where id = v_last.id;
    end if;
    return;
  end if;
  insert into public.task_events (task_id, actor_id, field, old_value, new_value) values (p_task, v_actor, p_field, p_old, p_new);
end $$;

create or replace function public.log_task_changes()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text;
begin
  -- Status: kolumnens namn (t.ex. "Granskning") om ärendet bytt kolumn, annars statusen
  if new.board_column_id is distinct from old.board_column_id then
    select name into v_old from public.board_columns where id = old.board_column_id;
    select name into v_new from public.board_columns where id = new.board_column_id;
    perform public.add_task_event(new.id, 'status',
      coalesce(v_old, public.task_status_label(old.status::text)), coalesce(v_new, public.task_status_label(new.status::text)));
  elsif new.status is distinct from old.status then
    perform public.add_task_event(new.id, 'status', public.task_status_label(old.status::text), public.task_status_label(new.status::text));
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    select coalesce(full_name, email) into v_old from public.profiles where id = old.assignee_id;
    select coalesce(full_name, email) into v_new from public.profiles where id = new.assignee_id;
    perform public.add_task_event(new.id, 'assignee', case when old.assignee_id is null then null else v_old end, case when new.assignee_id is null then null else v_new end);
  end if;

  if new.priority is distinct from old.priority then
    perform public.add_task_event(new.id, 'priority', old.priority::text, new.priority::text);
  end if;
  if new.due_date is distinct from old.due_date then
    perform public.add_task_event(new.id, 'due_date', old.due_date::text, new.due_date::text);
  end if;
  if new.estimate_hours is distinct from old.estimate_hours then
    perform public.add_task_event(new.id, 'estimate', old.estimate_hours::text, new.estimate_hours::text);
  end if;
  if new.epic_id is distinct from old.epic_id then
    select name into v_old from public.epics where id = old.epic_id;
    select name into v_new from public.epics where id = new.epic_id;
    perform public.add_task_event(new.id, 'epic', case when old.epic_id is null then null else v_old end, case when new.epic_id is null then null else v_new end);
  end if;
  if new.sprint_id is distinct from old.sprint_id then
    select name into v_old from public.sprints where id = old.sprint_id;
    select name into v_new from public.sprints where id = new.sprint_id;
    perform public.add_task_event(new.id, 'sprint', case when old.sprint_id is null then null else v_old end, case when new.sprint_id is null then null else v_new end);
  end if;
  if new.in_backlog is distinct from old.in_backlog then
    perform public.add_task_event(new.id, 'backlog', old.in_backlog::text, new.in_backlog::text);
  end if;
  if new.title is distinct from old.title then
    perform public.add_task_event(new.id, 'title', left(old.title, 200), left(new.title, 200));
  end if;
  if new.description is distinct from old.description then
    -- Bara att den ändrades – hela texten finns i ärendet
    perform public.add_task_event(new.id, 'description', null, 'changed');
  end if;
  return new;
end $$;

drop trigger if exists tasks_log_changes on public.tasks;
create trigger tasks_log_changes after update on public.tasks
  for each row execute function public.log_task_changes();

revoke execute on function public.add_task_event(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.log_task_changes() from public, anon, authenticated;

-- ---------- 2. Följ ett ärende ----------
create table if not exists public.task_watchers (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_watchers_user_idx on public.task_watchers (user_id);
alter table public.task_watchers enable row level security;

drop policy if exists "task_watchers_read" on public.task_watchers;
create policy "task_watchers_read" on public.task_watchers for select to authenticated
  using (user_id = (select auth.uid()) or exists (select 1 from public.tasks t where t.id = task_id));
drop policy if exists "task_watchers_insert" on public.task_watchers;
create policy "task_watchers_insert" on public.task_watchers for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.tasks t where t.id = task_id));
drop policy if exists "task_watchers_delete" on public.task_watchers;
create policy "task_watchers_delete" on public.task_watchers for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.task_watchers to authenticated;

-- Ny kommentar: även till dem som följer ärendet
create or replace function public.notify_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t record;
  u uuid;
begin
  select id, title, project_id, assignee_id, created_by into t from public.tasks where id = new.task_id;
  if t.id is null then return new; end if;
  for u in
    select distinct x from (
      select t.assignee_id as x
      union all select t.created_by
      union all select author_id from public.task_comments where task_id = new.task_id
      union all select user_id from public.task_watchers where task_id = new.task_id
    ) s where x is not null and x is distinct from new.author_id
  loop
    insert into public.notifications (user_id, type, title, body, task_id, project_id, actor_id)
    select u, 'comment', 'Ny kommentar', t.title, t.id, t.project_id, new.author_id
    where public.wants_notification(u, 'comment');
  end loop;
  return new;
end $$;
revoke execute on function public.notify_comment() from public, anon, authenticated;

-- Ändrat ärende: till den som är tilldelad (som förut) och till dem som följer det.
-- Följare får också veta när ärendet tilldelas någon annan.
create or replace function public.notify_task_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  changes text[] := '{}';
  watcher_changes text[];
  assign_changed boolean := new.assignee_id is distinct from old.assignee_id;
  v_name text;
  u uuid;
begin
  if new.status is distinct from old.status then
    changes := changes || ('status till ' || public.task_status_label(new.status::text));
  end if;
  if new.priority is distinct from old.priority then
    changes := changes || ('prioritet till ' || case new.priority
      when 'low' then 'låg' when 'medium' then 'normal' when 'high' then 'hög' when 'urgent' then 'kritisk'
      else new.priority end);
  end if;
  if new.due_date is distinct from old.due_date then
    changes := changes || ('deadline till ' || coalesce(to_char(new.due_date, 'DD Mon'), 'ingen'));
  end if;
  if new.title is distinct from old.title then
    changes := changes || 'titeln'::text;
  end if;
  if new.description is distinct from old.description then
    changes := changes || 'beskrivningen'::text;
  end if;

  watcher_changes := changes;
  if assign_changed then
    select coalesce(full_name, email) into v_name from public.profiles where id = new.assignee_id;
    watcher_changes := watcher_changes || ('tilldelning till ' || coalesce(v_name, 'ingen'));
  end if;

  -- Den tilldelade (tilldelning i sig notifieras av notify_assignment())
  if not assign_changed and new.assignee_id is not null and new.assignee_id is distinct from auth.uid()
     and array_length(changes, 1) is not null then
    perform public.push_notification(
      new.assignee_id, 'task_updated', 'Ärendet uppdaterades',
      'Ändrade ' || array_to_string(changes, ', '), new.id, new.project_id, null
    );
  end if;

  -- Följare (inte du själv, inte den tilldelade som redan fått en notis)
  if array_length(watcher_changes, 1) is not null then
    for u in
      select user_id from public.task_watchers
      where task_id = new.id and user_id is distinct from auth.uid() and user_id is distinct from new.assignee_id
    loop
      perform public.push_notification(
        u, 'task_updated', 'Ärendet uppdaterades',
        'Ändrade ' || array_to_string(watcher_changes, ', '), new.id, new.project_id, null
      );
    end loop;
  end if;
  return new;
end $$;
revoke execute on function public.notify_task_update() from public, anon, authenticated;

-- ---------- 3. Sprintrapport ----------
alter table public.sprints add column if not exists report jsonb;

create or replace function public.close_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
  v_next uuid;
  v_count int;
  v_report jsonb;
begin
  select project_id into v_project from public.sprints where id = p_sprint and status = 'active';
  if v_project is null then
    raise exception 'Sprinten finns inte eller är redan stängd';
  end if;
  if not public.can_manage_project(v_project) then
    raise exception 'Bara projektets medlemmar kan stänga en sprint';
  end if;

  -- Ögonblicksbild av sprinten: vad som var klart och vad som inte hann bli det.
  -- Estimat räknas med deluppgifterna. Registrerad tid räknas när rapporten visas (den rapporteras ofta i efterhand).
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'key', coalesce(t.jira_issue_key, p.code || '-' || t.number),
      'title', t.title,
      'done', t.status = 'done',
      'estimate', nullif(coalesce(t.estimate_hours, 0) + coalesce((select sum(s.estimate_hours) from public.tasks s where s.parent_id = t.id), 0), 0),
      'assignee', coalesce(pr.full_name, pr.email)
    ) order by (t.status = 'done') desc, t.number), '[]'::jsonb)
  into v_report
  from public.tasks t
  left join public.projects p on p.id = t.project_id
  left join public.profiles pr on pr.id = t.assignee_id
  where t.sprint_id = p_sprint and t.parent_id is null;

  select id into v_next from public.sprints
  where project_id = v_project and status = 'planned'
  order by starts_on, started_at
  limit 1;

  -- Ingen nästa sprint men ofärdiga ärenden: skapa nästa så att de ligger kvar på brädet
  if v_next is null and exists (
    select 1 from public.tasks where sprint_id = p_sprint and status <> 'done' and parent_id is null
  ) then
    select count(*) into v_count from public.sprints where project_id = v_project;
    insert into public.sprints (project_id, name, status, starts_on, started_by)
    values (v_project, 'Sprint ' || (v_count + 1), 'planned', public.user_today(), auth.uid())
    returning id into v_next;
  end if;

  update public.sprints set
    status = 'closed', closed_at = now(), closed_by = auth.uid(),
    report = jsonb_build_object('tasks', v_report, 'next_sprint', (select name from public.sprints where id = v_next))
  where id = p_sprint;
  update public.tasks set sprint_id = v_next where sprint_id = p_sprint and status <> 'done';
  update public.tasks set sprint_id = p_sprint where project_id = v_project and sprint_id is null and status = 'done';
end $$;

-- ---------- 4. Realtid för ärenden ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;
