-- Organisationens mötesrum (Google-resurser). Alla inloggade ser dem, admin lägger till och tar bort.
create table if not exists public.meeting_rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  -- Rummets adress i Google Kalender, t.ex. c_123…@resource.calendar.google.com
  resource_email text not null unique check (resource_email like '%@%'),
  location    text,          -- t.ex. "SH, våning 2"
  capacity    int check (capacity is null or capacity > 0),
  created_at  timestamptz not null default now()
);

alter table public.meeting_rooms enable row level security;

create policy "meeting_rooms_read" on public.meeting_rooms for select to authenticated using (true);
create policy "meeting_rooms_admin" on public.meeting_rooms for all to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));

grant select, insert, update, delete on public.meeting_rooms to authenticated;
