-- =====================================================================
-- Semesterperiod: nya semesterdagar kommer en viss månad (t.ex. 1 april),
-- så saldot räknas från den dagen till samma dag året efter – inte per kalenderår.
--  · app_settings.vacation_year_start_month: månad (1–12) då perioden börjar, den 1:a. Admin ändrar.
--  · my_vacation() räknar på den period som innehåller din lokala dag idag.
-- RLS: oförändrat – app_settings läses av alla inloggade och ändras bara av admin (app_settings_admin).
-- =====================================================================
alter table public.app_settings add column if not exists vacation_year_start_month int not null default 4;
do $$ begin
  alter table public.app_settings add constraint app_settings_vacation_month_range check (vacation_year_start_month between 1 and 12);
exception when duplicate_object then null; end $$;

-- Semesterdagar (vardagar, del av dag räknas som andel) som en ansökan tar mellan två datum (inklusive)
create or replace function public.absence_days_in_range(p_start date, p_end date, p_hours numeric, p_from date, p_to date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(count(*), 0) * coalesce(least(p_hours / public.work_hours_per_day(), 1), 1)
  from generate_series(greatest(p_start, p_from), least(p_end, p_to), interval '1 day') d
  where public.is_workday(d::date)
$$;

-- Använda semesterdagar (väntande + godkända) för en person under en period
create or replace function public.vacation_days_used_in(p_user uuid, p_from date, p_to date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(public.absence_days_in_range(start_date, end_date, hours_per_day, p_from, p_to)), 0)
  from public.absence_requests
  where user_id = p_user and kind = 'semester' and status in ('pending', 'approved')
    and start_date <= p_to and end_date >= p_from
$$;

-- Din semester i nuvarande period (utifrån din lokala dag)
drop function if exists public.my_vacation(int);
create or replace function public.my_vacation()
returns table (total numeric, used numeric, remaining numeric, period_start date, period_end date)
language sql stable security definer set search_path = public as $$
  with s as (
    select public.user_today() as today,
           coalesce((select vacation_year_start_month from public.app_settings where id = 1), 4) as m
  ),
  per as (
    select make_date(extract(year from today)::int - case when extract(month from today)::int < m then 1 else 0 end, m, 1) as p_from
    from s
  )
  select p.vacation_days,
         public.vacation_days_used_in(p.id, per.p_from, (per.p_from + interval '1 year')::date - 1),
         p.vacation_days - public.vacation_days_used_in(p.id, per.p_from, (per.p_from + interval '1 year')::date - 1),
         per.p_from,
         (per.p_from + interval '1 year')::date - 1
  from public.profiles p, per where p.id = auth.uid()
$$;

revoke execute on function public.absence_days_in_range(date, date, numeric, date, date) from public, anon;
revoke execute on function public.vacation_days_used_in(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.my_vacation() from public, anon;
grant execute on function public.absence_days_in_range(date, date, numeric, date, date) to authenticated;
grant execute on function public.my_vacation() to authenticated;
