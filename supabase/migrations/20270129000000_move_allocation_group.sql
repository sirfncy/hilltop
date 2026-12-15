-- Flytta ett allokeringsblock (alla veckor i gruppen) så att det börjar veckan p_from (måndag).
-- Timmarna per vecka följer med oförändrade. Ett block som redan har börjat (har en vecka som
-- passerat) går inte att flytta, och det kan inte flyttas till en vecka som redan varit.
-- RLS: funktionen körs som anroparen (security invoker), så policies från
-- 20261204000000_allocation_privacy.sql gäller (egen rad, admin alla).
create or replace function public.move_allocation_group(p_id uuid, p_from date)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_anchor public.allocations;
  v_gid uuid;
  v_monday date := public.user_today() - (extract(isodow from public.user_today())::int - 1);
  v_first date;
  v_last date;
  v_moved int;
begin
  select * into v_anchor from public.allocations where id = p_id and kind = 'block';
  if not found then
    raise exception 'Blocket finns inte längre. Ladda om sidan.' using errcode = 'P0002';
  end if;
  if p_from is null or extract(isodow from p_from) <> 1 then
    raise exception 'Ogiltiga veckor.' using errcode = '22023';
  end if;
  if p_from < v_monday then
    raise exception 'Blocket kan inte börja i en vecka som redan varit.' using errcode = '22023';
  end if;

  v_gid := coalesce(v_anchor.group_id, v_anchor.id);
  -- Lås gruppen så att två samtidiga dragningar inte krockar
  perform 1 from public.allocations where kind = 'block' and (id = v_anchor.id or group_id = v_gid) for update;

  select min(week_start), max(week_start) into v_first, v_last
  from public.allocations where kind = 'block' and (id = v_anchor.id or group_id = v_gid);
  if v_first < v_monday then
    raise exception 'Ett block som redan har börjat kan inte flyttas.' using errcode = '22023';
  end if;
  if p_from = v_first then
    return v_gid;
  end if;

  update public.allocations
  set week_start = week_start + (p_from - v_first)
  where kind = 'block' and (id = v_anchor.id or group_id = v_gid);
  get diagnostics v_moved = row_count;
  if v_moved = 0 then
    raise exception 'Blocket finns inte längre. Ladda om sidan.' using errcode = 'P0002';
  end if;

  return v_gid;
end $$;
revoke execute on function public.move_allocation_group(uuid, date) from public, anon;
grant execute on function public.move_allocation_group(uuid, date) to authenticated;
