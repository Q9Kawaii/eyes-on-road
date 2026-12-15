-- One summary row per minute of a trip, so a driver's state can be compared over time.
-- Numbers only: no video, images or location.
create table public.trip_minutes (
  trip_id uuid not null references public.trips(id) on delete cascade,
  -- Whole minutes since the trip started.
  minute int not null check (minute between 0 and 2880),
  company_id uuid not null references public.companies(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null,
  -- Mean current fatigue score of the minute.
  fatigue smallint not null check (fatigue between 0 and 100),
  -- Accumulated trip fatigue at the end of the minute.
  trip_fatigue smallint not null check (trip_fatigue between 0 and 100),
  -- Share of the minute's valid frames with the eyes closed; null without a visible face.
  perclos real check (perclos between 0 and 1),
  blink_rate real check (blink_rate between 0 and 200),
  yawns smallint not null default 0 check (yawns >= 0),
  drowsy_events smallint not null default 0 check (drowsy_events >= 0),
  -- Share of the minute with a visible face, so thin data can be told from a calm driver.
  face_share real not null default 0 check (face_share between 0 and 1),
  primary key (trip_id, minute)
);
create index trip_minutes_company_idx on public.trip_minutes(company_id, at desc);
create index trip_minutes_driver_idx on public.trip_minutes(driver_id, at desc);
alter table public.trip_minutes enable row level security;

create policy trip_minutes_read on public.trip_minutes for select to authenticated
  using (driver_id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
create policy trip_minutes_insert on public.trip_minutes for insert to authenticated
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and exists (select 1 from public.trips t where t.id = trip_id and t.driver_id = (select auth.uid()))
     and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active));

-- Rows are written once and never changed.
revoke all on public.trip_minutes from anon, authenticated;
grant select, insert on public.trip_minutes to authenticated;
