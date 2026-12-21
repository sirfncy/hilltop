-- Timpris och budget visas bara för admin och projektledare.
-- Förut fick alla i personalen som var med hos en kund läsa kundens timpris och budget via
-- project_money()/subproject_money(). Nu lämnas siffrorna bara ut till:
--   * admin
--   * kundens egen projektledare (projects.project_manager_id)
--   * den som har rollen projektledare och är med hos kunden
-- Övrig personal får fortfarande en rad per kund/projekt de ser, men utan belopp. Det enda som följer med är
-- timpriset 0 när det är exakt 0 kr – det behövs för att visa "Ej deb." i tidrapporteringen och säger inget om priset.
-- Kunder får som förut inga rader alls.

create or replace function public.can_see_project_money(p_project uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select not public.is_customer()
    and (
      public.has_role('{admin}')
      or exists (select 1 from public.projects p where p.id = p_project and p.project_manager_id = (select auth.uid()))
      or (public.has_role('{projektledare}') and public.is_project_member(p_project))
    )
$$;

create or replace function public.project_money(p_ids uuid[] default null)
returns table(id uuid, hourly_rate numeric, budget numeric, budget_amount numeric, budget_hours numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
    case when m.allowed then p.hourly_rate when p.hourly_rate = 0 then 0 end,
    case when m.allowed then p.budget end,
    case when m.allowed then p.budget_amount end,
    case when m.allowed then p.budget_hours end
  from public.projects p
  cross join lateral (select public.can_see_project_money(p.id) as allowed) m
  where not public.is_customer()
    and (p_ids is null or p.id = any (p_ids))
    and (public.has_role('{admin}') or public.is_project_member(p.id))
$$;

create or replace function public.subproject_money(p_ids uuid[] default null)
returns table(id uuid, hourly_rate numeric, budget numeric)
language sql stable security definer set search_path = public as $$
  select s.id,
    case when m.allowed then s.hourly_rate when s.hourly_rate = 0 then 0 end,
    case when m.allowed then s.budget end
  from public.subprojects s
  cross join lateral (select public.can_see_project_money(s.project_id) as allowed) m
  where not public.is_customer()
    and (p_ids is null or s.id = any (p_ids))
    and public.can_access_project(s.project_id)
$$;

revoke execute on function public.can_see_project_money(uuid) from public, anon;
grant execute on function public.can_see_project_money(uuid) to authenticated, service_role;
revoke execute on function public.project_money(uuid[]) from public, anon;
revoke execute on function public.subproject_money(uuid[]) from public, anon;
grant execute on function public.project_money(uuid[]) to authenticated;
grant execute on function public.subproject_money(uuid[]) to authenticated;
