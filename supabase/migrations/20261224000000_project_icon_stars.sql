-- Projektikon (rund bild) och stjärnmarkerade projekt per användare.
alter table public.projects add column if not exists icon_url text;

create table if not exists public.project_stars (
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, project_id)
);
alter table public.project_stars enable row level security;

drop policy if exists "project_stars_own" on public.project_stars;
create policy "project_stars_own" on public.project_stars for all to authenticated
  using (user_id = auth.uid() and not public.is_customer())
  with check (user_id = auth.uid() and not public.is_customer());
