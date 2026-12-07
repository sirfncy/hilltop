-- Att-göra-lista i Inbox: privata saker som behöver göras. Sorteras och planeras (till projekt) senare.
create table if not exists public.inbox_todos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title      text not null check (length(trim(title)) > 0),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists inbox_todos_user_idx on public.inbox_todos (user_id, done, created_at desc);
alter table public.inbox_todos enable row level security;

drop policy if exists "inbox_todos_own" on public.inbox_todos;
create policy "inbox_todos_own" on public.inbox_todos for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.inbox_todos to authenticated;
