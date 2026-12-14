alter table public.profiles
  add column driver_code text check (driver_code is null or driver_code ~ '^[A-Za-z0-9-]{2,32}$'),
  add column active boolean not null default true,
  add column email text;
create unique index profiles_company_driver_code_key
  on public.profiles (company_id, lower(driver_code)) where driver_code is not null;
alter table public.companies add column active boolean not null default true;

create table public.platform_admins (email text primary key);
alter table public.platform_admins enable row level security;
insert into public.platform_admins (email) values ('yashdingar17@gmail.com');

-- Platform owner: a confirmed account whose email is listed in platform_admins.
create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join public.platform_admins pa on lower(pa.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;
revoke execute on function public.is_superadmin() from anon, public;
grant execute on function public.is_superadmin() to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id,
    left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''), 120),
    new.email);
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from anon, authenticated, public;

-- Companies are created only by the platform owner. Returns the company code.
create or replace function public.create_company(company_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  code text;
begin
  if not public.is_superadmin() then raise exception 'forbidden'; end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.companies (name, invite_code) values (trim(company_name), code);
  return code;
end;
$$;

revoke execute on function public.join_company(text) from authenticated;

-- Role 'admin' is the employer (company owner).
create or replace function public.set_member_role(member uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target_company uuid;
begin
  if new_role not in ('admin','manager','driver') then raise exception 'invalid role'; end if;
  if member = auth.uid() then raise exception 'cannot change own role'; end if;
  select company_id into target_company from public.profiles where id = member;
  if target_company is null then raise exception 'member has no company'; end if;
  if not (public.is_superadmin()
          or (public.my_role() = 'admin' and target_company = public.my_company_id() and new_role <> 'admin')) then
    raise exception 'forbidden';
  end if;
  update public.profiles set role = new_role where id = member;
end;
$$;

alter policy companies_read on public.companies
  using (id = (select public.my_company_id()) or (select public.is_superadmin()));
create policy companies_update_superadmin on public.companies for update to authenticated
  using ((select public.is_superadmin())) with check ((select public.is_superadmin()));
grant update (name, active) on public.companies to authenticated;

alter policy profiles_read on public.profiles
  using (id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
alter policy trips_read on public.trips
  using (driver_id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
alter policy events_read on public.events
  using (driver_id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));

alter policy trips_insert on public.trips
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active));
alter policy events_insert on public.events
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and exists (select 1 from public.trips t where t.id = trip_id and t.driver_id = (select auth.uid()))
     and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active));
