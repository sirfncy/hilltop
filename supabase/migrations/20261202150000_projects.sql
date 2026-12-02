-- =====================================================================
-- Projekt à la Jira: nyckel (t.ex. "HIL") + numrerade tasks (HIL-1, HIL-2…)
-- Varje nytt projekt får automatiskt ett bräde med standardkolumner.
-- RLS: oförändrat – projects_write (admin/projektledare) och tasks_*
-- gäller som tidigare. Triggerfunktionerna nedan körs med utökad
-- behörighet (security definer) men gör bara det som beskrivs här.
-- =====================================================================

-- ---------- Tasknummer per projekt ----------
alter table public.tasks add column if not exists number int;
create unique index if not exists tasks_project_number_idx
  on public.tasks (project_id, number) where project_id is not null;

-- Nyckeln: 2–10 versaler/siffror, börjar med bokstav
alter table public.projects drop constraint if exists projects_code_format;
alter table public.projects add constraint projects_code_format
  check (code is null or code ~ '^[A-Z][A-Z0-9]{1,9}$');

-- Vid ny task i ett projekt: ge nästa nummer och lägg den i första kolumnen
create or replace function public.prepare_project_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare col record;
begin
  if new.project_id is null then
    return new;
  end if;

  if new.number is null or (tg_op = 'UPDATE' and new.project_id is distinct from old.project_id) then
    perform pg_advisory_xact_lock(hashtext(new.project_id::text));
    select coalesce(max(number), 0) + 1 into new.number from public.tasks where project_id = new.project_id;
  end if;

  if new.board_column_id is null or (tg_op = 'UPDATE' and new.project_id is distinct from old.project_id) then
    select c.id, c.task_status into col
    from public.board_columns c join public.boards b on b.id = c.board_id
    where b.project_id = new.project_id
    order by b.created_at, c.position
    limit 1;
    if found then
      new.board_column_id := col.id;
      if new.status = 'inbox' and col.task_status is not null then
        new.status := col.task_status;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists tasks_prepare_project_task on public.tasks;
create trigger tasks_prepare_project_task
  before insert or update of project_id on public.tasks
  for each row execute function public.prepare_project_task();

-- ---------- Bräde skapas automatiskt för nya projekt ----------
create or replace function public.create_project_board()
returns trigger language plpgsql security definer set search_path = public as $$
declare b_id uuid;
begin
  insert into public.boards (project_id, name) values (new.id, new.name) returning id into b_id;
  insert into public.board_columns (board_id, name, position, task_status) values
    (b_id, 'Att göra',   0, 'todo'),
    (b_id, 'Pågår',      1, 'in_progress'),
    (b_id, 'Granskning', 2, 'in_progress'),
    (b_id, 'Klart',      3, 'done');
  return new;
end $$;

drop trigger if exists projects_create_board on public.projects;
create trigger projects_create_board
  after insert on public.projects
  for each row execute function public.create_project_board();

-- Brädet byter namn när projektet gör det
create or replace function public.rename_project_board()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.boards set name = new.name where project_id = new.id and name = old.name;
  return new;
end $$;

drop trigger if exists projects_rename_board on public.projects;
create trigger projects_rename_board
  after update of name on public.projects
  for each row execute function public.rename_project_board();

-- ---------- Befintliga tasks får nummer ----------
with numbered as (
  select id, row_number() over (partition by project_id order by created_at) as n
  from public.tasks where project_id is not null and number is null
)
update public.tasks t set number = numbered.n from numbered where t.id = numbered.id;
