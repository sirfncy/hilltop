-- =====================================================================
-- Claude uppskattar ärenden
--
-- När ett ärende skapas utan estimat föreslår Claude ett utifrån liknande
-- klara ärenden och hur lång tid de faktiskt tog. estimate_by_ai visar att
-- värdet kom från Claude (en liten ikon bredvid estimatet) tills en
-- människa ändrar det – då sätter appen tillbaka den till false.
--
-- RLS: ingen ny policy behövs. Kolumnen ligger på tasks och skyddas av
-- befintliga tasks_read / tasks_update, samma som estimate_hours.
-- Uppskattningen görs med den inloggades egen session, så Claude ser bara
-- ärenden och tidssummor som personen själv får se.
-- =====================================================================

alter table public.tasks add column if not exists estimate_by_ai boolean not null default false;

-- Ett estimat som ändras utan att flaggan skickas med (t.ex. via MCP eller
-- direkt i databasen) räknas som mänskligt.
create or replace function public.tasks_estimate_by_ai_reset()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.estimate_hours is distinct from old.estimate_hours
     and new.estimate_by_ai is not distinct from old.estimate_by_ai then
    new.estimate_by_ai := false;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_estimate_by_ai_reset on public.tasks;
create trigger tasks_estimate_by_ai_reset before update of estimate_hours on public.tasks
  for each row execute function public.tasks_estimate_by_ai_reset();
