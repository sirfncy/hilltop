-- Användare: "Senast aktiv" visade senaste inloggningen. Den som är kvar inloggad i veckor såg därför ut att
-- inte ha varit inne. Nu räknas även senaste gången sessionen förnyades (sker automatiskt ungefär en gång i
-- timmen medan man använder Hilltop, i webben och i skrivbordsappen).
drop function if exists public.admin_user_status();

create function public.admin_user_status()
returns table (id uuid, invited_at timestamptz, last_sign_in_at timestamptz, last_active_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.invited_at, u.last_sign_in_at,
         greatest(u.last_sign_in_at, (select max(coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id))
  from auth.users u
  where public.is_admin()
$$;

revoke all on function public.admin_user_status() from public, anon;
grant execute on function public.admin_user_status() to authenticated;
