-- Support per kund: när den är avstängd ser kundens personer inte Support-fliken och kan inte skapa
-- supportärenden. Påslagen som standard. Bara admin ändrar den (samma uppdateringsregel som övriga
-- kundinställningar på projects).
alter table public.projects add column if not exists support_enabled boolean not null default true;

-- Kunder får bara skapa supportärenden när supporten är påslagen för kunden
drop policy if exists "tasks_insert" on public.tasks;
create policy "tasks_insert" on public.tasks for insert to authenticated with check (
  (created_by is null or created_by = (select auth.uid()))
  and (
    not (select public.is_customer())
    or (
      project_id is not null
      and public.is_project_member(project_id)
      and (
        coalesce(is_support, false) = false
        or exists (select 1 from public.projects p where p.id = project_id and p.support_enabled)
      )
    )
  )
);
