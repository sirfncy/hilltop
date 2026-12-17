-- =====================================================================
-- GitHub-koppling
--
--  (Direktlänken till en release är /kunder/<id>?flik=releaser&release=<id> – kunden är inloggad.)
--  Hilltop tar emot GitHubs webhook (push + pull request) från valfri organisation/profil,
--  kontrollerad med hemligheten i GITHUB_WEBHOOK_SECRET.
--  task_git_links: brancher, pull requests och commits som nämner ett ärendes nyckel
--     (t.ex. HIL-12), och om ändringen nått staging eller produktion.
-- =====================================================================

-- En tidigare version av den här migreringen gav releaser en delningsnyckel – den behövs inte
alter table public.releases drop column if exists share_token;

-- Kopplingen ställs in med miljövariabler (GITHUB_WEBHOOK_SECRET m.fl.), inte i databasen
drop table if exists public.github_connection;

create table if not exists public.task_git_links (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  repo        text not null,
  kind        text not null check (kind in ('branch', 'pull_request', 'commit')),
  ref         text not null,
  title       text,
  url         text,
  state       text check (state in ('open', 'merged', 'closed')),
  environment text check (environment in ('staging', 'production')),
  author      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (task_id, repo, kind, ref)
);
create index if not exists task_git_links_task_idx on public.task_git_links (task_id);

alter table public.task_git_links enable row level security;
revoke all on public.task_git_links from anon;
grant select on public.task_git_links to authenticated;
grant all on public.task_git_links to service_role;

-- Teamet ser kodläget på ärenden de får se. Kunder ser det bara via releaselänken.
drop policy if exists "task_git_links_read" on public.task_git_links;
create policy "task_git_links_read" on public.task_git_links for select to authenticated
  using (not public.is_customer() and exists (select 1 from public.tasks t where t.id = task_id));
