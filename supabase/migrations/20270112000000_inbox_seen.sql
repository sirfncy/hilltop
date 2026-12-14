-- Kort i Inbox som du redan sett (mejl, inbjudningar, påminnelser, födelsedagar, ledigheter). Lista med inbox-id:n.
-- Notiser har eget lästläge (notifications.read_at). Ett sett kort ligger kvar i listan men tonas ner
-- och räknas inte i märket vid Inbox.
-- user_settings har redan RLS-policyn "user_settings_own" (var och en når bara sin egen rad).
alter table public.user_settings add column if not exists inbox_seen jsonb not null default '[]'::jsonb;
