-- =====================================================================
-- Tidszon per användare (Sverige och Pakistan i teamet)
--
-- Regel: exakta tidpunkter (möten, kommentarer) sparas som timestamptz (UTC)
-- och visas i användarens tidszon. Rena kalenderdagar (tid, frånvaro,
-- allokering) sparas som date utifrån användarens LOKALA datum.
--
-- Databasens current_date är UTC – för en användare i Karachi efter 00:00
-- lokal tid (19:00 UTC) blev "idag" fel dag. Nu räknar vi "idag" i
-- användarens egen tidszon med public.user_today().
--
-- RLS: oförändrat. Kolumnen ändras via den befintliga policyn
-- profiles_update (din egen profil, admin alla).
-- =====================================================================

-- Giltig IANA-tidszon (t.ex. Europe/Stockholm, Asia/Karachi)
create or replace function public.is_valid_time_zone(p_tz text)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from pg_timezone_names where name = p_tz)
$$;

alter table public.profiles add column if not exists time_zone text not null default 'Europe/Stockholm';

create or replace function public.check_time_zone()
returns trigger language plpgsql set search_path = public as $$
begin
  if not public.is_valid_time_zone(new.time_zone) then
    raise exception 'Okänd tidszon: %', new.time_zone using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists profiles_check_time_zone on public.profiles;
create trigger profiles_check_time_zone before insert or update of time_zone on public.profiles
  for each row execute function public.check_time_zone();

-- Dagens datum i en användares tidszon (standard: den inloggade)
create or replace function public.user_today(p_user uuid default auth.uid())
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(
    (select time_zone from public.profiles where id = p_user),
    'Europe/Stockholm'
  ))::date
$$;
revoke execute on function public.user_today(uuid) from public, anon;
grant execute on function public.user_today(uuid) to authenticated;

-- ---------- Sprintar startar på användarens lokala datum ----------
alter table public.sprints alter column starts_on set default public.user_today();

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
        starts_on = public.user_today(), started_at = now(), started_by = auth.uid()
    where id = v_id;
  else
    insert into public.sprints (project_id, name, ends_on, started_by, starts_on)
    values (p_project, trim(p_name), p_ends_on, auth.uid(), public.user_today())
    returning id into v_id;
    -- Ingen planering gjord: alla oavslutade ärenden i backlog följer med
    update public.tasks set sprint_id = v_id
    where project_id = p_project and sprint_id is null and status <> 'done';
  end if;
  return v_id;
end $$;
revoke execute on function public.start_sprint(uuid, text, date) from public, anon;

-- ---------- Deadline idag – i din tidszon ----------
create or replace function public.ensure_deadline_notifications()
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  today date := public.user_today();
begin
  for r in
    select id, title, project_id from public.tasks
    where assignee_id = auth.uid() and due_date = today and status <> 'done'
  loop
    perform public.push_notification(
      auth.uid(), 'deadline', 'Deadline idag', r.title, r.id, r.project_id, 'deadline:' || r.id || ':' || today
    );
  end loop;
end $$;

-- ---------- Frånvaro: ta bort din egen tills den är över (din lokala dag) ----------
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated
  using ((user_id = auth.uid() and (status = 'pending' or end_date >= public.user_today())) or public.has_role('{admin}'));

-- ---------- Semester: innevarande år i din tidszon ----------
create or replace function public.my_vacation(p_year int default null)
returns table (total numeric, used numeric, remaining numeric)
language sql stable security definer set search_path = public as $$
  with y as (select coalesce(p_year, extract(year from public.user_today())::int) as yr)
  select p.vacation_days, public.vacation_days_used(p.id, y.yr), p.vacation_days - public.vacation_days_used(p.id, y.yr)
  from public.profiles p, y where p.id = auth.uid()
$$;

-- ---------- Flex: till och med igår i din tidszon ----------
create or replace function public.my_flex()
returns table (balance numeric, since date)
language sql stable security definer set search_path = public as $$
  with s as (
    select (
      select case when min(date) is null then null
                  else greatest(min(date), (select flex_start from public.app_settings where id = 1)) end
      from public.time_entries where user_id = auth.uid() and status = 'approved'
    ) as since,
    public.work_hours_per_day() as per_day,
    public.user_today() as today
  ),
  days as (
    select d::date as day from s, generate_series(s.since, s.today - 1, interval '1 day') d
    where s.since is not null
  ),
  expected as (
    select count(*) filter (where public.is_workday(day)) * (select per_day from s) as h from days
  ),
  logged as (
    select coalesce(sum(hours), 0) as h from public.time_entries, s
    where user_id = auth.uid() and status = 'approved' and date >= s.since and date < s.today
  ),
  away as (
    select coalesce(sum(least(coalesce(a.hours_per_day, s.per_day), s.per_day)), 0) as h
    from public.absence_requests a
    cross join s
    join days on days.day between a.start_date and a.end_date and public.is_workday(days.day)
    where a.user_id = auth.uid() and a.status = 'approved'
  )
  select case when (select since from s) is null then 0 else (select h from logged) + (select h from away) - (select h from expected) end,
         (select since from s)
$$;
