-- =====================================================================
-- Ledig halvdag innan röd dag (admin kan slå på).
-- Dagen före en röd dag på en vardag räknas då som en halv arbetsdag:
-- halva tiden fylls i automatiskt, så målet och flexen sänks med en halv dag.
-- =====================================================================

alter table public.app_settings add column if not exists half_day_before_holiday boolean not null default false;
-- RLS och rättigheter för app_settings finns sedan tidigare (alla läser, bara admin ändrar).

-- Vardag vars nästa dag är en röd dag på en vardag
create or replace function public.is_holiday_eve(d date)
returns boolean language sql immutable as $$
  select public.is_workday(d)
     and extract(isodow from d + 1) < 6
     and public.holiday_name(d + 1) is not null
$$;

-- Timmar som fylls i automatiskt för dagen (en halv arbetsdag om inställningen är på)
create or replace function public.eve_hours(d date)
returns numeric language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select half_day_before_holiday from public.app_settings where id = 1), false) and public.is_holiday_eve(d)
    then public.work_hours_per_day() / 2
    else 0
  end
$$;
grant execute on function public.eve_hours(date) to authenticated;

-- Flex: dagen före röd dag kräver en halv dag mindre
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
    select coalesce(sum(case when public.is_workday(day) then (select per_day from s) - public.eve_hours(day) else 0 end), 0) as h from days
  ),
  logged as (
    select coalesce(sum(hours), 0) as h from public.time_entries, s
    where user_id = auth.uid() and status = 'approved' and date >= s.since and date < s.today
  ),
  away as (
    select coalesce(sum(least(coalesce(a.hours_per_day, s.per_day), s.per_day - public.eve_hours(days.day))), 0) as h
    from public.absence_requests a
    cross join s
    join days on days.day between a.start_date and a.end_date and public.is_workday(days.day)
    where a.user_id = auth.uid() and a.status = 'approved'
  )
  select case when (select since from s) is null then 0 else (select h from logged) + (select h from away) - (select h from expected) end,
         (select since from s)
$$;
