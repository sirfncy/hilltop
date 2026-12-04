-- =====================================================================
-- Projektinställningar, subprojekt, sprintplanering och ärenden
--
--  Projekt:     projektägare (owner_id), arbetssätt (sprintar eller
--               löpande) och kopplad Google Drive-mapp. Debiterbart,
--               status (aktivt/pausat), ägare, projektledare och
--               arbetssätt ändras bara av admin.
--  Subprojekt:  t.ex. "Bolån" och "Retainer" under samma projekt. Bara
--               för fakturering och tidrapportering. Har projektet
--               subprojekt väljer man ett när man registrerar tid.
--  Sprintar:    flera planerade sprintar åt gången.
--  Ärenden:     egen ordning i listan (list_order), prioritet utan
--               "Akut", länkade Google Docs/Sheets.
-- =====================================================================

-- ---------- Projekt ----------
alter table public.projects
  add column if not exists owner_id          uuid references public.profiles(id) on delete set null,
  add column if not exists work_mode         text not null default 'sprint',
  add column if not exists drive_folder_id   text,
  add column if not exists drive_folder_name text;

do $$ begin
  alter table public.projects add constraint projects_work_mode_check check (work_mode in ('sprint', 'continuous'));
exception when duplicate_object then null; end $$;

-- Inställningarna i kugghjulet får bara admin ändra (medlemmar får fortfarande byta namn)
create or replace function public.protect_project_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.billable is distinct from old.billable
     or new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.project_manager_id is distinct from old.project_manager_id
     or new.work_mode is distinct from old.work_mode
     or new.drive_folder_id is distinct from old.drive_folder_id then
    raise exception 'Bara admin kan ändra projektets inställningar';
  end if;
  return new;
end $$;

drop trigger if exists projects_protect_settings on public.projects;
create trigger projects_protect_settings before update on public.projects
  for each row execute function public.protect_project_settings();

-- ---------- Subprojekt ----------
create table if not exists public.subprojects (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  active     boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);
create index if not exists subprojects_project_idx on public.subprojects (project_id);

alter table public.subprojects enable row level security;
drop policy if exists "subprojects_read" on public.subprojects;
create policy "subprojects_read" on public.subprojects for select to authenticated
  using (public.can_manage_project(project_id));
drop policy if exists "subprojects_write" on public.subprojects;
create policy "subprojects_write" on public.subprojects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.subprojects to authenticated;

alter table public.time_entries add column if not exists subproject_id uuid references public.subprojects(id) on delete set null;
create index if not exists time_entries_subproject_idx on public.time_entries (subproject_id);

-- Subprojektet måste höra till tidspostens projekt
create or replace function public.check_time_subproject()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.subproject_id is not null
     and not exists (select 1 from public.subprojects s where s.id = new.subproject_id and s.project_id = new.project_id) then
    raise exception 'Subprojektet hör till ett annat projekt';
  end if;
  return new;
end $$;

drop trigger if exists time_entries_check_subproject on public.time_entries;
create trigger time_entries_check_subproject before insert or update of subproject_id, project_id on public.time_entries
  for each row execute function public.check_time_subproject();

-- ---------- Sprintar: flera planerade ----------
drop index if exists public.sprints_one_planned;

-- Startar den planerade sprint som ligger först (eller en ny om ingen är planerad)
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

  select id into v_id from public.sprints
  where project_id = p_project and status = 'planned'
  order by starts_on, started_at
  limit 1;

  if v_id is not null then
    update public.sprints
    set status = 'active', name = coalesce(nullif(trim(p_name), ''), name), ends_on = p_ends_on,
        starts_on = current_date, started_at = now(), started_by = auth.uid()
    where id = v_id;
  else
    insert into public.sprints (project_id, name, ends_on, started_by)
    values (p_project, trim(p_name), p_ends_on, auth.uid())
    returning id into v_id;
    -- Ingen planering gjord: alla oavslutade ärenden i backlog följer med
    update public.tasks set sprint_id = v_id
    where project_id = p_project and sprint_id is null and status <> 'done';
  end if;
  return v_id;
end $$;

revoke execute on function public.start_sprint(uuid, text, date) from public, anon;
grant execute on function public.start_sprint(uuid, text, date) to authenticated;

-- ---------- Ärenden: ordning i listan ----------
alter table public.tasks add column if not exists list_order int;
update public.tasks set list_order = number where list_order is null and number is not null;
create index if not exists tasks_list_order_idx on public.tasks (project_id, list_order);

-- ---------- Prioritet: Hög, Normal, Låg ----------
alter table public.tasks drop constraint if exists tasks_priority_check;
update public.tasks set priority = 'high' where priority = 'urgent';
alter table public.tasks add constraint tasks_priority_check check (priority in ('low', 'medium', 'high'));

-- ---------- Länkade Google Docs/Sheets på ärenden ----------
create table if not exists public.task_documents (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  title      text not null check (length(trim(title)) > 0),
  url        text not null check (url ~ '^https://'),
  kind       text not null default 'other' check (kind in ('doc', 'sheet', 'slides', 'other')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists task_documents_task_idx on public.task_documents (task_id);
alter table public.task_documents enable row level security;
drop policy if exists "task_documents_all" on public.task_documents;
-- Ser du ärendet får du se och ändra dess dokument (samma som checklistan)
create policy "task_documents_all" on public.task_documents for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id))
  with check (exists (select 1 from public.tasks t where t.id = task_id));
grant select, insert, delete on public.task_documents to authenticated;

-- Länkade ärenden: bara inom samma projekt
create or replace function public.check_task_link_project()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select project_id from public.tasks where id = new.task_a) is distinct from
     (select project_id from public.tasks where id = new.task_b) then
    raise exception 'Länkade ärenden måste ligga i samma projekt';
  end if;
  return new;
end $$;

drop trigger if exists task_links_same_project on public.task_links;
create trigger task_links_same_project before insert on public.task_links
  for each row execute function public.check_task_link_project();

revoke execute on function public.protect_project_settings() from public, anon, authenticated;
revoke execute on function public.check_time_subproject() from public, anon, authenticated;
revoke execute on function public.check_task_link_project() from public, anon, authenticated;

-- Servern (Claude-kopplingen) använder service_role
grant select, insert, update, delete on public.subprojects, public.task_documents to service_role;
