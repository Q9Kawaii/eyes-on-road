-- Ends every session of an account, so a reset PIN signs the driver out on all devices.
-- Only the manage-users function (service role) may call it.
create or replace function public.revoke_user_sessions(target uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = target;
$$;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;
