-- Kundnyckeln får vara högst 3 tecken (t.ex. HIL). Ärendenycklar räknas fram vid visning, så de följer med.
-- RLS: oförändrad.
update public.projects set code = 'SPA' where code = 'SPACE';
alter table public.projects drop constraint projects_code_format;
alter table public.projects add constraint projects_code_format check (code is null or code ~ '^[A-Z][A-Z0-9]{1,2}$');
