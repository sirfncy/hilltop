-- Support: rättningar efter granskning
--
-- 1. Hela teamet hanterar support, men kundens namn och nyckel (WEB-12) och registrerad tid
--    syntes bara för den som var med i kundens projekt. Nu får alla anställda kundens
--    namn/nyckel för kunder som har supportärenden, och tiden på supportärenden.
-- 2. Nya supportärenden hamnar i projektets aktiva sprint, så de syns direkt på brädet
--    (tidigare hamnade de i backloggen i projekt som arbetar med sprintar).

-- ---------- 1a. Kundnamn och nyckel till supportlistan ----------
create or replace function public.support_project_labels()
returns table (id uuid, name text, code text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.code
    from public.projects p
   where not public.is_customer()
     and exists (select 1 from public.tasks t where t.project_id = p.id and t.is_support)
$$;
revoke execute on function public.support_project_labels() from public, anon;
grant execute on function public.support_project_labels() to authenticated;

-- ---------- 1b. Registrerad tid på supportärenden ----------
create or replace function public.task_time_totals(task_ids uuid[])
returns table (task_id uuid, hours numeric)
language sql stable security definer set search_path = public as $$
  select te.task_id, sum(te.hours)
  from public.time_entries te
  join public.tasks t on t.id = te.task_id
  where te.task_id = any(task_ids)
    and te.status = 'approved'
    and (
      t.assignee_id = (select auth.uid()) or t.created_by = (select auth.uid())
      or (t.project_id is not null and public.is_project_member(t.project_id))
      or (select public.has_role('{admin}'))
      or (t.is_support and not (select public.is_customer()))
    )
  group by te.task_id
$$;
revoke execute on function public.task_time_totals(uuid[]) from public, anon;
grant execute on function public.task_time_totals(uuid[]) to authenticated;

-- ---------- 2. Nya supportärenden i den aktiva sprinten ----------
create or replace function public.prepare_support_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  customer    boolean := public.is_customer();
  v_title     text;
  v_desc      text;
  v_url       text;
begin
  if tg_op = 'INSERT' then
    if not new.is_support then return new; end if;
    if not customer then
      raise exception 'Bara kunder kan skapa supportärenden' using errcode = 'P0001';
    end if;
    if new.project_id is null then
      raise exception 'Ett supportärende måste höra till en kund' using errcode = 'P0001';
    end if;
    new.support_type := coalesce(new.support_type, 'ovrigt');
    new.sla_due_at := now() + make_interval(hours => public.support_sla_hours(new.priority));
    new.first_response_at := null;
    new.started_at := null;
    new.resolved_at := null;
    -- Planering sköter teamet
    new.estimate_hours := null;
    new.epic_id := null;
    new.due_date := null;
    new.release_id := null;
    new.parent_id := null;
    -- Direkt på brädet: projektets aktiva sprint (finns ingen, t.ex. löpande arbete, blir det null)
    new.sprint_id := (select s.id from public.sprints s
                       where s.project_id = new.project_id and s.status = 'active'
                       order by s.started_at desc nulls last limit 1);
    -- Kunder väljer inte vem som tar ärendet; ingen ansvarig = den som har supporten
    if customer or new.assignee_id is null then
      new.assignee_id := public.support_responsible();
    end if;
    return new;
  end if;

  -- UPDATE: support eller inte bestäms när ärendet skapas
  new.is_support := old.is_support;
  if not new.is_support then return new; end if;

  if customer then
    -- Bara rubrik, beskrivning och länk följer med – allt annat blir som förut
    v_title := new.title;
    v_desc  := new.description;
    v_url   := new.support_url;
    new := old;
    new.title := v_title;
    new.description := v_desc;
    new.support_url := v_url;
    return new;
  end if;

  if new.priority is distinct from old.priority then
    -- Ny prioritet = ny måltid, räknat från när ärendet kom in (som i Jira)
    new.sla_due_at := new.created_at + make_interval(hours => public.support_sla_hours(new.priority));
  end if;

  -- Aldrig otilldelat
  if new.assignee_id is null then
    new.assignee_id := public.support_responsible();
  end if;

  if new.status is distinct from old.status then
    if new.status = 'in_progress' then
      new.started_at := coalesce(new.started_at, now());
      new.first_response_at := coalesce(new.first_response_at, now());
    elsif new.status = 'done' then
      new.started_at := coalesce(new.started_at, now());
      new.first_response_at := coalesce(new.first_response_at, now());
      new.resolved_at := now();
    elsif old.status = 'done' then
      -- Återöppnat
      new.resolved_at := null;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.prepare_support_task() from public, anon, authenticated;
