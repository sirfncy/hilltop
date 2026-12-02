-- =====================================================================
-- Färg på epics
--  · Varje epic har en färg ur en fast lista med förval.
--  · Befintliga epics blir gula (som de alltid sett ut).
--  · Vem som får ändra styrs av befintliga policies på epics:
--    alla inloggade skapar, admin/projektledare ändrar och tar bort.
-- =====================================================================

alter table public.epics
  add column if not exists color text not null default 'yellow';

do $$ begin
  alter table public.epics add constraint epics_color_check
    check (color in ('gray', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'));
exception when duplicate_object then null;
end $$;

-- RLS är redan på för epics (se 20261202180000_epics_assigned_by.sql);
-- policies gäller hela raden, så även den nya kolumnen.
alter table public.epics enable row level security;
