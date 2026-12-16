-- Prospekt (enkel säljpipeline) och vilka menyval en anställd ser. Allt går att köra flera gånger.
--
-- Prospekt: ett företag man vill göra till kund. Har status (kolumn på tavlan), kontaktpersoner och en
-- aktivitetslogg ("Skickat offert på ny webb"). Statusbyten och "blev kund" loggas automatiskt.
-- Alla anställda ser och arbetar med alla prospekt; kunder ser inget.
--
-- Menyval: profiles.hidden_nav = adresser (t.ex. '/prospekt') som är dolda i personens sidomeny.
-- Bara admin kan ändra dem (protect_role).

-- ---------- Prospekt ----------
create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  status text not null default 'ny'
    check (status in ('ny', 'kontaktad', 'mote', 'offert', 'vunnen', 'forlorad')),
  -- Ordning i kolumnen på tavlan
  sort_order integer not null default 0,
  owner_id uuid references public.profiles (id) on delete set null,
  -- Uppskattat värde i kr
  value numeric(12, 2) check (value is null or value >= 0),
  website text check (website is null or char_length(website) <= 500),
  description text check (description is null or char_length(description) <= 20000),
  next_step text check (next_step is null or char_length(next_step) <= 500),
  -- Ren kalenderdag i användarens lokala datum
  follow_up_on date,
  -- Kunden (projektet) prospektet blev
  project_id uuid references public.projects (id) on delete set null,
  converted_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists prospects_status_idx on public.prospects (status, sort_order);
create index if not exists prospects_owner_idx on public.prospects (owner_id);
create index if not exists prospects_project_idx on public.prospects (project_id);
create index if not exists prospects_created_by_idx on public.prospects (created_by);

drop trigger if exists prospects_updated_at on public.prospects;
create trigger prospects_updated_at before update on public.prospects
  for each row execute function public.set_updated_at();

create table if not exists public.prospect_contacts (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.prospects (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  title text check (title is null or char_length(title) <= 200),
  email text check (email is null or char_length(email) <= 320),
  phone text check (phone is null or char_length(phone) <= 50),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists prospect_contacts_prospect_idx on public.prospect_contacts (prospect_id, position);

create table if not exists public.prospect_activities (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.prospects (id) on delete cascade,
  -- anteckning/samtal/mejl/mote/offert skrivs av användare; status och kund loggas automatiskt
  kind text not null default 'anteckning'
    check (kind in ('anteckning', 'samtal', 'mejl', 'mote', 'offert', 'status', 'kund')),
  body text not null default '' check (char_length(body) <= 20000),
  old_value text,
  new_value text,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists prospect_activities_prospect_idx on public.prospect_activities (prospect_id, created_at desc);
create index if not exists prospect_activities_author_idx on public.prospect_activities (author_id);

-- ---------- Automatisk logg: statusbyte och "blev kund" ----------
create or replace function public.prospect_track_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.project_id is distinct from old.project_id and new.project_id is not null then
    -- Bara den som kan se kunden får koppla prospektet till den
    if auth.uid() is not null and not public.can_manage_project(new.project_id) then
      raise exception 'Du har inte tillgång till den kunden.';
    end if;
    new.converted_at := coalesce(new.converted_at, now());
    insert into public.prospect_activities (prospect_id, kind, new_value, author_id)
    values (new.id, 'kund', (select name from public.projects where id = new.project_id), auth.uid());
  end if;
  if new.status is distinct from old.status then
    insert into public.prospect_activities (prospect_id, kind, old_value, new_value, author_id)
    values (new.id, 'status', old.status, new.status, auth.uid());
  end if;
  return new;
end $$;

revoke execute on function public.prospect_track_changes() from public, anon, authenticated;

drop trigger if exists prospects_track_changes on public.prospects;
create trigger prospects_track_changes before update on public.prospects
  for each row execute function public.prospect_track_changes();

-- ---------- RLS ----------
alter table public.prospects enable row level security;
alter table public.prospect_contacts enable row level security;
alter table public.prospect_activities enable row level security;

drop policy if exists "prospects_select" on public.prospects;
create policy "prospects_select" on public.prospects for select to authenticated
  using (not (select public.is_customer()));
drop policy if exists "prospects_insert" on public.prospects;
create policy "prospects_insert" on public.prospects for insert to authenticated
  with check (not (select public.is_customer()) and created_by = (select auth.uid()));
drop policy if exists "prospects_update" on public.prospects;
create policy "prospects_update" on public.prospects for update to authenticated
  using (not (select public.is_customer())) with check (not (select public.is_customer()));
-- Ta bort: den som skapade prospektet, eller admin
drop policy if exists "prospects_delete" on public.prospects;
create policy "prospects_delete" on public.prospects for delete to authenticated
  using ((select public.is_admin()) or created_by = (select auth.uid()));

drop policy if exists "prospect_contacts_select" on public.prospect_contacts;
create policy "prospect_contacts_select" on public.prospect_contacts for select to authenticated
  using (not (select public.is_customer()));
drop policy if exists "prospect_contacts_insert" on public.prospect_contacts;
create policy "prospect_contacts_insert" on public.prospect_contacts for insert to authenticated
  with check (not (select public.is_customer()));
drop policy if exists "prospect_contacts_update" on public.prospect_contacts;
create policy "prospect_contacts_update" on public.prospect_contacts for update to authenticated
  using (not (select public.is_customer())) with check (not (select public.is_customer()));
drop policy if exists "prospect_contacts_delete" on public.prospect_contacts;
create policy "prospect_contacts_delete" on public.prospect_contacts for delete to authenticated
  using (not (select public.is_customer()));

drop policy if exists "prospect_activities_select" on public.prospect_activities;
create policy "prospect_activities_select" on public.prospect_activities for select to authenticated
  using (not (select public.is_customer()));
-- Egna inlägg; status- och kundrader skrivs bara av databasen
drop policy if exists "prospect_activities_insert" on public.prospect_activities;
create policy "prospect_activities_insert" on public.prospect_activities for insert to authenticated
  with check (
    not (select public.is_customer())
    and author_id = (select auth.uid())
    and kind in ('anteckning', 'samtal', 'mejl', 'mote', 'offert')
  );
drop policy if exists "prospect_activities_update" on public.prospect_activities;
create policy "prospect_activities_update" on public.prospect_activities for update to authenticated
  using (author_id = (select auth.uid()) and kind in ('anteckning', 'samtal', 'mejl', 'mote', 'offert'))
  with check (author_id = (select auth.uid()) and kind in ('anteckning', 'samtal', 'mejl', 'mote', 'offert'));
drop policy if exists "prospect_activities_delete" on public.prospect_activities;
create policy "prospect_activities_delete" on public.prospect_activities for delete to authenticated
  using (
    kind in ('anteckning', 'samtal', 'mejl', 'mote', 'offert')
    and (author_id = (select auth.uid()) or (select public.is_admin()))
  );

grant select, insert, update, delete on public.prospects, public.prospect_contacts, public.prospect_activities to authenticated;

-- ---------- Menyval per person ----------
alter table public.profiles add column if not exists hidden_nav text[] not null default '{}';

-- Samma regler som tidigare (20270102000000) plus: bara admin ändrar vilka menyval någon ser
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
      if new.hidden_nav is distinct from old.hidden_nav then
        raise exception 'Endast admin kan ändra vilka menyval någon ser';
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
