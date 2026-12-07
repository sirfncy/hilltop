-- Saker du dolt i Inbox (mejl, inbjudningar, påminnelser) utan att läsa dem. Lista med inbox-id:n.
-- user_settings har redan RLS-policyn "user_settings_own" (var och en når bara sin egen rad).
alter table public.user_settings add column if not exists inbox_hidden jsonb not null default '[]'::jsonb;
