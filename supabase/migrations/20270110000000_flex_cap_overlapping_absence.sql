-- =====================================================================
-- Flex: överlappande frånvaro samma dag räknades dubbelt.
-- T.ex. 4 h VAB + heldag sjuk samma dag gav 12 h frånvaro och för hög flex.
-- Nu summeras frånvaron per dag först och taket (en arbetsdag minus ev.
-- halvdag innan röd dag) gäller för dagen som helhet – samma regel som
-- veckovyn i Tidrapportering.
--
-- RLS: oförändrat. Funktionen läser bara den inloggades egna rader (auth.uid()).
-- =====================================================================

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
  away_per_day as (
    select days.day, sum(coalesce(a.hours_per_day, s.per_day)) as h
    from public.absence_requests a
    cross join s
    join days on days.day between a.start_date and a.end_date and public.is_workday(days.day)
    where a.user_id = auth.uid() and a.status = 'approved'
    group by days.day
  ),
  away as (
    select coalesce(sum(least(d.h, s.per_day - public.eve_hours(d.day))), 0) as h
    from away_per_day d cross join s
  )
  select case when (select since from s) is null then 0 else (select h from logged) + (select h from away) - (select h from expected) end,
         (select since from s)
$$;
