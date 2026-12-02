-- Tidsförslag man tackar nej till sparas som "dismissed" (0 h) så att samma
-- kalendermöte inte föreslås igen. Räknas aldrig som tid.
alter table public.time_entries drop constraint if exists time_entries_status_check;
alter table public.time_entries add constraint time_entries_status_check check (status in ('pending', 'approved', 'dismissed'));
alter table public.time_entries drop constraint if exists time_entries_hours_range;
alter table public.time_entries add constraint time_entries_hours_range
  check (hours >= 0 and hours <= 24 and (status <> 'approved' or hours > 0));
create index if not exists time_entries_user_status_idx on public.time_entries (user_id, status);
