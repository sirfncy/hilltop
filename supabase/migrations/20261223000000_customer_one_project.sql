-- En kund tillhör exakt ett projekt och kan inte flyttas till ett annat.
-- (Första kopplingen sätts när kunden bjuds in; därefter går det inte att lägga till fler.)
create or replace function public.customer_one_project()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.profiles where id = new.user_id and user_type = 'kund')
     and exists (select 1 from public.project_members where user_id = new.user_id and project_id <> new.project_id) then
    raise exception 'En kund kan bara tillhöra ett projekt.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists project_members_customer_one_project on public.project_members;
create trigger project_members_customer_one_project
  before insert or update on public.project_members
  for each row execute function public.customer_one_project();
