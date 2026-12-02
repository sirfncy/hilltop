-- =====================================================================
-- Workhub – grundschema
-- Kör i Supabase: SQL Editor → klistra in → Run  (eller: supabase db push)
-- =====================================================================

-- ---------- Typer ----------
create type app_role       as enum ('admin', 'projektledare', 'medarbetare', 'ekonomi');
create type project_status as enum ('planerat', 'aktivt', 'pausat', 'avslutat');
create type task_status    as enum ('inbox', 'todo', 'in_progress', 'done');
create type task_source    as enum ('manual', 'jira', 'gmail', 'calendar', 'severa');
create type invoice_status as enum ('utkast', 'klar', 'skickad', 'betald');
create type ticket_status  as enum ('ny', 'pagaende', 'vantar', 'lost');
create type ticket_priority as enum ('lag', 'normal', 'hog', 'kritisk');
create type sync_provider  as enum ('jira', 'severa', 'gmail', 'google_calendar');

-- ---------- Hjälpfunktioner ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ---------- Profiler (en per användare) ----------
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  email            text,
  full_name        text,
  avatar_url       text,
  role             app_role not null default 'medarbetare',
  weekly_capacity  numeric(4,1) not null default 40,   -- timmar/vecka
  jira_account_id  text unique,
  severa_user_guid text unique,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Rollkoll som används i rättighetsreglerna nedan
create or replace function public.has_role(roles app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = any(roles) from public.profiles where id = auth.uid()), false)
$$;

-- Skapa profil automatiskt när någon registreras
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Bara admin får ändra roll
create or replace function public.protect_role()
returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role and not public.has_role(array['admin']::app_role[]) then
    raise exception 'Endast admin kan ändra roller';
  end if;
  return new;
end $$;

create trigger profiles_protect_role before update on public.profiles
  for each row execute function public.protect_role();

-- ---------- Kunder ----------
create table public.clients (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  org_number           text,
  severa_customer_guid text unique,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ---------- Projekt ----------
create table public.projects (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid references public.clients(id) on delete set null,
  name                text not null,
  code                text unique,
  status              project_status not null default 'aktivt',
  project_manager_id  uuid references public.profiles(id) on delete set null,
  budget_hours        numeric(8,1),
  budget_amount       numeric(12,2),
  hourly_rate         numeric(8,2),
  start_date          date,
  end_date            date,
  jira_project_key    text unique,      -- t.ex. "ABC"
  severa_project_guid text unique,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.project_members (
  project_id uuid references public.projects(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  primary key (project_id, user_id)
);

create or replace function public.is_project_member(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where project_id = p and user_id = auth.uid())
$$;

-- ---------- Bräden (kanban, speglar Jira-boards) ----------
create table public.boards (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid references public.projects(id) on delete cascade,
  name          text not null,
  jira_board_id bigint unique,
  created_at    timestamptz not null default now()
);

create table public.board_columns (
  id          uuid primary key default gen_random_uuid(),
  board_id    uuid not null references public.boards(id) on delete cascade,
  name        text not null,
  position    int  not null default 0,
  jira_status text            -- mappning mot Jira-status
);

-- ---------- Tasks (Veckoplan, Mitt arbete, Inbox, Bräden) ----------
create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  description     text,
  status          task_status not null default 'inbox',
  source          task_source not null default 'manual',
  is_event        boolean not null default false,       -- kalenderhändelse, inte en task
  project_id      uuid references public.projects(id) on delete set null,
  board_column_id uuid references public.board_columns(id) on delete set null,
  assignee_id     uuid references public.profiles(id) on delete set null,
  created_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  scheduled_date  date,           -- vilken dag i veckoplanen
  start_at        timestamptz,    -- tidsatt i kalendern (null = "ej tid")
  end_at          timestamptz,
  due_date        date,
  estimate_hours  numeric(6,2),
  sort_order      int not null default 0,
  completed_at    timestamptz,
  jira_issue_key  text unique,    -- t.ex. "ABC-123"
  external_id     text,           -- Gmail-/kalender-id
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index tasks_assignee_date_idx on public.tasks (assignee_id, scheduled_date);

-- ---------- Allokering ----------
create table public.allocations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  week_start date not null,       -- måndag
  hours      numeric(5,1) not null check (hours >= 0),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, project_id, week_start)
);

-- ---------- Tidrapportering ----------
create table public.time_entries (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id        uuid references public.projects(id) on delete set null,
  task_id           uuid references public.tasks(id) on delete set null,
  date              date not null,
  hours             numeric(5,2) not null check (hours > 0 and hours <= 24),
  description       text,
  billable          boolean not null default true,
  locked            boolean not null default false,    -- låst efter fakturering
  severa_entry_guid text unique,
  synced_at         timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index time_entries_user_date_idx on public.time_entries (user_id, date);

-- ---------- Fakturering ----------
create table public.invoices (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid references public.clients(id) on delete set null,
  project_id          uuid references public.projects(id) on delete set null,
  period_start        date,
  period_end          date,
  status              invoice_status not null default 'utkast',
  amount              numeric(12,2),
  severa_invoice_guid text unique,
  created_by          uuid references public.profiles(id) default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------- Support ----------
create table public.support_tickets (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid references public.clients(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,
  title          text not null,
  description    text,
  status         ticket_status not null default 'ny',
  priority       ticket_priority not null default 'normal',
  assignee_id    uuid references public.profiles(id) on delete set null,
  reporter_email text,
  jira_issue_key text unique,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------- Synklogg för integrationer ----------
create table public.sync_runs (
  id          uuid primary key default gen_random_uuid(),
  provider    sync_provider not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  message     text,
  items       int default 0
);

-- ---------- updated_at-triggers ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','clients','projects','tasks','allocations','time_entries','invoices','support_tickets']
  loop
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- =====================================================================
-- Rättigheter (Row Level Security)
-- =====================================================================
alter table public.profiles        enable row level security;
alter table public.clients         enable row level security;
alter table public.projects        enable row level security;
alter table public.project_members enable row level security;
alter table public.boards          enable row level security;
alter table public.board_columns   enable row level security;
alter table public.tasks           enable row level security;
alter table public.allocations     enable row level security;
alter table public.time_entries    enable row level security;
alter table public.invoices        enable row level security;
alter table public.support_tickets enable row level security;
alter table public.sync_runs       enable row level security;

-- Profiler: alla inloggade ser kollegor; man ändrar sin egen, admin alla
create policy "profiles_read"   on public.profiles for select to authenticated using (true);
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_role('{admin}'));

-- Kunder & projekt: alla läser; admin/projektledare ändrar
create policy "clients_read"  on public.clients for select to authenticated using (true);
create policy "clients_write" on public.clients for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

create policy "projects_read"  on public.projects for select to authenticated using (true);
create policy "projects_write" on public.projects for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

create policy "members_read"  on public.project_members for select to authenticated using (true);
create policy "members_write" on public.project_members for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

create policy "boards_read"  on public.boards for select to authenticated using (true);
create policy "boards_write" on public.boards for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

create policy "columns_read"  on public.board_columns for select to authenticated using (true);
create policy "columns_write" on public.board_columns for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

-- Tasks: mina egna, mitt projekts, eller allt för admin/projektledare
create policy "tasks_read" on public.tasks for select to authenticated using (
  assignee_id = auth.uid() or created_by = auth.uid()
  or (project_id is not null and public.is_project_member(project_id))
  or public.has_role('{admin,projektledare}')
);
create policy "tasks_insert" on public.tasks for insert to authenticated with check (true);
create policy "tasks_update" on public.tasks for update to authenticated using (
  assignee_id = auth.uid() or created_by = auth.uid()
  or (project_id is not null and public.is_project_member(project_id))
  or public.has_role('{admin,projektledare}')
);
create policy "tasks_delete" on public.tasks for delete to authenticated using (
  created_by = auth.uid() or public.has_role('{admin,projektledare}')
);

-- Allokering: alla ser; admin/projektledare planerar
create policy "alloc_read"  on public.allocations for select to authenticated using (true);
create policy "alloc_write" on public.allocations for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));

-- Tid: egen tid (ej låst); admin/projektledare/ekonomi ser all tid
create policy "time_read" on public.time_entries for select to authenticated using (
  user_id = auth.uid() or public.has_role('{admin,projektledare,ekonomi}')
);
create policy "time_insert" on public.time_entries for insert to authenticated with check (
  user_id = auth.uid() or public.has_role('{admin}')
);
create policy "time_update" on public.time_entries for update to authenticated using (
  (user_id = auth.uid() and not locked) or public.has_role('{admin,ekonomi}')
);
create policy "time_delete" on public.time_entries for delete to authenticated using (
  (user_id = auth.uid() and not locked) or public.has_role('{admin}')
);

-- Fakturor: läses av admin/projektledare/ekonomi; ändras av admin/ekonomi
create policy "invoices_read" on public.invoices for select to authenticated
  using (public.has_role('{admin,projektledare,ekonomi}'));
create policy "invoices_write" on public.invoices for all to authenticated
  using (public.has_role('{admin,ekonomi}')) with check (public.has_role('{admin,ekonomi}'));

-- Support: alla inloggade läser och skapar; admin tar bort
create policy "tickets_read"   on public.support_tickets for select to authenticated using (true);
create policy "tickets_insert" on public.support_tickets for insert to authenticated with check (true);
create policy "tickets_update" on public.support_tickets for update to authenticated using (true);
create policy "tickets_delete" on public.support_tickets for delete to authenticated using (public.has_role('{admin}'));

-- Synklogg: bara admin
create policy "sync_read" on public.sync_runs for select to authenticated using (public.has_role('{admin}'));
