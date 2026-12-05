-- Allokering: flera blockader per vecka med kommentar, samt justerad sprinttid.
-- kind = 'block'  → manuell blockad (flera per person/projekt/vecka, med kommentar i note)
-- kind = 'sprint' → person har dragit i den automatiska sprinttiden för projektet och veckan
-- RLS-policies finns sedan 20261204000000_allocation_privacy.sql (egen rad, admin alla) och gäller även nya kolumner.
alter table public.allocations add column if not exists kind text not null default 'block';
do $$ begin
  alter table public.allocations add constraint allocations_kind_check check (kind in ('block', 'sprint'));
exception when duplicate_object then null; end $$;

alter table public.allocations drop constraint if exists allocations_user_id_project_id_week_start_key;
create unique index if not exists allocations_sprint_unique
  on public.allocations (user_id, project_id, week_start) where kind = 'sprint';
create index if not exists allocations_user_week_idx on public.allocations (user_id, week_start);
