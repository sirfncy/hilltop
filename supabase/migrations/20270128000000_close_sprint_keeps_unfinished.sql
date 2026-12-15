-- =====================================================================
-- Stäng sprint: ärenden som inte är klara ligger kvar på brädet.
-- De flyttas till nästa förberedda sprint. Finns ingen skapas den
-- ("Sprint N+1") – tidigare hamnade de i backloggen och brädet blev tomt.
--
-- RLS: oförändrat. Funktionen är security definer men kontrollerar
-- can_manage_project() precis som tidigare, och skapar bara en sprint i
-- samma projekt som sprinten som stängs.
-- =====================================================================

create or replace function public.close_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
  v_next uuid;
  v_count int;
begin
  select project_id into v_project from public.sprints where id = p_sprint and status = 'active';
  if v_project is null then
    raise exception 'Sprinten finns inte eller är redan stängd';
  end if;
  if not public.can_manage_project(v_project) then
    raise exception 'Bara projektets medlemmar kan stänga en sprint';
  end if;

  select id into v_next from public.sprints
  where project_id = v_project and status = 'planned'
  order by starts_on, started_at
  limit 1;

  -- Ingen nästa sprint men ofärdiga ärenden: skapa nästa så att de ligger kvar på brädet
  if v_next is null and exists (
    select 1 from public.tasks where sprint_id = p_sprint and status <> 'done' and parent_id is null
  ) then
    select count(*) into v_count from public.sprints where project_id = v_project;
    insert into public.sprints (project_id, name, status, starts_on, started_by)
    values (v_project, 'Sprint ' || (v_count + 1), 'planned', public.user_today(), auth.uid())
    returning id into v_next;
  end if;

  update public.sprints set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = p_sprint;
  update public.tasks set sprint_id = v_next where sprint_id = p_sprint and status <> 'done';
  update public.tasks set sprint_id = p_sprint where project_id = v_project and sprint_id is null and status = 'done';
end $$;
