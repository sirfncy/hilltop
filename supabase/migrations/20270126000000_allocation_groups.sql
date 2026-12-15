-- Allokeringsblock som sträcker sig över flera veckor.
-- Rader med samma group_id hör ihop: drar man ut blocket fördelas samma totala tid jämnt på de nya veckorna.
-- Ändrar man timmarna för en enskild vecka bryts kopplingen (group_id sätts till null), men timmarna står kvar.
-- RLS: policies från 20261204000000_allocation_privacy.sql (egen rad, admin alla) gäller även den nya kolumnen,
-- och funktionen nedan körs som anroparen (security invoker), så samma regler gäller där.
alter table public.allocations add column if not exists group_id uuid;
create index if not exists allocations_group_idx on public.allocations (group_id) where group_id is not null;

-- Befintliga block som lades in tillsammans (samma insert = samma created_at) i följd blir en grupp
with runs as (
  select user_id, project_id, created_at, note, hours, task_id,
         (array_agg(id order by week_start))[1] as gid,
         count(*) as n,
         (max(week_start) - min(week_start)) / 7 + 1 as span
  from public.allocations
  where kind = 'block' and group_id is null
  group by user_id, project_id, created_at, note, hours, task_id
  having count(*) > 1
)
update public.allocations a
set group_id = r.gid
from runs r
where r.n = r.span
  and a.kind = 'block' and a.group_id is null
  and a.user_id = r.user_id and a.project_id = r.project_id and a.created_at = r.created_at
  and a.note is not distinct from r.note and a.hours = r.hours and a.task_id is not distinct from r.task_id;

-- Drar ut (eller kortar) ett block till veckorna p_from–p_to (måndagar).
-- Blockets tid från och med den här veckan fördelas jämnt på de nya veckorna (i tiondels timmar);
-- veckor som redan passerat lämnas orörda.
create or replace function public.resize_allocation_group(p_id uuid, p_from date, p_to date)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_anchor public.allocations;
  v_gid uuid;
  v_monday date := public.user_today() - (extract(isodow from public.user_today())::int - 1);
  v_n int;
  v_tenths int;
  v_base int;
  v_extra int;
begin
  select * into v_anchor from public.allocations where id = p_id and kind = 'block';
  if not found then
    raise exception 'Blocket finns inte längre. Ladda om sidan.' using errcode = 'P0002';
  end if;
  if p_from is null or p_to is null or extract(isodow from p_from) <> 1 or extract(isodow from p_to) <> 1 or p_to < p_from then
    raise exception 'Ogiltiga veckor.' using errcode = '22023';
  end if;
  if p_from < v_monday then
    raise exception 'Blocket kan inte börja i en vecka som redan varit.' using errcode = '22023';
  end if;
  v_n := (p_to - p_from) / 7 + 1;
  if v_n > 52 then
    raise exception 'Ett block kan vara högst 52 veckor.' using errcode = '22023';
  end if;

  v_gid := coalesce(v_anchor.group_id, v_anchor.id);
  -- Lås gruppen så att två samtidiga dragningar inte krockar
  perform 1 from public.allocations where kind = 'block' and (id = v_anchor.id or group_id = v_gid) for update;

  select coalesce(round(sum(hours) * 10), 0)::int into v_tenths
  from public.allocations
  where kind = 'block' and (id = v_anchor.id or group_id = v_gid) and week_start >= v_monday;
  if v_tenths < v_n then
    raise exception 'För lite tid för att fördela på så många veckor.' using errcode = '22023';
  end if;
  v_base := v_tenths / v_n;
  v_extra := v_tenths % v_n;

  delete from public.allocations
  where kind = 'block' and (id = v_anchor.id or group_id = v_gid) and week_start >= v_monday;

  insert into public.allocations (user_id, project_id, week_start, hours, note, kind, task_id, group_id)
  select v_anchor.user_id, v_anchor.project_id, p_from + i * 7,
         (v_base + case when i < v_extra then 1 else 0 end) / 10.0,
         v_anchor.note, 'block', v_anchor.task_id, v_gid
  from generate_series(0, v_n - 1) as i;

  return v_gid;
end $$;
revoke execute on function public.resize_allocation_group(uuid, date, date) from public, anon;
grant execute on function public.resize_allocation_group(uuid, date, date) to authenticated;
