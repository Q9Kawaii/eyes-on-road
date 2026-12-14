-- The platform owner account stays outside every company, so it is never both owner and employer.
create or replace function public.keep_platform_owner_out_of_companies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.company_id is not null and exists (
    select 1 from auth.users u join public.platform_admins pa on lower(pa.email) = lower(u.email)
    where u.id = new.id) then
    raise exception 'platform owner accounts cannot belong to a company';
  end if;
  return new;
end;
$$;
revoke execute on function public.keep_platform_owner_out_of_companies() from anon, authenticated, public;
create trigger profiles_platform_owner_guard before insert or update of company_id on public.profiles
  for each row execute function public.keep_platform_owner_out_of_companies();
