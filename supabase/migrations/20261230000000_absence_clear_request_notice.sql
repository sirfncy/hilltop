-- När en ansökan beslutas försvinner ansökningsnotisen för alla admins.

create or replace function public.notify_absence()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  who text;
  adm uuid;
  r public.absence_requests;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select coalesce(full_name, email, 'Någon') into who from public.profiles where id = r.user_id;

  if tg_op = 'INSERT' then
    -- Alla aktiva admins får notisen. Är du själv enda admin får du den själv, så ansökan går att godkänna.
    for adm in
      select id from public.profiles where role = 'admin' and active
        and (id <> r.user_id or not exists (select 1 from public.profiles where role = 'admin' and active and id <> r.user_id))
    loop
      if public.wants_notification(adm, 'absence_request') then
        insert into public.notifications (user_id, type, title, body, actor_id, absence_id)
        values (adm, 'absence_request',
          case when r.kind = 'sjuk' then who || ' är sjuk' else who || ' ansöker om ' || public.absence_label(r.kind) end,
          public.absence_dates(r.start_date, r.end_date), r.user_id, r.id);
      end if;
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    delete from public.notifications where absence_id = new.id and type = 'absence_request';
    if new.user_id is distinct from auth.uid() and public.wants_notification(new.user_id, 'absence_decided') then
      insert into public.notifications (user_id, type, title, body, actor_id, absence_id)
      values (new.user_id, 'absence_decided',
        'Din ' || public.absence_label(new.kind) || case when new.status = 'approved' then ' är godkänd' else ' är nekad' end,
        public.absence_dates(new.start_date, new.end_date), auth.uid(), new.id);
    end if;
  elsif tg_op = 'DELETE' and old.user_id = auth.uid() then
    for adm in select id from public.profiles where role = 'admin' and active and id <> old.user_id loop
      if public.wants_notification(adm, 'absence_cancelled') then
        insert into public.notifications (user_id, type, title, body, actor_id)
        values (adm, 'absence_cancelled', who || ' tog bort sin ' || public.absence_label(old.kind),
          public.absence_dates(old.start_date, old.end_date) || case when old.status = 'approved' then ' (var godkänd)' else '' end, old.user_id);
      end if;
    end loop;
  end if;
  return null;
end $$;
revoke execute on function public.notify_absence() from public, anon, authenticated;
