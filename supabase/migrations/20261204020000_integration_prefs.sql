-- Vilka integrationsfunktioner du har slagit av (allt är på från början).
-- Nycklar: calendar_week, calendar_time, calendar_busy, claude_time, claude_tasks
alter table public.user_settings add column if not exists integrations jsonb not null default '{}'::jsonb;
