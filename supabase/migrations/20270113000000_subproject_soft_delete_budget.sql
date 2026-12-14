-- Subprojekt: egen budget, och borttagning som inte raderar något.
-- Ett borttaget subprojekt får deleted_at och slutar synas i inställningar och vid tidrapportering,
-- men raden finns kvar så att redan registrerad tid behåller sitt namn och timpris under Statistik.
alter table public.subprojects add column if not exists budget numeric(12,2) check (budget is null or budget >= 0);
alter table public.subprojects add column if not exists deleted_at timestamptz;

-- Namnet ska bara vara unikt bland subprojekt som inte är borttagna
alter table public.subprojects drop constraint if exists subprojects_project_id_name_key;
create unique index if not exists subprojects_project_name_live
  on public.subprojects (project_id, name) where deleted_at is null;

-- RLS-policies finns redan (läs: can_manage_project, skriv: is_admin) och gäller även de nya kolumnerna.
