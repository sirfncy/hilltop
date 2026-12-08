-- =====================================================================
-- Säkerhetsgenomgång:
--  1. Profiler: bara admin ändrar roll; en kund kan aldrig bli något annat; det
--     finns alltid minst en aktiv admin. Egna känsliga fält (typ, aktiv, e-post,
--     Jira/Severa-id) går inte att ändra själv via API:t.
--  2. Triggerfunktionen customer_one_project ska inte gå att anropa via API:t.
--  3. Fast search_path på funktioner som saknade det.
--  4. Slack-kopplingen är borttagen helt.
-- Ändringar utan inloggad användare (servernyckeln, SQL Editor) har inget
-- auth.uid() och får göra det som appen själv behöver, t.ex. bjuda in en kund.
-- =====================================================================

-- ---------- 1. Skydd av profiler ----------
create or replace function public.protect_role()
returns trigger language plpgsql set search_path = public as $$
declare
  caller_is_admin boolean := public.has_role(array['admin']::app_role[]);
begin
  if auth.uid() is not null then
    -- En kund är alltid en kund (gäller även admin)
    if new.user_type is distinct from old.user_type then
      raise exception 'Typen på ett konto (anställd/kund) kan inte ändras.';
    end if;

    if not caller_is_admin then
      if new.role is distinct from old.role then
        raise exception 'Endast admin kan ändra roller';
      end if;
      if new.vacation_days is distinct from old.vacation_days then
        raise exception 'Endast admin kan ändra semesterdagar';
      end if;
      if new.active is distinct from old.active
         or new.email is distinct from old.email
         or new.jira_account_id is distinct from old.jira_account_id
         or new.severa_user_guid is distinct from old.severa_user_guid
         or new.anonymized_at is distinct from old.anonymized_at then
        raise exception 'Endast admin kan ändra det här fältet';
      end if;
    end if;
  end if;

  -- En kund kan inte vara admin
  if new.user_type = 'kund' and new.role is distinct from 'medarbetare' then
    raise exception 'En kund kan inte ha någon annan roll än användare.';
  end if;

  -- Det måste alltid finnas minst en aktiv admin
  if old.role = 'admin' and old.active
     and (new.role is distinct from 'admin' or not new.active)
     and not exists (select 1 from public.profiles p where p.role = 'admin' and p.active and p.id <> old.id) then
    raise exception 'Det måste finnas minst en admin.';
  end if;

  return new;
end $$;

-- Samma skydd när en profil tas bort (t.ex. när inloggningen raderas)
create or replace function public.protect_last_admin_delete()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.role = 'admin' and old.active
     and not exists (select 1 from public.profiles p where p.role = 'admin' and p.active and p.id <> old.id) then
    raise exception 'Det måste finnas minst en admin.';
  end if;
  return old;
end $$;

drop trigger if exists profiles_protect_last_admin_delete on public.profiles;
create trigger profiles_protect_last_admin_delete before delete on public.profiles
  for each row execute function public.protect_last_admin_delete();

revoke execute on function public.protect_last_admin_delete() from public, anon, authenticated;

-- ---------- 2. Triggerfunktion ska inte kunna anropas via API:t ----------
revoke execute on function public.customer_one_project() from public, anon, authenticated;

-- ---------- 3. Fast search_path ----------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('sync_daily_hours', 'easter_sunday', 'holiday_name', 'is_workday', 'absence_label', 'absence_dates', 'notes_touch')
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;
end $$;

-- ---------- 4. Slack borttaget ----------
drop table if exists public.slack_connections;
alter table public.user_settings drop column if exists ai_slack;
