-- Snabbuppgifter går att dra i egen ordning (Mitt arbete). Ordningen är ett tal: en flyttad uppgift
-- får ett värde mellan sina nya grannar. Nya uppgifter hamnar sist (värdet är tiden de skapades).
-- RLS: oförändrad – "inbox_todos_own" (user_id = auth.uid()) gäller även den nya kolumnen.
alter table public.inbox_todos add column if not exists position double precision;
update public.inbox_todos set position = extract(epoch from created_at) where position is null;
alter table public.inbox_todos alter column position set default extract(epoch from now());
alter table public.inbox_todos alter column position set not null;
create index if not exists inbox_todos_user_position_idx on public.inbox_todos (user_id, position);
