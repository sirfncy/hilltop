-- =====================================================================
-- Födelsedag i profilen + vem som är ledig (för Inbox)
--
-- Födelsedag: bara dag och månad spelar roll (året sätts alltid till 2000,
-- ett skottår, så att 29 februari går att välja). Då syns ingen ålder.
-- RLS: kolumnen ändras via den befintliga policyn profiles_update
-- (din egen profil, admin alla) och läses via profiles_read (alla inloggade).
--
-- Ledighet: absence_requests kan bara läsas av dig själv och admin/ekonomi.
-- team_away() ger alla inloggade en snäv vy: bara GODKÄND semester, ledighet och
-- föräldraledighet. Sjukfrånvaro och VAB visas aldrig, och inga anteckningar.
-- =====================================================================

alter table public.profiles add column if not exists birthday date;

create or replace function public.team_away(p_from date, p_to date)
returns table (user_id uuid, full_name text, avatar_url text, kind text, start_date date, end_date date)
language sql stable security definer set search_path = public as $$
  select a.user_id, coalesce(p.full_name, p.email), p.avatar_url, a.kind::text, a.start_date, a.end_date
  from public.absence_requests a
  join public.profiles p on p.id = a.user_id
  where a.status = 'approved'
    and a.kind in ('semester', 'ledighet', 'foraldraledighet')
    and p.active
    and a.user_id <> auth.uid()
    and a.end_date >= p_from
    and a.start_date <= p_to
  order by a.start_date, 2
$$;

revoke execute on function public.team_away(date, date) from public, anon;
grant execute on function public.team_away(date, date) to authenticated;
