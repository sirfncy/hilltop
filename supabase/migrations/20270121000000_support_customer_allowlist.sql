-- Supportärenden: kunden får bara rätta rubrik, beskrivning och länk på sitt ärende.
-- Tidigare räknade spärren upp vad kunden INTE fick ändra, och några fält saknades
-- (t.ex. rapportör, ärendenummer, Figma-/Jira-länk). Nu är det tvärtom: allt annat
-- återställs, så även kolumner som läggs till senare skyddas automatiskt.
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
