-- =====================================================================
-- Support (servicedesk)
--
-- Ett supportärende är ett vanligt ärende (tasks) med is_support = true.
-- Det hamnar därför på projektets aktiva bräde, har kommentarer, tid,
-- status m.m. precis som andra ärenden – plus några supportfält:
--
--  · support_type   vad ärendet gäller (bugg, fråga, ändring …) – kunden väljer,
--                   supporten kan ändra. Syns i statistiken.
--  · sla_due_at     när ärendet senast ska vara löst (skapat + svarstid för prioriteten)
--  · first_response_at / started_at / resolved_at  – för statistik och mejl
--  · csat           kundens betyg (1–5) när ärendet är löst
--
-- Bara kunder skapar supportärenden. Ett vanligt ärende kan inte göras om till
-- support (eller tvärtom) i efterhand.
--
-- Supportschema: support_weeks säger vem som har supporten en viss vecka.
-- Saknas någon den veckan blir reservpersonen (eller första admin) ansvarig –
-- ett supportärende är aldrig otilldelat.
--
-- Mejl: kunden får mejl när ärendet tagits emot, påbörjats och lösts. Den
-- ansvariga får mejl när ett nytt ärende kommer in. Allt går via notifications
-- (samma mejlutskick som övriga notiser).
-- =====================================================================

-- ---------- Supportfält på ärenden ----------
alter table public.tasks
  add column if not exists is_support        boolean not null default false,
  add column if not exists support_type      text,
  add column if not exists support_url       text,
  add column if not exists sla_due_at        timestamptz,
  add column if not exists first_response_at timestamptz,
  add column if not exists started_at        timestamptz,
  add column if not exists resolved_at       timestamptz,
  add column if not exists csat              smallint,
  add column if not exists csat_comment      text;

do $$ begin
  alter table public.tasks add constraint tasks_support_type_check
    check (support_type is null or support_type in ('bugg', 'fraga', 'andring', 'incident', 'atkomst', 'ovrigt'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.tasks add constraint tasks_csat_check check (csat is null or csat between 1 and 5);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.tasks add constraint tasks_support_url_check check (support_url is null or (support_url ~ '^https?://' and length(support_url) <= 2000));
exception when duplicate_object then null; end $$;

create index if not exists tasks_support_idx on public.tasks (sla_due_at) where is_support;

-- ---------- Inställningar (en rad) ----------
create table if not exists public.support_settings (
  id               boolean primary key default true check (id),
  -- Timmar från att ärendet skapas tills det ska vara löst, per prioritet
  sla_hours        jsonb not null default '{"high": 8, "medium": 24, "low": 72}'::jsonb,
  -- Ansvarig när ingen har supporten en vecka (null = första admin)
  fallback_user_id uuid references public.profiles(id) on delete set null,
  updated_at       timestamptz not null default now()
);
insert into public.support_settings (id) values (true) on conflict do nothing;
alter table public.support_settings enable row level security;
-- Alla inloggade läser (kunden ser svarstiden i formuläret), admin ändrar
drop policy if exists "support_settings_read" on public.support_settings;
create policy "support_settings_read" on public.support_settings for select to authenticated using (true);
drop policy if exists "support_settings_write" on public.support_settings;
create policy "support_settings_write" on public.support_settings for update to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));
grant select, update on public.support_settings to authenticated;

-- ---------- Supportschema: vem har supporten vilken vecka ----------
create table if not exists public.support_weeks (
  week_start date primary key check (extract(isodow from week_start) = 1), -- måndag
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.support_weeks enable row level security;
drop policy if exists "support_weeks_read" on public.support_weeks;
create policy "support_weeks_read" on public.support_weeks for select to authenticated using (not public.is_customer());
drop policy if exists "support_weeks_write" on public.support_weeks;
create policy "support_weeks_write" on public.support_weeks for all to authenticated
  using (public.has_role('{admin,projektledare}')) with check (public.has_role('{admin,projektledare}'));
grant select, insert, update, delete on public.support_weeks to authenticated;

-- ---------- Vem har supporten en viss dag ----------
create or replace function public.support_responsible(p_day date default null)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select w.user_id from public.support_weeks w
       join public.profiles p on p.id = w.user_id and p.active and p.user_type <> 'kund'
      where w.week_start = date_trunc('week', coalesce(p_day, public.user_today()))::date),
    (select s.fallback_user_id from public.support_settings s
       join public.profiles p on p.id = s.fallback_user_id and p.active and p.user_type <> 'kund'),
    (select id from public.profiles where role = 'admin' and active and user_type <> 'kund' order by created_at, id limit 1)
  )
$$;
revoke execute on function public.support_responsible(date) from public, anon;
grant execute on function public.support_responsible(date) to authenticated, service_role;

create or replace function public.support_sla_hours(p_priority text)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (sla_hours ->> coalesce(p_priority, 'medium'))::int from public.support_settings), 24)
$$;
revoke execute on function public.support_sla_hours(text) from public, anon;
grant execute on function public.support_sla_hours(text) to authenticated, service_role;

-- ---------- Läs- och ändringsrätt: alla anställda hanterar support ----------
-- (Vanliga ärenden kräver projektmedlemskap – supporten ska kunna tas av vem som helst i teamet.)
drop policy if exists "tasks_read_support" on public.tasks;
create policy "tasks_read_support" on public.tasks for select to authenticated
  using (is_support and not public.is_customer());
drop policy if exists "tasks_update_support" on public.tasks;
create policy "tasks_update_support" on public.tasks for update to authenticated
  using (is_support and not public.is_customer()) with check (is_support and not public.is_customer());

-- ---------- Före insert/update: SLA, ansvarig och tidsstämplar ----------
create or replace function public.prepare_support_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  customer boolean := public.is_customer();
  rating   boolean := coalesce(current_setting('hilltop.support_rating', true), '') = '1';
begin
  if tg_op = 'INSERT' then
    if not new.is_support then return new; end if;
    if not customer then
      raise exception 'Bara kunder kan skapa supportärenden' using errcode = 'P0001';
    end if;
    if new.project_id is null then
      raise exception 'Ett supportärende måste höra till en kund' using errcode = 'P0001';
    end if;
    new.support_type := coalesce(new.support_type, 'ovrigt');
    new.sla_due_at := now() + make_interval(hours => public.support_sla_hours(new.priority));
    new.first_response_at := null;
    new.started_at := null;
    new.resolved_at := null;
    new.csat := null;
    new.csat_comment := null;
    -- Kunder väljer inte vem som tar ärendet; ingen ansvarig = den som har supporten
    if customer or new.assignee_id is null then
      new.assignee_id := public.support_responsible();
    end if;
    return new;
  end if;

  -- UPDATE: support eller inte bestäms när ärendet skapas
  new.is_support := old.is_support;
  if not new.is_support then return new; end if;

  if customer and not rating then
    -- Kunden kan kommentera och följa ärendet, men inte ändra supportfälten
    new.support_type := old.support_type;
    new.priority := old.priority;
    new.sla_due_at := old.sla_due_at;
    new.first_response_at := old.first_response_at;
    new.started_at := old.started_at;
    new.resolved_at := old.resolved_at;
    new.csat := old.csat;
    new.csat_comment := old.csat_comment;
  end if;

  if new.priority is distinct from old.priority then
    -- Ny prioritet = ny måltid, räknat från när ärendet kom in (som i Jira)
    new.sla_due_at := new.created_at + make_interval(hours => public.support_sla_hours(new.priority));
  end if;

  -- Aldrig otilldelat
  if new.assignee_id is null then
    new.assignee_id := public.support_responsible();
  end if;

  if new.status is distinct from old.status then
    if new.status = 'in_progress' then
      new.started_at := coalesce(new.started_at, now());
      new.first_response_at := coalesce(new.first_response_at, now());
    elsif new.status = 'done' then
      new.started_at := coalesce(new.started_at, now());
      new.first_response_at := coalesce(new.first_response_at, now());
      new.resolved_at := now();
    elsif old.status = 'done' then
      -- Återöppnat
      new.resolved_at := null;
      new.csat := null;
      new.csat_comment := null;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.prepare_support_task() from public, anon, authenticated;

drop trigger if exists tasks_prepare_support on public.tasks;
create trigger tasks_prepare_support
  before insert or update on public.tasks
  for each row execute function public.prepare_support_task();

-- ---------- Notistyper ----------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assigned', 'mention', 'comment', 'deadline', 'time_approval', 'absence_request', 'absence_decided',
                  'absence_cancelled', 'task_updated', 'support_new', 'support_received', 'support_started',
                  'support_resolved', 'support_sla'));

-- Nyckel + titel, t.ex. "WEB-12 · Inloggningen fungerar inte"
create or replace function public.support_label(p_task uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(p.code || '-' || t.number || ' · ', '') || t.title
  from public.tasks t left join public.projects p on p.id = t.project_id where t.id = p_task
$$;
revoke execute on function public.support_label(uuid) from public, anon, authenticated;

-- Tilldelningsnotisen hoppar över nya supportärenden – där skickas "Nytt supportärende" i stället
create or replace function public.notify_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.is_support then
    return new;
  end if;
  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and new.assignee_id is distinct from coalesce(auth.uid(), new.created_by) then
    perform public.push_notification(
      new.assignee_id, 'assigned', 'Nytt ärende till dig', new.title, new.id, new.project_id, null
    );
  end if;
  return new;
end $$;
revoke execute on function public.notify_assignment() from public, anon, authenticated;

-- ---------- Efter insert/update: notiser och mejl ----------
create or replace function public.notify_support()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  label       text;
  responsible uuid;
  me          uuid := coalesce(auth.uid(), new.created_by);
  to_customer boolean;
begin
  if not new.is_support then return new; end if;
  label := public.support_label(new.id);
  -- Kundmejlen går bara till den som rapporterade, och bara om det är en kund
  to_customer := exists (select 1 from public.profiles where id = new.created_by and user_type = 'kund' and active);

  if tg_op = 'INSERT' then
    responsible := public.support_responsible();
    -- Den som har supporten (och den som fick ärendet, om det är någon annan)
    if responsible is not null and responsible is distinct from me then
      perform public.push_notification(responsible, 'support_new', 'Nytt supportärende', label, new.id, new.project_id, 'support_new:' || new.id);
    end if;
    if new.assignee_id is not null and new.assignee_id is distinct from responsible and new.assignee_id is distinct from me then
      perform public.push_notification(new.assignee_id, 'support_new', 'Nytt supportärende', label, new.id, new.project_id, 'support_new:' || new.id);
    end if;
    if to_customer then
      perform public.push_notification(new.created_by, 'support_received', 'Vi har tagit emot ditt ärende', label, new.id, new.project_id, 'support_received:' || new.id);
    end if;
    return new;
  end if;

  if to_customer and new.status is distinct from old.status then
    if new.status = 'in_progress' and old.started_at is null then
      perform public.push_notification(new.created_by, 'support_started', 'Vi har börjat på ditt ärende', label, new.id, new.project_id, 'support_started:' || new.id);
    elsif new.status = 'done' then
      -- Kan lösas igen efter återöppning: ny notis varje gång
      perform public.push_notification(new.created_by, 'support_resolved', 'Ditt ärende är löst', label, new.id, new.project_id, null);
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.notify_support() from public, anon, authenticated;

drop trigger if exists tasks_notify_support on public.tasks;
create trigger tasks_notify_support
  after insert or update of status on public.tasks
  for each row execute function public.notify_support();

-- ---------- Första svar: första kommentaren från någon i teamet ----------
create or replace function public.support_first_response()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles where id = new.author_id and user_type = 'kund') then
    return new;
  end if;
  update public.tasks set first_response_at = now()
   where id = new.task_id and is_support and first_response_at is null;
  return new;
end $$;
revoke execute on function public.support_first_response() from public, anon, authenticated;

drop trigger if exists task_comments_support_first_response on public.task_comments;
create trigger task_comments_support_first_response after insert on public.task_comments
  for each row execute function public.support_first_response();

-- ---------- Kundens betyg när ärendet är löst ----------
create or replace function public.rate_support_task(p_task uuid, p_score int, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_score is null or p_score not between 1 and 5 then
    raise exception 'Betyget ska vara 1–5' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.support_rating', '1', true);
  update public.tasks
     set csat = p_score, csat_comment = nullif(left(trim(coalesce(p_comment, '')), 1000), '')
   where id = p_task and is_support and status = 'done' and created_by = auth.uid();
  get diagnostics n = row_count;
  perform set_config('hilltop.support_rating', '', true);
  if n = 0 then
    raise exception 'Ärendet finns inte eller är inte löst' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.rate_support_task(uuid, int, text) from public, anon;
grant execute on function public.rate_support_task(uuid, int, text) to authenticated;

-- ---------- Påminnelse när måltiden har passerat (körs av cron) ----------
create or replace function public.support_sla_sweep()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id, assignee_id, project_id from public.tasks
     where is_support and status <> 'done' and sla_due_at < now() and assignee_id is not null
  loop
    perform public.push_notification(r.assignee_id, 'support_sla', 'Supportärende över tid', public.support_label(r.id), r.id, r.project_id, 'support_sla:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.support_sla_sweep() from public, anon, authenticated;
grant execute on function public.support_sla_sweep() to service_role;
