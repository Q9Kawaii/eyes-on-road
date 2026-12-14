-- Live status of drivers on a trip, connectivity logging and the looking-at-phone event.

-- New event types: LOOKING_AT_PHONE (eyes on the phone screen or the lap) and OFFLINE
-- (a stretch of a trip without an internet connection).
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('EYES_CLOSED','MICROSLEEP','FATIGUE','YAWN','HEAD_NOD','LOOK_AWAY','PHONE_USE','NO_FACE','CAMERA_BLOCKED','LOW_LIGHT','TAMPER_APP_HIDDEN','CAMERA_LOST','DEVICE_REMOVED','LOOKING_AT_PHONE','OFFLINE'));

-- Connectivity summary per trip, written by the driver app when the trip syncs.
alter table public.trips
  add column if not exists offline_ms bigint not null default 0 check (offline_ms >= 0),
  add column if not exists offline_periods int not null default 0 check (offline_periods >= 0),
  add column if not exists started_offline boolean not null default false;

-- One row per driver with the latest live state while a trip runs. No video or images:
-- only the detector readouts the driver app already shows on its live monitor.
create table public.live_status (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  trip_id uuid,
  state text not null default 'driving' check (state in ('driving','calibrating','paused','ended')),
  readings jsonb not null default '{}'::jsonb check (pg_column_size(readings) <= 8192),
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
create index live_status_company_idx on public.live_status(company_id, updated_at desc);
alter table public.live_status enable row level security;

create policy live_status_read on public.live_status for select to authenticated
  using (driver_id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
create policy live_status_insert on public.live_status for insert to authenticated
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and (select public.my_role()) = 'driver');
create policy live_status_update on public.live_status for update to authenticated
  using (driver_id = (select auth.uid()))
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and (select public.my_role()) = 'driver');

revoke all on public.live_status from anon;
grant select, insert, update on public.live_status to authenticated;

-- Realtime pushes row changes to the dashboard; row level security still applies.
alter publication supabase_realtime add table public.live_status;
