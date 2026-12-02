-- =====================================================================
-- Stort paket: ärenden, sprintplanering, notiser, användare, integrationer
--
--  Roller:  två roller i gränssnittet – Admin och Användare.
--           "Användare" = medarbetare i databasen. Det projektledare
--           tidigare fick göra får nu projektets medlemmar göra.
--  Projekt: bara medlemmar (och admin) ser ett projekt. Den som skapar
--           ett projekt blir medlem. Befintliga användare blir medlemmar
--           i befintliga projekt så att ingen tappar åtkomst.
--  Ärenden: prioritet, subtasks, checklista, Figma-länk, länkade ärenden,
--           AI-markering, release.
--  Sprintar: planerad nästa sprint (backlog → sprint).
--  Tid:     tidsposter kan vara "att godkänna" (från Klart och möten).
--  Notiser: notiser per person + av/på per sort.
--  Övrigt:  projektdokument (Docs/Sheets), releaser, profilbilder,
--           API-nycklar för Claude, intag från Gmail/Slack.
-- =====================================================================

-- ---------- Roller ----------
update public.profiles set role = 'medarbetare' where role in ('projektledare', 'ekonomi');

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('{admin}')
$$;

-- Admin eller medlem i projektet
create or replace function public.can_manage_project(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('{admin}') or public.is_project_member(p)
$$;

-- ---------- Projekt: bara för medlemmar ----------
insert into public.project_members (project_id, user_id)
select p.id, u.id from public.projects p cross join public.profiles u where u.active
on conflict do nothing;

drop policy if exists "projects_read" on public.projects;
create policy "projects_read" on public.projects for select to authenticated
  using (public.has_role('{admin}') or public.is_project_member(id));

drop policy if exists "projects_write" on public.projects;
drop policy if exists "projects_insert" on public.projects;
drop policy if exists "projects_update" on public.projects;
drop policy if exists "projects_delete" on public.projects;
create policy "projects_insert" on public.projects for insert to authenticated with check (true);
create policy "projects_update" on public.projects for update to authenticated
  using (public.can_manage_project(id)) with check (public.can_manage_project(id));
create policy "projects_delete" on public.projects for delete to authenticated using (public.has_role('{admin}'));

-- Den som skapar ett projekt blir medlem
create or replace function public.add_project_creator()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    insert into public.project_members (project_id, user_id) values (new.id, auth.uid()) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists projects_add_creator on public.projects;
create trigger projects_add_creator after insert on public.projects
  for each row execute function public.add_project_creator();

-- Medlemmar: alla ser; admin och projektets medlemmar bjuder in/tar bort
drop policy if exists "members_write" on public.project_members;
create policy "members_write" on public.project_members for all to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- Bräden/kolumner: medlemmar får ändra
drop policy if exists "boards_write" on public.boards;
create policy "boards_write" on public.boards for all to authenticated
  using (public.has_role('{admin}') or (project_id is not null and public.is_project_member(project_id)))
  with check (public.has_role('{admin}') or (project_id is not null and public.is_project_member(project_id)));

-- Epics: medlemmar ändrar och tar bort
drop policy if exists "epics_update" on public.epics;
create policy "epics_update" on public.epics for update to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
drop policy if exists "epics_delete" on public.epics;
create policy "epics_delete" on public.epics for delete to authenticated using (public.can_manage_project(project_id));

-- ---------- Ärenden: nya fält ----------
alter type public.task_source add value if not exists 'slack';
alter type public.task_source add value if not exists 'claude';

alter table public.tasks
  add column if not exists priority     text not null default 'medium',
  add column if not exists parent_id    uuid references public.tasks(id) on delete cascade,
  add column if not exists figma_url    text,
  add column if not exists ai_generated boolean not null default false,
  add column if not exists release_id   uuid;

do $$ begin
  alter table public.tasks add constraint tasks_priority_check check (priority in ('low', 'medium', 'high', 'urgent'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.tasks add constraint tasks_figma_url_check check (figma_url is null or figma_url ~ '^https://(www\.)?figma\.com/');
exception when duplicate_object then null; end $$;
create index if not exists tasks_parent_idx on public.tasks (parent_id);

-- Subtasks ärver projekt och sprint från sitt ärende
create or replace function public.subtask_inherit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.parent_id is not null then
    select project_id, sprint_id into new.project_id, new.sprint_id from public.tasks where id = new.parent_id;
  end if;
  return new;
end $$;
drop trigger if exists tasks_subtask_inherit on public.tasks;
create trigger tasks_subtask_inherit before insert on public.tasks
  for each row execute function public.subtask_inherit();

-- Checklista
create table if not exists public.task_checklist_items (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  text       text not null check (length(trim(text)) > 0),
  done       boolean not null default false,
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists checklist_task_idx on public.task_checklist_items (task_id);
alter table public.task_checklist_items enable row level security;
drop policy if exists "checklist_all" on public.task_checklist_items;
-- Samma som för ärendet: ser du ärendet får du bocka i dess checklista
create policy "checklist_all" on public.task_checklist_items for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id))
  with check (exists (select 1 from public.tasks t where t.id = task_id));
grant select, insert, update, delete on public.task_checklist_items to authenticated;

-- Länkade ärenden (åt båda hållen, lagras en gång med a < b)
create table if not exists public.task_links (
  task_a     uuid not null references public.tasks(id) on delete cascade,
  task_b     uuid not null references public.tasks(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (task_a, task_b),
  check (task_a < task_b)
);
alter table public.task_links enable row level security;
drop policy if exists "links_read" on public.task_links;
create policy "links_read" on public.task_links for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_a) or exists (select 1 from public.tasks t where t.id = task_b));
drop policy if exists "links_write" on public.task_links;
create policy "links_write" on public.task_links for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_a) and exists (select 1 from public.tasks t where t.id = task_b))
  with check (exists (select 1 from public.tasks t where t.id = task_a) and exists (select 1 from public.tasks t where t.id = task_b));
grant select, insert, delete on public.task_links to authenticated;

-- ---------- Sprintar: planerad nästa sprint ----------
alter table public.sprints drop constraint if exists sprints_status_check;
alter table public.sprints add constraint sprints_status_check check (status in ('planned', 'active', 'closed'));
create unique index if not exists sprints_one_planned on public.sprints (project_id) where status = 'planned';

drop policy if exists "sprints_write" on public.sprints;
create policy "sprints_write" on public.sprints for all to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- Nya ärenden hamnar i backlog – brädet lägger själv nya kort i aktiv sprint
drop trigger if exists tasks_join_active_sprint on public.tasks;

create or replace function public.start_sprint(p_project uuid, p_name text, p_ends_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.can_manage_project(p_project) then
    raise exception 'Bara projektets medlemmar kan starta en sprint';
  end if;
  if exists (select 1 from public.sprints where project_id = p_project and status = 'active') then
    raise exception 'Projektet har redan en aktiv sprint';
  end if;

  -- Finns en planerad sprint startas den (med sina ärenden)
  update public.sprints
  set status = 'active', name = coalesce(nullif(trim(p_name), ''), name), ends_on = p_ends_on,
      starts_on = current_date, started_at = now(), started_by = auth.uid()
  where project_id = p_project and status = 'planned'
  returning id into v_id;

  if v_id is null then
    insert into public.sprints (project_id, name, ends_on, started_by)
    values (p_project, trim(p_name), p_ends_on, auth.uid())
    returning id into v_id;
    -- Ingen planering gjord: alla oavslutade ärenden i backlog följer med
    update public.tasks set sprint_id = v_id
    where project_id = p_project and sprint_id is null and status <> 'done';
  end if;
  return v_id;
end $$;

create or replace function public.close_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
begin
  select project_id into v_project from public.sprints where id = p_sprint and status = 'active';
  if v_project is null then
    raise exception 'Sprinten finns inte eller är redan stängd';
  end if;
  if not public.can_manage_project(v_project) then
    raise exception 'Bara projektets medlemmar kan stänga en sprint';
  end if;

  update public.sprints set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = p_sprint;
  -- Oavslutat går tillbaka till backlog; allt klart arkiveras med sprinten
  update public.tasks set sprint_id = null where sprint_id = p_sprint and status <> 'done';
  update public.tasks set sprint_id = p_sprint where project_id = v_project and sprint_id is null and status = 'done';
end $$;

-- ---------- Tid: poster att godkänna ----------
alter table public.time_entries add column if not exists status text not null default 'approved';
do $$ begin
  alter table public.time_entries add constraint time_entries_status_check check (status in ('pending', 'approved'));
exception when duplicate_object then null; end $$;
-- 0 h tillåts bara för poster som väntar på att man fyller i tiden
alter table public.time_entries drop constraint if exists time_entries_hours_check;
do $$ begin
  alter table public.time_entries add constraint time_entries_hours_range
    check (hours >= 0 and hours <= 24 and (status = 'pending' or hours > 0));
exception when duplicate_object then null; end $$;

-- ---------- Notiser ----------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  type       text not null check (type in ('assigned', 'mention', 'deadline', 'ai_task', 'time_approval')),
  title      text not null,
  body       text,
  task_id    uuid references public.tasks(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create unique index if not exists notifications_dedupe on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notifications_own_read" on public.notifications;
create policy "notifications_own_read" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "notifications_own_update" on public.notifications;
create policy "notifications_own_update" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "notifications_own_delete" on public.notifications;
create policy "notifications_own_delete" on public.notifications for delete to authenticated using (user_id = auth.uid());
-- Notiser skapas bara av funktionerna nedan
grant select, update, delete on public.notifications to authenticated;

-- Av/på per sort (saknas nyckeln = på)
alter table public.user_settings add column if not exists notify jsonb not null default '{}'::jsonb;

create or replace function public.wants_notification(p_user uuid, p_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (notify ->> p_type)::boolean from public.user_settings where user_id = p_user), true)
$$;

create or replace function public.push_notification(
  p_user uuid, p_type text, p_title text, p_body text, p_task uuid, p_project uuid, p_dedupe text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or not public.wants_notification(p_user, p_type) then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, task_id, project_id, actor_id, dedupe_key)
  values (p_user, p_type, p_title, p_body, p_task, p_project, auth.uid(), p_dedupe)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;

-- Notis när någon annan tilldelar dig ett ärende
create or replace function public.notify_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and new.assignee_id is distinct from auth.uid() then
    perform public.push_notification(
      new.assignee_id, 'assigned', 'Nytt ärende till dig', new.title, new.id, new.project_id, null
    );
  end if;
  return new;
end $$;
drop trigger if exists tasks_notify_assignment on public.tasks;
create trigger tasks_notify_assignment after insert or update of assignee_id on public.tasks
  for each row execute function public.notify_assignment();

-- Deadline-notiser för dig, en gång per ärende och dag (anropas när appen laddas)
create or replace function public.ensure_deadline_notifications()
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select id, title, project_id from public.tasks
    where assignee_id = auth.uid() and due_date = current_date and status <> 'done'
  loop
    perform public.push_notification(
      auth.uid(), 'deadline', 'Deadline idag', r.title, r.id, r.project_id, 'deadline:' || r.id || ':' || current_date
    );
  end loop;
end $$;

-- Omnämnanden (@namn) i kommentar eller beskrivning
create or replace function public.notify_mentions(p_task uuid, p_users uuid[], p_where text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  u uuid;
begin
  -- Du måste själv kunna se ärendet
  select id, title, project_id into t from public.tasks where id = p_task
    and (assignee_id = auth.uid() or created_by = auth.uid() or public.has_role('{admin}')
         or (project_id is not null and public.is_project_member(project_id)));
  if t.id is null then
    raise exception 'Ärendet finns inte';
  end if;
  foreach u in array p_users loop
    if u <> auth.uid() then
      perform public.push_notification(
        u, 'mention', 'Du nämndes i ' || coalesce(p_where, 'ett ärende'), t.title, t.id, t.project_id, null
      );
    end if;
  end loop;
end $$;

-- ---------- Projektdokument (Google Docs/Sheets) ----------
create table if not exists public.project_documents (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title      text not null check (length(trim(title)) > 0),
  url        text not null check (url ~ '^https://'),
  kind       text not null default 'other' check (kind in ('doc', 'sheet', 'slides', 'other')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.project_documents enable row level security;
drop policy if exists "documents_all" on public.project_documents;
create policy "documents_all" on public.project_documents for all to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
grant select, insert, update, delete on public.project_documents to authenticated;

-- ---------- Releaser (som "Fix version" i Jira) ----------
create table if not exists public.releases (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  description  text,
  notes        text,                 -- release notes
  start_date   date,
  release_date date,
  status       text not null default 'unreleased' check (status in ('unreleased', 'released', 'archived')),
  released_at  timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (project_id, name)
);
do $$ begin
  alter table public.tasks add constraint tasks_release_fk foreign key (release_id) references public.releases(id) on delete set null;
exception when duplicate_object then null; end $$;
create index if not exists tasks_release_idx on public.tasks (release_id);
alter table public.releases enable row level security;
drop policy if exists "releases_read" on public.releases;
create policy "releases_read" on public.releases for select to authenticated using (public.can_manage_project(project_id));
drop policy if exists "releases_write" on public.releases;
create policy "releases_write" on public.releases for all to authenticated
  using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
grant select, insert, update, delete on public.releases to authenticated;

-- ---------- Allokering: blockad tid per vecka (tabellen finns sedan start) ----------
alter table public.allocations enable row level security;
drop policy if exists "allocations_read" on public.allocations;
create policy "allocations_read" on public.allocations for select to authenticated using (true);
drop policy if exists "allocations_write" on public.allocations;
create policy "allocations_write" on public.allocations for all to authenticated
  using (user_id = auth.uid() or public.has_role('{admin}') or public.is_project_member(project_id))
  with check (user_id = auth.uid() or public.has_role('{admin}') or public.is_project_member(project_id));
grant select, insert, update, delete on public.allocations to authenticated;

-- ---------- Profilbilder ----------
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;
-- Sökväg: <användar-id>/<fil>. Du laddar upp din egen, admin allas.
drop policy if exists "avatars_write" on storage.objects;
create policy "avatars_write" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('{admin}')));
drop policy if exists "avatars_update" on storage.objects;
create policy "avatars_update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('{admin}')));
drop policy if exists "avatars_delete" on storage.objects;
create policy "avatars_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('{admin}')));

-- ---------- API-nycklar (Claude/MCP) ----------
create table if not exists public.api_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  name         text not null,
  token_hash   text not null unique,   -- sha256 av nyckeln; själva nyckeln sparas aldrig
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.api_tokens enable row level security;
drop policy if exists "api_tokens_own" on public.api_tokens;
create policy "api_tokens_own" on public.api_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.api_tokens to authenticated;

-- ---------- Intag från Gmail/Slack (AI skapar ärenden) ----------
alter table public.user_settings
  add column if not exists ai_gmail boolean not null default false,
  add column if not exists ai_slack boolean not null default false,
  add column if not exists ai_project_id uuid references public.projects(id) on delete set null;

-- Varje mejl/meddelande hanteras bara en gång
create table if not exists public.intake_items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.profiles(id) on delete cascade,
  source       text not null check (source in ('gmail', 'slack')),
  external_id  text not null,
  summary      text,
  task_id      uuid references public.tasks(id) on delete set null,
  decision     text,                -- "skapad", "finns redan", "inget ärende"
  processed_at timestamptz not null default now(),
  unique (source, external_id)
);
alter table public.intake_items enable row level security;
drop policy if exists "intake_own_read" on public.intake_items;
create policy "intake_own_read" on public.intake_items for select to authenticated
  using (user_id = auth.uid() or public.has_role('{admin}'));
grant select on public.intake_items to authenticated;

-- Slack-koppling (en per arbetsyta; token läses bara på servern)
create table if not exists public.slack_connections (
  team_id       text primary key,
  team_name     text,
  bot_token     text not null,
  project_id    uuid references public.projects(id) on delete set null,
  connected_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  connected_at  timestamptz not null default now()
);
alter table public.slack_connections enable row level security;
drop policy if exists "slack_admin" on public.slack_connections;
create policy "slack_admin" on public.slack_connections for all to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));
grant select, insert, update, delete on public.slack_connections to authenticated;

-- ---------- Rättigheter på funktioner ----------
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.can_manage_project(uuid) from public, anon;
revoke execute on function public.wants_notification(uuid, text) from public, anon, authenticated;
revoke execute on function public.push_notification(uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.notify_assignment() from public, anon, authenticated;
revoke execute on function public.add_project_creator() from public, anon, authenticated;
revoke execute on function public.subtask_inherit() from public, anon, authenticated;
revoke execute on function public.ensure_deadline_notifications() from public, anon;
revoke execute on function public.notify_mentions(uuid, uuid[], text) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_manage_project(uuid) to authenticated;
grant execute on function public.ensure_deadline_notifications() to authenticated;
grant execute on function public.notify_mentions(uuid, uuid[], text) to authenticated;
