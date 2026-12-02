-- Vilket företag användaren tillhör (anges när admin bjuder in).
alter table public.profiles add column if not exists company text;
