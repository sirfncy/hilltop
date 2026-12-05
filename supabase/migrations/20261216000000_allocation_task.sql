-- Blockerad tid kan valfritt kopplas till ett ärende i projektet.
alter table public.allocations
  add column if not exists task_id uuid references public.tasks(id) on delete set null;
