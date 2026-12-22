-- "Ej deb." ska stämma även för den som inte får se timpriser.
-- Ett delprojekt utan eget timpris ärver kundens. När beloppen döljs (20270226000000) gick det inte längre att
-- skilja "ärver kundens 0 kr" från "har ett eget timpris", så tid på ett delprojekt med eget pris hos en kund
-- med 0 kr räknades som ej debiterbar. Nu säger databasen det rakt ut i non_billable (gällande timpris = 0 kr),
-- utan att lämna ut något belopp. Svarstypen ändras, därför tas funktionen bort och skapas om.

drop function if exists public.subproject_money(uuid[]);

create function public.subproject_money(p_ids uuid[] default null)
returns table(id uuid, hourly_rate numeric, budget numeric, non_billable boolean)
language sql stable security definer set search_path = public as $$
  select s.id,
    case when m.allowed then s.hourly_rate when s.hourly_rate = 0 then 0 end,
    case when m.allowed then s.budget end,
    coalesce(s.hourly_rate, p.hourly_rate) = 0
  from public.subprojects s
  join public.projects p on p.id = s.project_id
  cross join lateral (select public.can_see_project_money(s.project_id) as allowed) m
  where not public.is_customer()
    and (p_ids is null or s.id = any (p_ids))
    and public.can_access_project(s.project_id)
$$;

revoke execute on function public.subproject_money(uuid[]) from public, anon;
grant execute on function public.subproject_money(uuid[]) to authenticated;
