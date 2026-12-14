-- =====================================================================
-- Fart: behörighetsregler, dubbla läsregler och saknade index
--
-- 1. I behörighetsreglerna (RLS) räknades "vem är inloggad" (auth.uid()) och
--    rollkollar (has_role, is_customer, is_admin) om för VARJE rad. Inslagna i
--    (select …) räknas de en gång per fråga i stället. Samma regler, bara snabbare.
-- 2. Tabeller med både en läsregel och en skrivregel "for all" kontrollerade två
--    regler vid varje läsning. Skrivregeln delas upp i insert/update/delete.
-- 3. Kopplingar mellan tabeller (främmande nycklar) utan index får ett index.
--
-- Skrivet generellt (loopar över databasens egna regler) så att det även fungerar
-- på en databas där reglerna skapats i en annan ordning.
-- =====================================================================

create or replace function pg_temp.fast_rls(expr text) returns text language plpgsql as $f$
declare t text := expr;
begin
  if t is null then return null; end if;
  -- Redan inslagna auth.uid() görs om till vanliga först, så att inget slås in två gånger
  t := regexp_replace(t, '\(\s*SELECT auth\.uid\(\) AS uid\)', 'auth.uid()', 'gi');
  t := regexp_replace(t, 'auth\.uid\(\)', '(select auth.uid())', 'g');
  t := regexp_replace(t, '\mhas_role\((''[^'']*''::app_role\[\])\)', '(select has_role(\1))', 'g');
  t := regexp_replace(t, '\mis_customer\(\)', '(select is_customer())', 'g');
  t := regexp_replace(t, '\mis_admin\(\)', '(select is_admin())', 'g');
  return t;
end $f$;

-- ---------- 1. Räkna "vem är inloggad" en gång per fråga ----------
do $$
declare
  r record;
  q text;
  c text;
  sql text;
begin
  for r in select * from pg_policies where schemaname = 'public' loop
    q := pg_temp.fast_rls(r.qual);
    c := pg_temp.fast_rls(r.with_check);
    if q is distinct from r.qual or c is distinct from r.with_check then
      sql := format('alter policy %I on public.%I', r.policyname, r.tablename);
      if q is not null then sql := sql || format(' using (%s)', q); end if;
      if c is not null then sql := sql || format(' with check (%s)', c); end if;
      execute sql;
    end if;
  end loop;
end $$;

-- ---------- 2. Dela upp skrivregler "for all" där det finns en egen läsregel ----------
do $$
declare
  r record;
  roles text;
  cmd text;
begin
  for r in
    select w.* from pg_policies w
     where w.schemaname = 'public' and w.cmd = 'ALL' and w.permissive = 'PERMISSIVE'
       and exists (select 1 from pg_policies s
                    where s.schemaname = 'public' and s.tablename = w.tablename
                      and s.cmd = 'SELECT' and s.permissive = 'PERMISSIVE' and s.roles && w.roles)
  loop
    select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ') into roles from unnest(r.roles) x;
    foreach cmd in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', r.policyname || '_' || cmd, r.tablename);
      execute format('create policy %I on public.%I for %s to %s', r.policyname || '_' || cmd, r.tablename, cmd, roles)
        || case when cmd <> 'insert' and r.qual is not null then format(' using (%s)', r.qual) else '' end
        || case when cmd <> 'delete' then format(' with check (%s)', coalesce(r.with_check, r.qual, 'true')) else '' end;
    end loop;
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ---------- 3. Index på kopplingar mellan tabeller ----------
do $$
declare r record;
begin
  for r in
    select cl.relname as tbl, a.attname as col
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.connamespace = 'public'::regnamespace and array_length(c.conkey, 1) = 1
       and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index if not exists %I on public.%I (%I)', left(r.tbl || '_' || r.col || '_idx', 63), r.tbl, r.col);
  end loop;
end $$;

-- ---------- Städning av två funktioner ----------
-- eve_hours behöver ingen nå utan att vara inloggad
revoke execute on function public.eve_hours(date) from public, anon;
grant execute on function public.eve_hours(date) to authenticated, service_role;
-- Fast sökväg, som alla andra funktioner
alter function public.is_holiday_eve(date) set search_path = public;
