-- Kund eller anställd följer med i inloggningen (app_metadata.user_type i JWT:n), så att
-- proxy.ts kan skicka kunder rätt utan att fråga databasen vid varje sidbyte.
-- app_metadata kan bara ändras på servern, aldrig av användaren själv.
-- Ingen ny tabell, så inga nya RLS-policies behövs. Token uppdateras vid nästa förnyelse (högst en timme);
-- proxy.ts faller tillbaka på profiles-tabellen så länge claimen saknas.

create or replace function public.sync_user_type_claim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('user_type', new.user_type)
   where id = new.id
     and (raw_app_meta_data ->> 'user_type') is distinct from new.user_type;
  return new;
end $$;

revoke execute on function public.sync_user_type_claim() from public, anon, authenticated;

drop trigger if exists profiles_user_type_claim on public.profiles;
create trigger profiles_user_type_claim
  after insert or update of user_type on public.profiles
  for each row execute function public.sync_user_type_claim();

-- Befintliga användare
update auth.users u
   set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('user_type', p.user_type)
  from public.profiles p
 where p.id = u.id
   and (u.raw_app_meta_data ->> 'user_type') is distinct from p.user_type;
