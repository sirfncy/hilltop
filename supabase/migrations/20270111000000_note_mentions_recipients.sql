-- =====================================================================
-- Notiser från anteckningar: bara till personer som faktiskt är taggade
-- i anteckningen och som hör dit (projektmedlem/admin, eller anställd om
-- anteckningen saknar projekt). Högst 20 mottagare, som notify_mentions.
-- Tidigare kunde vem som helst skicka notis (och mejl) till vilka id:n som helst.
--
-- RLS: oförändrat. Funktionen är security definer men kontrollerar själv
-- att anroparen skrivit anteckningen och vilka som får notisen.
-- =====================================================================

create or replace function public.notify_note_mentions(p_note uuid, p_users uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  n record;
  u uuid;
begin
  if coalesce(array_length(p_users, 1), 0) > 20 then
    raise exception 'För många mottagare';
  end if;
  select id, body, project_id, mentions into n from public.notes where id = p_note and author_id = auth.uid();
  if n.id is null then
    raise exception 'Anteckningen finns inte';
  end if;
  foreach u in array p_users loop
    continue when u = auth.uid();
    -- Måste vara taggad i själva anteckningen (då kan personen också läsa den)
    continue when not (u = any (n.mentions));
    continue when not exists (select 1 from public.profiles p where p.id = u and p.active);
    continue when not (
      exists (select 1 from public.profiles p where p.id = u and p.role = 'admin')
      or (n.project_id is not null and exists (select 1 from public.project_members m where m.project_id = n.project_id and m.user_id = u))
      or (n.project_id is null and exists (select 1 from public.profiles p where p.id = u and p.user_type <> 'kund'))
    );
    if public.wants_notification(u, 'mention') then
      insert into public.notifications (user_id, type, title, body, project_id, actor_id, note_id, dedupe_key)
      values (u, 'mention', 'Du nämndes i en anteckning', left(split_part(trim(n.body), E'\n', 1), 120), n.project_id, auth.uid(), n.id, 'note:' || n.id || ':' || u)
      on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end loop;
end $$;
revoke execute on function public.notify_note_mentions(uuid, uuid[]) from public, anon;
grant execute on function public.notify_note_mentions(uuid, uuid[]) to authenticated;
