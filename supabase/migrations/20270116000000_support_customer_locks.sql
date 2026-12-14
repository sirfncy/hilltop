-- Supportärenden: kunden får bara rätta rubrik, text och länk på sitt ärende.
-- Status, ansvarig, sprint, estimat, epic, deadline m.m. sköter teamet (kunden kunde tidigare ändra dem).
create or replace function public.prepare_support_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  customer boolean := public.is_customer();
  rating   boolean := coalesce(current_setting('hilltop.support_rating', true), '') = '1';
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
    new.csat := null;
    new.csat_comment := null;
    -- Planering sköter teamet
    new.estimate_hours := null;
    new.epic_id := null;
    new.due_date := null;
    new.release_id := null;
    new.parent_id := null;
    -- Kunder väljer inte vem som tar ärendet; ingen ansvarig = den som har supporten
    if customer or new.assignee_id is null then
      new.assignee_id := public.support_responsible();
    end if;
    return new;
  end if;

  -- UPDATE: support eller inte bestäms när ärendet skapas
  new.is_support := old.is_support;
  if not new.is_support then return new; end if;

  if customer and not rating then
    -- Kunden kan kommentera och följa ärendet, men inte ändra supportfälten
    new.support_type := old.support_type;
    new.priority := old.priority;
    new.sla_due_at := old.sla_due_at;
    new.first_response_at := old.first_response_at;
    new.started_at := old.started_at;
    new.resolved_at := old.resolved_at;
    new.csat := old.csat;
    new.csat_comment := old.csat_comment;
    -- …och inte status, vem som har ärendet eller planeringen. Rubrik, text och länk får kunden rätta.
    new.status := old.status;
    new.board_column_id := old.board_column_id;
    new.completed_at := old.completed_at;
    new.assignee_id := old.assignee_id;
    new.assigned_by := old.assigned_by;
    new.assigned_at := old.assigned_at;
    new.sprint_id := old.sprint_id;
    new.estimate_hours := old.estimate_hours;
    new.epic_id := old.epic_id;
    new.due_date := old.due_date;
    new.scheduled_date := old.scheduled_date;
    new.start_at := old.start_at;
    new.end_at := old.end_at;
    new.release_id := old.release_id;
    new.parent_id := old.parent_id;
    new.project_id := old.project_id;
    new.sort_order := old.sort_order;
    new.list_order := old.list_order;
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
      new.csat := null;
      new.csat_comment := null;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.prepare_support_task() from public, anon, authenticated;
