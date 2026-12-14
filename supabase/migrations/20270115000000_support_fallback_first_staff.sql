-- Reserv för supporten: finns ingen vald (eller har den slutat) blir det den översta
-- personen i listan (aktiva medarbetare sorterade på namn) – samma som visas i inställningarna.
create or replace function public.support_responsible(p_day date default null)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select w.user_id from public.support_weeks w
       join public.profiles p on p.id = w.user_id and p.active and p.user_type <> 'kund'
      where w.week_start = date_trunc('week', coalesce(p_day, public.user_today()))::date),
    (select s.fallback_user_id from public.support_settings s
       join public.profiles p on p.id = s.fallback_user_id and p.active and p.user_type <> 'kund'),
    (select id from public.profiles where active and user_type <> 'kund' order by full_name nulls last, id limit 1)
  )
$$;
revoke execute on function public.support_responsible(date) from public, anon;
grant execute on function public.support_responsible(date) to authenticated, service_role;

-- Bara admin ser och ändrar supportinställningarna (schema och reserv)
drop policy if exists "support_weeks_write" on public.support_weeks;
create policy "support_weeks_write" on public.support_weeks for all to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));
