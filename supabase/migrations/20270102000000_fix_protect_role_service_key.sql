-- Rättning: protect_role beräknade caller_is_admin (via has_role) direkt i DECLARE,
-- alltså även för ändringar utan inloggad användare (servernyckeln). has_role() har
-- bara körrättighet för "authenticated" (se 20261202170000_harden_functions.sql), så
-- varje profiluppdatering via servernyckeln (t.ex. admin: tar bort/anonymiserar en
-- användare) gav "permission denied for function has_role". Flyttar beräkningen in i
-- if auth.uid() is not null-blocket, som migreringens egen kommentar redan sa skulle gälla.

create or replace function public.protect_role()
returns trigger language plpgsql set search_path = public as $$
declare
  caller_is_admin boolean;
begin
  if auth.uid() is not null then
    caller_is_admin := public.has_role(array['admin']::app_role[]);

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
