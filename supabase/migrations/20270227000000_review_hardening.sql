-- Rättningar efter kodgranskningen: strängare behörigheter för kunder och avstängda konton,
-- säkrare fakturor och klockor, och färre databasanrop när kort sorteras om.

-- ---------- Avstängda konton ----------
-- Ett avstängt konto kan ha en giltig inloggning kvar en stund. Det ska inte ge någon behörighet.
create or replace function public.has_role(roles app_role[])
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = any(roles) and active from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_project_member(p uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.project_members m join public.profiles pr on pr.id = m.user_id
     where m.project_id = p and m.user_id = auth.uid() and pr.active)
$$;

-- "Inte kund" används som "är personal" i många regler. Avstängda konton och konton utan profil räknas därför
-- inte som personal. Servern (utan inloggad användare) påverkas inte.
create or replace function public.is_customer()
returns boolean
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then false
    else coalesce((select user_type = 'kund' or not active from public.profiles where id = auth.uid()), true) end
$$;

-- ---------- Anteckningar: teamets anteckningar utan projekt är bara för personalen ----------
drop policy if exists notes_read on public.notes;
create policy notes_read on public.notes for select to authenticated using (
  author_id = (select auth.uid())
  or (select auth.uid()) = any (mentions)
  or (shared and ((project_id is null and not (select public.is_customer())) or public.can_access_project(project_id)))
);
drop policy if exists notes_insert on public.notes;
create policy notes_insert on public.notes for insert to authenticated with check (
  author_id = (select auth.uid())
  and ((project_id is null and (not shared or not (select public.is_customer()))) or public.can_access_project(project_id))
);
drop policy if exists notes_update on public.notes;
create policy notes_update on public.notes for update to authenticated
  using (author_id = (select auth.uid()))
  with check (
    author_id = (select auth.uid())
    and ((project_id is null and (not shared or not (select public.is_customer()))) or public.can_access_project(project_id))
  );

-- ---------- Ärenden: vad kunder får ändra ----------
-- Kunder tar inte bort supportärenden (historiken och svarstiderna ska finnas kvar)
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated using (
  (created_by = (select auth.uid()) and not (is_support and (select public.is_customer())))
  or (select public.has_role('{admin,projektledare}'))
);

create or replace function public.guard_customer_task()
returns trigger
language plpgsql security definer set search_path = public as $$
declare v_project uuid;
begin
  if auth.uid() is null or not public.is_customer() then
    return new;
  end if;
  if tg_op = 'UPDATE' and (
       new.project_id is distinct from old.project_id
    or new.sprint_id is distinct from old.sprint_id
    or new.in_backlog is distinct from old.in_backlog
    or new.release_id is distinct from old.release_id
    or new.parent_id is distinct from old.parent_id
    or new.created_by is distinct from old.created_by
    or new.is_event is distinct from old.is_event) then
    raise exception 'Kunder kan inte ändra ärendets planering' using errcode = 'P0001';
  end if;
  -- Kunder kan bara tilldela personer som är med i projektet
  if new.assignee_id is not null and not coalesce(new.is_support, false)
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    v_project := coalesce((select project_id from public.tasks where id = new.parent_id), new.project_id);
    if not exists (select 1 from public.project_members where project_id = v_project and user_id = new.assignee_id) then
      raise exception 'Personen är inte med i projektet' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_customer_task() from public, anon, authenticated;
-- Namnet sorteras före de andra triggrarna, så att det är användarens egen ändring som kontrolleras
drop trigger if exists tasks_customer_guard on public.tasks;
create trigger tasks_customer_guard before insert or update on public.tasks
  for each row execute function public.guard_customer_task();

-- ---------- Kundens inställningar: även budget, nyckel, support och kundkoppling är bara för admin ----------
create or replace function public.protect_project_settings()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.billable is distinct from old.billable
     or new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.project_manager_id is distinct from old.project_manager_id
     or new.work_mode is distinct from old.work_mode
     or new.drive_folder_id is distinct from old.drive_folder_id
     or new.hourly_rate is distinct from old.hourly_rate
     or new.budget is distinct from old.budget
     or new.budget_amount is distinct from old.budget_amount
     or new.budget_hours is distinct from old.budget_hours
     or new.code is distinct from old.code
     or new.support_enabled is distinct from old.support_enabled
     or new.client_id is distinct from old.client_id then
    raise exception 'Bara admin kan ändra projektets inställningar';
  end if;
  return new;
end $$;

-- ---------- Personalens funktioner är inte för kunder ----------
drop policy if exists absence_insert on public.absence_requests;
create policy absence_insert on public.absence_requests for insert to authenticated with check (
  not (select public.is_customer())
  and user_id = (select auth.uid()) and decided_by is null
  and (status = 'pending' or (kind = any (array['sjuk', 'vab']) and status = 'approved'))
);
drop policy if exists allocations_write_insert on public.allocations;
create policy allocations_write_insert on public.allocations for insert to authenticated with check (
  not (select public.is_customer())
  and (user_id = (select auth.uid()) or (select public.has_role('{admin}')))
);
drop policy if exists task_timers_insert on public.task_timers;
create policy task_timers_insert on public.task_timers for insert to authenticated with check (
  not (select public.is_customer()) and user_id = (select auth.uid())
);
drop policy if exists google_own_insert on public.google_connections;
create policy google_own_insert on public.google_connections for insert to authenticated with check (
  not (select public.is_customer()) and user_id = (select auth.uid())
);

-- Projektets dokument: alla i projektet läser, personalen lägger till och tar bort
drop policy if exists documents_all on public.project_documents;
create policy documents_read on public.project_documents for select to authenticated using (public.can_access_project(project_id));
create policy documents_insert on public.project_documents for insert to authenticated
  with check (not (select public.is_customer()) and public.can_access_project(project_id));
create policy documents_update on public.project_documents for update to authenticated
  using (not (select public.is_customer()) and public.can_access_project(project_id))
  with check (not (select public.is_customer()) and public.can_access_project(project_id));
create policy documents_delete on public.project_documents for delete to authenticated
  using (not (select public.is_customer()) and public.can_access_project(project_id));

-- ---------- Födelsedag, semesterdagar och arbetstid läses inte direkt ur profilerna ----------
-- (Själva spärren ligger i nästa migration, som körs när koden som använder funktionerna är publicerad.)
create or replace function public.my_birthday()
returns date
language sql stable security definer set search_path = public as $$
  select birthday from public.profiles where id = auth.uid()
$$;
create or replace function public.team_birthdays()
returns table(id uuid, full_name text, email text, avatar_url text, birthday date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.avatar_url, p.birthday from public.profiles p
   where auth.uid() is not null and not public.is_customer() and p.active and p.birthday is not null
$$;
revoke execute on function public.my_birthday() from public, anon;
revoke execute on function public.team_birthdays() from public, anon;
grant execute on function public.my_birthday() to authenticated;
grant execute on function public.team_birthdays() to authenticated;

-- ---------- Fakturor: låses medan de ändras, så att två samtidiga ändringar inte krockar ----------
create or replace function public.invoice_delete(p_invoice uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Bara utkast kan tas bort' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_id = null, invoice_hours = null where invoice_id = p_invoice;
  perform set_config('hilltop.billing', 'off', true);
  delete from public.invoices where id = p_invoice;
end $$;

create or replace function public.invoice_entries_action(p_invoice uuid, p_entries uuid[], p_action text)
returns void
language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Fakturan är godkänd – öppna den igen för att ändra' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  if p_action = 'hold' then
    update public.time_entries set invoice_id = null, invoice_hours = null, billing_hold = true
     where id = any (p_entries) and invoice_id = p_invoice;
  elsif p_action = 'nonbillable' then
    update public.time_entries set invoice_id = null, invoice_hours = null, billable = false
     where id = any (p_entries) and invoice_id = p_invoice;
  elsif p_action = 'include' then
    update public.time_entries e set invoice_id = p_invoice, billing_hold = false
     where e.id = any (p_entries) and e.project_id = inv.project_id and e.invoice_id is null and not e.locked
       and e.status = 'approved' and e.date <= inv.period_end;
  else
    raise exception 'Okänd åtgärd' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(p_invoice);
end $$;

create or replace function public.invoice_refresh(p_invoice uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found or not public.billing_can(inv.project_id) then
    raise exception 'Fakturan finns inte' using errcode = 'P0001';
  end if;
  if inv.status <> 'utkast' then
    raise exception 'Bara utkast kan uppdateras' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_id = p_invoice where id in (select public.billing_ready_entries(inv.project_id, inv.period_end));
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(p_invoice);
end $$;

create or replace function public.invoice_set_hours(p_entry uuid, p_hours numeric)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_invoice uuid;
  v_hours numeric;
begin
  -- Fakturan låses först (samma ordning som i de andra funktionerna), sedan läses tiden
  select i.id into v_invoice
    from public.invoices i
   where i.id = (select invoice_id from public.time_entries where id = p_entry)
     and i.status = 'utkast' and public.billing_can(i.project_id)
     for update;
  if v_invoice is not null then
    select hours into v_hours from public.time_entries where id = p_entry and invoice_id = v_invoice;
  end if;
  if v_hours is null then
    raise exception 'Tiden ligger inte på ett utkast du kan ändra' using errcode = 'P0001';
  end if;
  if p_hours is not null and (p_hours < 0 or p_hours > 24 or p_hours * 4 <> round(p_hours * 4)) then
    raise exception 'Ange timmar i kvartar mellan 0 och 24' using errcode = 'P0001';
  end if;
  perform set_config('hilltop.billing', 'on', true);
  update public.time_entries set invoice_hours = case when p_hours = v_hours then null else p_hours end where id = p_entry;
  perform set_config('hilltop.billing', 'off', true);
  perform public.invoice_rebuild(v_invoice);
end $$;

-- ---------- Klockan: stoppas och loggas i ett steg, så att samma tid aldrig sparas två gånger ----------
create or replace function public.log_task_timer(p_task uuid, p_date date, p_hours numeric, p_subproject uuid, p_work_type uuid, p_billable boolean)
returns boolean
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.task_timers where user_id = auth.uid() and task_id = p_task;
  if not found then return false; end if;
  insert into public.time_entries (user_id, date, project_id, subproject_id, task_id, work_type_id, hours, billable)
  select auth.uid(), p_date, t.project_id, p_subproject, t.id, p_work_type, p_hours, p_billable from public.tasks t where t.id = p_task;
  if not found then raise exception 'Ärendet finns inte' using errcode = 'P0001'; end if;
  return true;
end $$;
revoke execute on function public.log_task_timer(uuid, date, numeric, uuid, uuid, boolean) from public, anon;
grant execute on function public.log_task_timer(uuid, date, numeric, uuid, uuid, boolean) to authenticated;

-- ---------- Ordningen på kort sparas i ett anrop i stället för ett per kort (reglerna i tasks_update gäller) ----------
create or replace function public.save_card_order(p_column uuid, p_ids uuid[])
returns void
language sql security invoker set search_path = public as $$
  update public.tasks t set sort_order = (o.n - 1)::int
    from unnest(p_ids) with ordinality as o(id, n)
   where t.id = o.id and t.board_column_id = p_column and t.sort_order is distinct from (o.n - 1)::int
$$;
create or replace function public.save_list_order(p_project uuid, p_ids uuid[], p_orders int[])
returns void
language sql security invoker set search_path = public as $$
  update public.tasks t set list_order = o.pos
    from unnest(p_ids, p_orders) as o(id, pos)
   where t.id = o.id and t.project_id = p_project and t.list_order is distinct from o.pos
$$;
revoke execute on function public.save_card_order(uuid, uuid[]) from public, anon;
revoke execute on function public.save_list_order(uuid, uuid[], int[]) from public, anon;
grant execute on function public.save_card_order(uuid, uuid[]) to authenticated;
grant execute on function public.save_list_order(uuid, uuid[], int[]) to authenticated;

-- ---------- Inloggning i skrivbordsappen: ett bevis som bara den som godkände får tillbaka ----------
alter table public.desktop_logins add column if not exists proof_hash text;

-- ---------- Notismejl: ge upp efter några misslyckade försök i stället för att blockera kön ----------
alter table public.notifications add column if not exists email_attempts int not null default 0;

-- ---------- Snabbhet ----------
create index if not exists support_triage_assignee_before_idx on public.support_triage (assignee_before);
drop policy if exists time_read_billing on public.time_entries;
drop policy if exists time_read on public.time_entries;
create policy time_read on public.time_entries for select to authenticated using (
  user_id = (select auth.uid())
  or (select public.has_role('{admin,projektledare,ekonomi}'))
  or project_id = any ((select public.billing_project_ids())::uuid[])
);
