create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  role text not null default 'driver' check (role in ('admin','manager','driver')),
  full_name text check (full_name is null or char_length(full_name) <= 120),
  created_at timestamptz not null default now()
);
create index profiles_company_idx on public.profiles(company_id);

create table public.trips (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  source text not null check (source in ('phone','webcam')),
  device text check (device is null or char_length(device) <= 200),
  distance_km numeric,
  fatigue_score_max int check (fatigue_score_max between 0 and 100),
  fatigue_score_avg int check (fatigue_score_avg between 0 and 100),
  alert_count int not null default 0 check (alert_count >= 0),
  created_at timestamptz not null default now()
);
create index trips_company_started_idx on public.trips(company_id, started_at desc);
create index trips_driver_started_idx on public.trips(driver_id, started_at desc);

create table public.events (
  id uuid primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('EYES_CLOSED','MICROSLEEP','FATIGUE','YAWN','HEAD_NOD','LOOK_AWAY','PHONE_USE','NO_FACE','CAMERA_BLOCKED','LOW_LIGHT','TAMPER_APP_HIDDEN','CAMERA_LOST')),
  level smallint not null check (level between 0 and 3),
  started_at timestamptz not null,
  duration_ms int not null default 0 check (duration_ms >= 0),
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index events_trip_idx on public.events(trip_id);
create index events_company_started_idx on public.events(company_id, started_at desc);
create index events_driver_started_idx on public.events(driver_id, started_at desc);

create or replace function public.my_company_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select company_id from public.profiles where id = auth.uid()
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.create_company(company_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  code text;
  cid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if (select company_id from public.profiles where id = auth.uid()) is not null then
    raise exception 'already in a company';
  end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.companies (name, invite_code) values (trim(company_name), code) returning id into cid;
  update public.profiles set company_id = cid, role = 'admin' where id = auth.uid();
  return code;
end;
$$;

create or replace function public.join_company(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if (select company_id from public.profiles where id = auth.uid()) is not null then
    raise exception 'already in a company';
  end if;
  select id into cid from public.companies where invite_code = upper(trim(code));
  if cid is null then raise exception 'invalid invite code'; end if;
  update public.profiles set company_id = cid, role = 'driver' where id = auth.uid();
  return cid;
end;
$$;

create or replace function public.set_member_role(member uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() <> 'admin' then raise exception 'forbidden'; end if;
  if new_role not in ('manager','driver') then raise exception 'invalid role'; end if;
  if member = auth.uid() then raise exception 'cannot change own role'; end if;
  update public.profiles set role = new_role
   where id = member and company_id = public.my_company_id();
end;
$$;

revoke execute on function public.create_company(text) from anon, public;
revoke execute on function public.join_company(text) from anon, public;
revoke execute on function public.set_member_role(uuid, text) from anon, public;
grant execute on function public.create_company(text) to authenticated;
grant execute on function public.join_company(text) to authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.events enable row level security;

create policy companies_read on public.companies for select to authenticated
  using (id = (select public.my_company_id()));

create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));

create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

create policy trips_read on public.trips for select to authenticated
  using (driver_id = (select auth.uid())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
create policy trips_insert on public.trips for insert to authenticated
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id()));
create policy trips_update on public.trips for update to authenticated
  using (driver_id = (select auth.uid()))
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id()));

create policy events_read on public.events for select to authenticated
  using (driver_id = (select auth.uid())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
create policy events_insert on public.events for insert to authenticated
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and exists (select 1 from public.trips t where t.id = trip_id and t.driver_id = (select auth.uid())));
