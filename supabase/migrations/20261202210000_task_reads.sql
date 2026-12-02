-- =====================================================================
-- "Sedd": när någon öppnar ett ärende sparas vem och när.
-- En kommentar räknas som sedd av alla som öppnat ärendet efter att den skrevs.
-- =====================================================================
create table if not exists public.task_reads (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  seen_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_reads_user_idx on public.task_reads (user_id);

-- RLS: den som kan se ärendet ser vem som läst det; man markerar bara sig själv.
alter table public.task_reads enable row level security;

drop policy if exists "task_reads_read" on public.task_reads;
create policy "task_reads_read" on public.task_reads for select to authenticated
  using (public.can_read_task(task_id));

drop policy if exists "task_reads_insert" on public.task_reads;
create policy "task_reads_insert" on public.task_reads for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_read_task(task_id));

drop policy if exists "task_reads_update" on public.task_reads;
create policy "task_reads_update" on public.task_reads for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.task_reads to authenticated;
