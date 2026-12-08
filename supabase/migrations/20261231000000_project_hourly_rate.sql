-- Timpris per projekt (kr/timme). Används i Statistik > Intäkter för debiterbar tid.
alter table public.projects add column if not exists hourly_rate numeric(10,2) check (hourly_rate is null or hourly_rate >= 0);

-- Bara admin får ändra timpriset (som övriga projektinställningar)
create or replace function public.protect_project_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.billable is distinct from old.billable
     or new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.project_manager_id is distinct from old.project_manager_id
     or new.work_mode is distinct from old.work_mode
     or new.drive_folder_id is distinct from old.drive_folder_id
     or new.hourly_rate is distinct from old.hourly_rate then
    raise exception 'Bara admin kan ändra projektets inställningar';
  end if;
  return new;
end $$;

revoke execute on function public.protect_project_settings() from public, anon, authenticated;
