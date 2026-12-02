-- =====================================================================
-- Rättning: rollskyddet stoppade även SQL Editor, så ingen kunde bli
-- den första adminen. Nu gäller skyddet bara inloggade appanvändare.
-- Ändringar direkt i databasen (SQL Editor, servernyckel) har inget
-- auth.uid() och släpps igenom – de har ändå full åtkomst.
-- RLS: oförändrat – profiles_update gäller som tidigare.
-- =====================================================================
create or replace function public.protect_role()
returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.has_role(array['admin']::app_role[]) then
    raise exception 'Endast admin kan ändra roller';
  end if;
  return new;
end $$;
