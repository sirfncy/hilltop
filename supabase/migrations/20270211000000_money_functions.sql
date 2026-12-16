-- Timpris och budget hämtas via funktioner som aldrig svarar kunder.
-- Steg 1 av 2: funktionerna. Steg 2 (20270211000001_hide_money_from_customers.sql) stänger kolumnerna.

create or replace function public.project_money(p_ids uuid[] default null)
returns table(id uuid, hourly_rate numeric, budget numeric, budget_amount numeric, budget_hours numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.hourly_rate, p.budget, p.budget_amount, p.budget_hours
  from public.projects p
  where not public.is_customer()
    and (p_ids is null or p.id = any (p_ids))
    and (public.has_role('{admin}') or public.is_project_member(p.id))
$$;

create or replace function public.subproject_money(p_ids uuid[] default null)
returns table(id uuid, hourly_rate numeric, budget numeric)
language sql stable security definer set search_path = public as $$
  select s.id, s.hourly_rate, s.budget
  from public.subprojects s
  where not public.is_customer()
    and (p_ids is null or s.id = any (p_ids))
    and public.can_access_project(s.project_id)
$$;

revoke execute on function public.project_money(uuid[]) from public, anon;
revoke execute on function public.subproject_money(uuid[]) from public, anon;
grant execute on function public.project_money(uuid[]) to authenticated;
grant execute on function public.subproject_money(uuid[]) to authenticated;
