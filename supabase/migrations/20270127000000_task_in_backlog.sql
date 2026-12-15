-- =====================================================================
-- Löpande kunder (work_mode = 'continuous') får en riktig backlogg:
-- ett ärende ligger antingen på brädet eller i backloggen, aldrig båda.
-- Sprintkunder använder fortfarande sprint_id (brädet = aktiv sprint).
--
-- RLS: kolumnen ligger i public.tasks, så de befintliga policyerna
-- (tasks_read / tasks_insert / tasks_update) gäller oförändrat – samma
-- personer som får flytta ett ärende får lägga det i backloggen.
-- =====================================================================

alter table public.tasks add column if not exists in_backlog boolean not null default false;

comment on column public.tasks.in_backlog is
  'Löpande kunder: true = ärendet ligger i backloggen och syns inte på brädet.';

-- Brädets fråga filtrerar på projekt + backlog
create index if not exists tasks_project_backlog_idx on public.tasks (project_id, in_backlog) where parent_id is null;
