-- Admin: vilka som är inbjudna men inte har loggat in än (för fliken "Inbjudna").
create or replace function public.admin_user_status()
returns table (id uuid, invited_at timestamptz, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.invited_at, u.last_sign_in_at
  from auth.users u
  where public.is_admin()
$$;

revoke all on function public.admin_user_status() from public, anon;
grant execute on function public.admin_user_status() to authenticated;
