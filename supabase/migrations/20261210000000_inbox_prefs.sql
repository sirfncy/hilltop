-- Vad du vill se i Inbox. "off" listar det som är bortvalt (källor och notistyper); tomt = allt visas.
-- user_settings har redan RLS-policyn "user_settings_own" (var och en når bara sin egen rad).
alter table public.user_settings add column if not exists inbox_prefs jsonb not null default '{}'::jsonb;
