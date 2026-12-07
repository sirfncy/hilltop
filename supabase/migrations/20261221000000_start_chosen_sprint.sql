-- =====================================================================
-- Starta en vald förberedd sprint
--
-- Tidigare startades alltid den äldsta planerade sprinten. Nu kan man
-- skicka med vilken sprint som ska startas (p_sprint). Utan p_sprint
-- fungerar det som förut.
-- =====================================================================

drop function if exists public.start_sprint(uuid, text, date);

create or replace function public.start_sprint(p_project uuid, p_name text, p_ends_on date, p_sprint uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.can_manage_project(p_project) then
    raise exception 'Bara projektets medlemmar kan starta en sprint';
  end if;
  if exists (select 1 from public.sprints where project_id = p_project and status = 'active') then
    raise exception 'Projektet har redan en aktiv sprint';
  end if;

  if p_sprint is not null then
    select id into v_id from public.sprints
    where id = p_sprint and project_id = p_project and status = 'planned';
    if v_id is null then
      raise exception 'Sprinten finns inte eller är redan startad';
    end if;
  else
    select id into v_id from public.sprints
    where project_id = p_project and status = 'planned'
    order by starts_on, started_at
    limit 1;
  end if;

  if v_id is not null then
    update public.sprints
    set status = 'active', name = coalesce(nullif(trim(p_name), ''), name), ends_on = p_ends_on,
        starts_on = public.user_today(), started_at = now(), started_by = auth.uid()
    where id = v_id;
  else
    insert into public.sprints (project_id, name, ends_on, started_by, starts_on)
    values (p_project, trim(p_name), p_ends_on, auth.uid(), public.user_today())
    returning id into v_id;
    -- Ingen planering gjord: alla oavslutade ärenden i backlog följer med
    update public.tasks set sprint_id = v_id
    where project_id = p_project and sprint_id is null and status <> 'done';
  end if;
  return v_id;
end $$;

revoke execute on function public.start_sprint(uuid, text, date, uuid) from public, anon;
grant execute on function public.start_sprint(uuid, text, date, uuid) to authenticated;
