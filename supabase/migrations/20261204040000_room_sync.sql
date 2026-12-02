-- Mötesrum hämtas från organisationens rumskatalog i Google (Admin SDK), inte manuellt.
-- room_sync håller koll på när och av vem (vems Google-koppling) rummen senast hämtades,
-- så att listan kan uppdateras automatiskt varje dygn.
create table if not exists public.room_sync (
  id         int primary key default 1 check (id = 1),
  synced_by  uuid references public.profiles(id) on delete set null,
  synced_at  timestamptz,
  room_count int not null default 0
);

alter table public.room_sync enable row level security;
create policy "room_sync_read" on public.room_sync for select to authenticated using (true);
create policy "room_sync_admin" on public.room_sync for all to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));
grant select, insert, update, delete on public.room_sync to authenticated;
grant select, insert, update, delete on public.room_sync to service_role;
grant select, insert, update, delete on public.meeting_rooms to service_role;
