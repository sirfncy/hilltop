-- Claude väljer själv projekt för ärenden från mejl/Slack. Vi sparar avsändare och valt projekt
-- så att Claude lär sig vilka avsändare som brukar höra till vilket projekt.
alter table public.intake_items add column if not exists project_id uuid references public.projects(id) on delete set null;
alter table public.intake_items add column if not exists sender text;
create index if not exists intake_items_project_idx on public.intake_items (project_id) where project_id is not null;
