-- Sprinttid i allokeringen sätts när sprinten startar, i stället för att räknas om varje gång.
--
-- * När en sprint startar läggs det som återstår av varje ärende (estimat minus lagd tid, aldrig under 0)
--   på den ansvariga personen, delat lika på sprintens veckor (högst två: startveckan och veckan efter).
-- * Ett ärende som under sprinten dras in, får en ansvarig eller ett estimat, eller öppnas igen, räknas
--   som nytt: dess återstående tid läggs till, på sprintens återstående veckor. Varje ärende räknas en
--   gång per sprint (allocation_sprint_tasks).
-- * I övrigt påverkas allokeringen inte under sprinten. Timmarna går att ändra för hand i allokeringen
--   (raderna kind = 'sprint'); ett nytt ärende läggs ovanpå det ändrade värdet.
-- * Stängs sprinten tas sprinttiden bort från veckor som inte har börjat än.
-- * Bara startade sprintar ger tid i allokeringen – planerade gör det inte.

-- Vilka ärenden som räknats in i en sprints allokering, och hur mycket
create table if not exists public.allocation_sprint_tasks (
  sprint_id uuid not null references public.sprints(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hours numeric(6,2) not null default 0,
  created_at timestamptz not null default now(),
  primary key (sprint_id, task_id)
);
create index if not exists allocation_sprint_tasks_task_idx on public.allocation_sprint_tasks (task_id);
create index if not exists allocation_sprint_tasks_user_idx on public.allocation_sprint_tasks (user_id);

alter table public.allocation_sprint_tasks enable row level security;
-- Bara läsning: raderna skrivs av funktionerna nedan (security definer)
drop policy if exists allocation_sprint_tasks_read on public.allocation_sprint_tasks;
create policy allocation_sprint_tasks_read on public.allocation_sprint_tasks
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role('{admin}'::public.app_role[])));

/**
 * Veckorna (måndagar) som en sprints tid delas på: startveckan och veckan efter (högst två), även om
 * slutdatumet hamnar på måndagen i en tredje vecka. Börjar den en helg räknas nästa vecka som första.
 * Veckor som redan passerat tas bort; har hela sprinten passerat blir det den här veckan.
 */
create or replace function public.sprint_allocation_weeks(p_starts date, p_ends date, p_today date)
returns date[] language sql immutable set search_path = public as $$
  with b as (
    select
      case when extract(isodow from p_starts) >= 6
        then p_starts + (8 - extract(isodow from p_starts)::int)
        else p_starts - (extract(isodow from p_starts)::int - 1) end as first_week,
      coalesce(p_ends, p_starts + 13) - (extract(isodow from coalesce(p_ends, p_starts + 13))::int - 1) as last_week,
      p_today - (extract(isodow from p_today)::int - 1) as this_week
  ), w as (
    select first_week as week, this_week from b
    union all
    select first_week + 7, this_week from b where last_week > first_week
  )
  select coalesce(
    (select array_agg(week order by week) from w where week >= w.this_week),
    (select array[this_week] from b)
  )
$$;

/** Lägger ett ärendes återstående tid på den ansvariga i allokeringen – en gång per sprint. */
create or replace function public.allocate_sprint_task(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  s record;
  v_logged numeric;
  v_left numeric;
  v_weeks date[];
  v_n int;
  v_each numeric;
  i int;
begin
  select id, project_id, sprint_id, assignee_id, estimate_hours, status into t from public.tasks where id = p_task;
  if t.id is null or t.sprint_id is null or t.assignee_id is null or t.estimate_hours is null or t.status = 'done' then
    return;
  end if;
  select id, project_id, starts_on, ends_on into s from public.sprints where id = t.sprint_id and status = 'active';
  if s.id is null then
    return;
  end if;
  if exists (select 1 from public.allocation_sprint_tasks where sprint_id = s.id and task_id = t.id) then
    return;
  end if;

  select coalesce(sum(hours), 0) into v_logged from public.time_entries where task_id = t.id;
  v_left := greatest(0, t.estimate_hours - v_logged);
  insert into public.allocation_sprint_tasks (sprint_id, task_id, user_id, hours)
  values (s.id, t.id, t.assignee_id, v_left);
  if v_left <= 0 then
    return;
  end if;

  v_weeks := public.sprint_allocation_weeks(coalesce(s.starts_on, public.user_today(t.assignee_id)), s.ends_on, public.user_today(t.assignee_id));
  v_n := array_length(v_weeks, 1);
  v_each := round(v_left / v_n, 1);
  for i in 1..v_n loop
    insert into public.allocations (user_id, project_id, week_start, hours, kind)
    values (
      t.assignee_id, t.project_id, v_weeks[i],
      -- Sista veckan får det som blir över efter avrundningen
      case when i < v_n then v_each else round(v_left - v_each * (v_n - 1), 1) end,
      'sprint'
    )
    on conflict (user_id, project_id, week_start) where kind = 'sprint'
    do update set hours = least(999.9, public.allocations.hours + excluded.hours), updated_at = now();
  end loop;
end $$;
revoke execute on function public.allocate_sprint_task(uuid) from public, anon, authenticated;

/** Alla ärenden i en sprint som just startat */
create or replace function public.allocate_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_task uuid;
begin
  for v_task in select id from public.tasks where sprint_id = p_sprint loop
    perform public.allocate_sprint_task(v_task);
  end loop;
end $$;
revoke execute on function public.allocate_sprint(uuid) from public, anon, authenticated;

-- Sprinten startar → räkna in ärendena. Sprinten stängs → ta bort tiden i veckor som inte börjat.
create or replace function public.sprints_allocation_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_this_week date := public.user_today() - (extract(isodow from public.user_today())::int - 1);
  v_first date;
  v_last date;
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    perform public.allocate_sprint(new.id);
  elsif tg_op = 'UPDATE' and old.status = 'active' and new.status <> 'active' then
    v_first := coalesce(old.starts_on, v_this_week);
    v_first := v_first - (extract(isodow from v_first)::int - 1);
    v_last := coalesce(old.ends_on, coalesce(old.starts_on, v_this_week) + 13);
    v_last := v_last - (extract(isodow from v_last)::int - 1);
    delete from public.allocations
    where kind = 'sprint' and project_id = old.project_id
      and week_start > v_this_week and week_start between v_first and v_last;
  end if;
  return null;
end $$;

drop trigger if exists sprints_allocation on public.sprints;
create trigger sprints_allocation
  after insert or update of status on public.sprints
  for each row execute function public.sprints_allocation_trigger();

-- Ett ärende dras in i en pågående sprint, får ansvarig/estimat eller öppnas igen → räkna in det (en gång)
create or replace function public.tasks_sprint_allocation_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sprint_id is not null then
    perform public.allocate_sprint_task(new.id);
  end if;
  return null;
end $$;

drop trigger if exists tasks_sprint_allocation on public.tasks;
create trigger tasks_sprint_allocation
  after insert or update of sprint_id, assignee_id, estimate_hours, status on public.tasks
  for each row execute function public.tasks_sprint_allocation_trigger();

-- Pågående sprintar: lås det som återstår nu. Tidigare sprintjusteringar från och med den här veckan
-- gällde den gamla, uträknade tiden och ersätts.
delete from public.allocations
where kind = 'sprint' and week_start >= public.user_today() - (extract(isodow from public.user_today())::int - 1);
select public.allocate_sprint(id) from public.sprints where status = 'active';
