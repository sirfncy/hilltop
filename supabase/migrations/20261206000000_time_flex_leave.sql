-- =====================================================================
-- Tidrapportering: debiterbart, arbetstid per vecka, flex och ledighet
--  · projects.billable: ej debiterbara projekt (t.ex. internt) – då väljs
--    inte debiterbart per tidspost.
--  · app_settings.weekly_hours: arbetstid per vecka (admin). Per dag = /5.
--  · Flex: allt du registrerat (plus godkänd frånvaro) minus arbetstiden,
--    räknat från flex_start till och med igår.
--  · profiles.vacation_days: semesterdagar per år. Du kan inte ansöka om
--    mer semester än du har kvar.
--  · Fler sorters frånvaro: föräldraledighet och sjuk (sjuk godkänns direkt).
--  · Notiser till admin vid ansökan/borttagning och till dig vid beslut.
--  · Röda dagar (plus jul-, midsommar- och nyårsafton) räknas fram per år.
--    De kräver ingen tid och drar inga semesterdagar.
-- =====================================================================

-- ---------- Debiterbart ----------
alter table public.projects add column if not exists billable boolean not null default true;

-- ---------- Arbetstid per vecka och flex ----------
alter table public.app_settings add column if not exists weekly_hours numeric(5,2);
update public.app_settings set weekly_hours = daily_hours * 5 where weekly_hours is null;
alter table public.app_settings alter column weekly_hours set default 40;
alter table public.app_settings alter column weekly_hours set not null;
do $$ begin
  alter table public.app_settings add constraint app_settings_weekly_hours_range check (weekly_hours > 0 and weekly_hours <= 80);
exception when duplicate_object then null; end $$;

-- Flex räknas från den här dagen (måndagen veckan funktionen infördes)
alter table public.app_settings add column if not exists flex_start date not null default date '2026-11-30';

-- Arbetstid per dag följer veckan
create or replace function public.sync_daily_hours()
returns trigger language plpgsql as $$
begin
  if new.weekly_hours is distinct from old.weekly_hours then
    new.daily_hours := round(new.weekly_hours / 5 * 4) / 4;
  end if;
  return new;
end $$;
drop trigger if exists app_settings_sync_daily on public.app_settings;
create trigger app_settings_sync_daily before update on public.app_settings
  for each row execute function public.sync_daily_hours();

create or replace function public.work_hours_per_day()
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select weekly_hours / 5 from public.app_settings where id = 1), 8)
$$;

-- ---------- Röda dagar ----------
-- Påskdagen enligt gregorianska kalendern
create or replace function public.easter_sunday(y int)
returns date language plpgsql immutable as $$
declare a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int;
begin
  a := y % 19; b := y / 100; c := y % 100; d := b / 4; e := b % 4; f := (b + 8) / 25; g := (b - f + 1) / 3;
  h := (19 * a + b - d - g + 15) % 30; i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  return make_date(y, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
end $$;

-- Namnet på helgdagen, eller null för en vanlig dag (samma regler som src/lib/holidays.ts)
create or replace function public.holiday_name(d date)
returns text language plpgsql immutable as $$
declare
  y int := extract(year from d)::int;
  e date := public.easter_sunday(extract(year from d)::int);
  md text := to_char(d, 'MM-DD');
  dow int := extract(isodow from d)::int;
begin
  return case
    when md = '01-01' then 'Nyårsdagen'
    when md = '01-06' then 'Trettondedag jul'
    when d = e - 2 then 'Långfredagen'
    when d = e then 'Påskdagen'
    when d = e + 1 then 'Annandag påsk'
    when md = '05-01' then 'Första maj'
    when d = e + 39 then 'Kristi himmelsfärdsdag'
    when d = e + 49 then 'Pingstdagen'
    when md = '06-06' then 'Sveriges nationaldag'
    when dow = 5 and d between make_date(y, 6, 19) and make_date(y, 6, 25) then 'Midsommarafton'
    when dow = 6 and d between make_date(y, 6, 20) and make_date(y, 6, 26) then 'Midsommardagen'
    when dow = 6 and d between make_date(y, 10, 31) and make_date(y, 11, 6) then 'Alla helgons dag'
    when md = '12-24' then 'Julafton'
    when md = '12-25' then 'Juldagen'
    when md = '12-26' then 'Annandag jul'
    when md = '12-31' then 'Nyårsafton'
  end;
end $$;

-- Arbetsdag = måndag–fredag som inte är en röd dag
create or replace function public.is_workday(d date)
returns boolean language sql immutable as $$
  select extract(isodow from d) < 6 and public.holiday_name(d) is null
$$;

-- ---------- Semesterdagar ----------
alter table public.profiles add column if not exists vacation_days numeric(4,1) not null default 25;

-- Bara admin ändrar roll och semesterdagar
create or replace function public.protect_role()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.has_role(array['admin']::app_role[]) then
    if new.role is distinct from old.role then
      raise exception 'Endast admin kan ändra roller';
    end if;
    if new.vacation_days is distinct from old.vacation_days then
      raise exception 'Endast admin kan ändra semesterdagar';
    end if;
  end if;
  return new;
end $$;

-- ---------- Fler sorters frånvaro ----------
alter table public.absence_requests drop constraint if exists absence_requests_kind_check;
alter table public.absence_requests add constraint absence_requests_kind_check
  check (kind in ('semester', 'ledighet', 'foraldraledighet', 'vab', 'sjuk'));

-- Sjuk behöver inget beslut – det registreras som godkänt direkt
drop policy if exists "absence_insert" on public.absence_requests;
create policy "absence_insert" on public.absence_requests for insert to authenticated
  with check (
    user_id = auth.uid() and decided_by is null
    and (status = 'pending' or (kind = 'sjuk' and status = 'approved'))
  );

-- Ta bort: din egen om den väntar eller inte är över än (dagarna kommer tillbaka). Admin alltid.
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated
  using ((user_id = auth.uid() and (status = 'pending' or end_date >= current_date)) or public.has_role('{admin}'));

-- Semesterdagar (vardagar, delar av dagar räknas som andel) som en ansökan tar under ett visst år
create or replace function public.absence_days_in_year(p_start date, p_end date, p_hours numeric, p_year int)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(count(*), 0) * coalesce(least(p_hours / public.work_hours_per_day(), 1), 1)
  from generate_series(
    greatest(p_start, make_date(p_year, 1, 1)),
    least(p_end, make_date(p_year, 12, 31)),
    interval '1 day'
  ) d
  where public.is_workday(d::date)
$$;

-- Använda semesterdagar (väntande + godkända) för en person och ett år
create or replace function public.vacation_days_used(p_user uuid, p_year int, p_except uuid default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(public.absence_days_in_year(start_date, end_date, hours_per_day, p_year)), 0)
  from public.absence_requests
  where user_id = p_user and kind = 'semester' and status in ('pending', 'approved')
    and (p_except is null or id <> p_except)
    and start_date <= make_date(p_year, 12, 31) and end_date >= make_date(p_year, 1, 1)
$$;

-- Din semester i år: totalt, använt och kvar
create or replace function public.my_vacation(p_year int default extract(year from current_date)::int)
returns table (total numeric, used numeric, remaining numeric)
language sql stable security definer set search_path = public as $$
  select p.vacation_days, public.vacation_days_used(p.id, p_year), p.vacation_days - public.vacation_days_used(p.id, p_year)
  from public.profiles p where p.id = auth.uid()
$$;

-- Stoppar semester som är mer än du har kvar (per kalenderår)
create or replace function public.check_vacation_balance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  y int;
  left_days numeric;
begin
  if new.kind <> 'semester' or new.status = 'rejected' then
    return new;
  end if;
  for y in select generate_series(extract(year from new.start_date)::int, extract(year from new.end_date)::int) loop
    select p.vacation_days - public.vacation_days_used(p.id, y, new.id) into left_days
      from public.profiles p where p.id = new.user_id;
    if public.absence_days_in_year(new.start_date, new.end_date, new.hours_per_day, y) > coalesce(left_days, 0) then
      raise exception 'Du har inte tillräckligt med semesterdagar kvar (% kvar %).', greatest(coalesce(left_days, 0), 0), y
        using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists absence_check_vacation on public.absence_requests;
create trigger absence_check_vacation before insert or update of kind, start_date, end_date, hours_per_day, status
  on public.absence_requests for each row execute function public.check_vacation_balance();

-- ---------- Flex ----------
-- Ditt flexsaldo: registrerad tid + godkänd frånvaro – arbetstid, från flex_start till och med igår.
-- Röda dagar kräver ingen tid; jobbar du ändå går det till flex.
create or replace function public.my_flex()
returns table (balance numeric, since date)
language sql stable security definer set search_path = public as $$
  with s as (
    -- Från din första registrerade tid (men tidigast flex_start). Ingen tid än = inget saldo.
    select (
      select case when min(date) is null then null
                  else greatest(min(date), (select flex_start from public.app_settings where id = 1)) end
      from public.time_entries where user_id = auth.uid() and status = 'approved'
    ) as since,
    public.work_hours_per_day() as per_day
  ),
  days as (
    select d::date as day from s, generate_series(s.since, current_date - 1, interval '1 day') d
    where s.since is not null
  ),
  expected as (
    select count(*) filter (where public.is_workday(day)) * (select per_day from s) as h from days
  ),
  logged as (
    select coalesce(sum(hours), 0) as h from public.time_entries, s
    where user_id = auth.uid() and status = 'approved' and date >= s.since and date < current_date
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

-- ---------- Notiser om ledighet ----------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assigned', 'mention', 'deadline', 'ai_task', 'time_approval', 'absence_request', 'absence_decided', 'absence_cancelled'));
alter table public.notifications add column if not exists absence_id uuid references public.absence_requests(id) on delete set null;

create or replace function public.absence_label(p_kind text)
returns text language sql immutable as $$
  select case p_kind
    when 'semester' then 'semester' when 'ledighet' then 'ledighet' when 'foraldraledighet' then 'föräldraledighet'
    when 'vab' then 'VAB' when 'sjuk' then 'sjukfrånvaro' else p_kind end
$$;

create or replace function public.absence_dates(p_start date, p_end date)
returns text language sql immutable as $$
  select case when p_start = p_end then to_char(p_start, 'YYYY-MM-DD') else to_char(p_start, 'YYYY-MM-DD') || ' – ' || to_char(p_end, 'YYYY-MM-DD') end
$$;

create or replace function public.notify_absence()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  who text;
  adm uuid;
  r public.absence_requests;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select coalesce(full_name, email, 'Någon') into who from public.profiles where id = r.user_id;

  if tg_op = 'INSERT' then
    for adm in select id from public.profiles where role = 'admin' and active and id <> r.user_id loop
      if public.wants_notification(adm, 'absence_request') then
        insert into public.notifications (user_id, type, title, body, actor_id, absence_id)
        values (adm, 'absence_request',
          case when r.kind = 'sjuk' then who || ' är sjuk' else who || ' ansöker om ' || public.absence_label(r.kind) end,
          public.absence_dates(r.start_date, r.end_date), r.user_id, r.id);
      end if;
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    if new.user_id is distinct from auth.uid() and public.wants_notification(new.user_id, 'absence_decided') then
      insert into public.notifications (user_id, type, title, body, actor_id, absence_id)
      values (new.user_id, 'absence_decided',
        initcap(public.absence_label(new.kind)) || case when new.status = 'approved' then ' godkänd' else ' nekad' end,
        public.absence_dates(new.start_date, new.end_date), auth.uid(), new.id);
    end if;
  elsif tg_op = 'DELETE' and old.user_id = auth.uid() then
    for adm in select id from public.profiles where role = 'admin' and active and id <> old.user_id loop
      if public.wants_notification(adm, 'absence_cancelled') then
        insert into public.notifications (user_id, type, title, body, actor_id)
        values (adm, 'absence_cancelled', who || ' tog bort sin ' || public.absence_label(old.kind),
          public.absence_dates(old.start_date, old.end_date) || case when old.status = 'approved' then ' (var godkänd)' else '' end, old.user_id);
      end if;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists absence_notify on public.absence_requests;
create trigger absence_notify after insert or update of status or delete on public.absence_requests
  for each row execute function public.notify_absence();

-- ---------- Rättigheter ----------
revoke execute on function public.absence_days_in_year(date, date, numeric, int) from public, anon;
revoke execute on function public.vacation_days_used(uuid, int, uuid) from public, anon, authenticated;
revoke execute on function public.my_vacation(int) from public, anon;
revoke execute on function public.my_flex() from public, anon;
revoke execute on function public.work_hours_per_day() from public, anon;
revoke execute on function public.notify_absence() from public, anon, authenticated;
revoke execute on function public.check_vacation_balance() from public, anon, authenticated;
grant execute on function public.holiday_name(date) to authenticated;
grant execute on function public.is_workday(date) to authenticated;
grant execute on function public.absence_days_in_year(date, date, numeric, int) to authenticated;
grant execute on function public.my_vacation(int) to authenticated;
grant execute on function public.my_flex() to authenticated;
grant execute on function public.work_hours_per_day() to authenticated;
