-- Löpande klocka på ett ärende: start/pausa/återuppta, en rad per (användare, ärende).
-- Bara en kan vara "running" åt gången per användare (partiellt unikt index) – startar man
-- klockan på ett annat ärende pausas den gamla automatiskt (se pauseOtherRunningTimers i koden).
-- Vid "logga tid" skapas en rad i time_entries och tidrad-raden tas bort.
create table if not exists public.task_timers (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users(id) on delete cascade,
  task_id              uuid not null references public.tasks(id) on delete cascade,
  started_at           timestamptz,
  accumulated_seconds  int not null default 0,
  status               text not null default 'running' check (status in ('running', 'paused')),
  created_at           timestamptz not null default now(),
  unique (user_id, task_id)
);

create unique index if not exists task_timers_one_running_per_user
  on public.task_timers (user_id) where (status = 'running');

alter table public.task_timers enable row level security;

drop policy if exists "task_timers_select" on public.task_timers;
create policy "task_timers_select" on public.task_timers for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "task_timers_insert" on public.task_timers;
create policy "task_timers_insert" on public.task_timers for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "task_timers_update" on public.task_timers;
create policy "task_timers_update" on public.task_timers for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "task_timers_delete" on public.task_timers;
create policy "task_timers_delete" on public.task_timers for delete to authenticated
  using (user_id = auth.uid());
