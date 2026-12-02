-- =====================================================================
-- Koppling till Google (just nu: läsa kalendern).
-- En rad per användare. Bara du själv ser och ändrar din koppling.
-- =====================================================================
create table if not exists public.google_connections (
  user_id       uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  google_email  text,
  refresh_token text not null,
  scopes        text,
  connected_at  timestamptz not null default now()
);

alter table public.google_connections enable row level security;

drop policy if exists "google_own_select" on public.google_connections;
create policy "google_own_select" on public.google_connections for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "google_own_insert" on public.google_connections;
create policy "google_own_insert" on public.google_connections for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "google_own_update" on public.google_connections;
create policy "google_own_update" on public.google_connections for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "google_own_delete" on public.google_connections;
create policy "google_own_delete" on public.google_connections for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.google_connections to authenticated;
