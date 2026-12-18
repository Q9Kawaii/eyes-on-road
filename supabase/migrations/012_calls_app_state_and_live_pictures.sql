-- Possible phone calls, the app being closed, the app's background state in the live view,
-- and optional low-quality live pictures for the dashboard.

-- PHONE_CALL: signs of a call during a trip (the browser cannot see calls directly).
-- APP_CLOSED: the app was closed or reloaded while a trip was running.
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('EYES_CLOSED','MICROSLEEP','FATIGUE','YAWN','HEAD_NOD','LOOK_AWAY','PHONE_USE','NO_FACE','CAMERA_BLOCKED','LOW_LIGHT','TAMPER_APP_HIDDEN','CAMERA_LOST','DEVICE_REMOVED','LOOKING_AT_PHONE','OFFLINE','PHONE_CALL','APP_CLOSED'));

-- The live view can tell a driver whose app is in the background or was closed from one who is driving.
alter table public.live_status drop constraint if exists live_status_state_check;
alter table public.live_status add constraint live_status_state_check check (state in ('driving','calibrating','paused','background','closed','ended'));

-- Live pictures are off unless the company's staff turn them on for a driver.
alter table public.driver_alert_settings add column if not exists live_pictures boolean not null default false;

-- The latest picture per driver only: each upload replaces the previous one, and the driver app
-- deletes it when the trip ends. Small JPEG as a data URL, about 160 x 120 pixels.
create table public.live_pictures (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  trip_id uuid,
  image text not null check (image like 'data:image/jpeg;base64,%' and char_length(image) <= 24000),
  taken_at timestamptz not null default now()
);
create index live_pictures_company_idx on public.live_pictures(company_id);
alter table public.live_pictures enable row level security;

create or replace function public.live_pictures_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.driver_alert_settings s where s.driver_id = auth.uid() and s.live_pictures)
$$;
revoke execute on function public.live_pictures_allowed() from anon, public;
grant execute on function public.live_pictures_allowed() to authenticated;

create policy live_pictures_read on public.live_pictures for select to authenticated
  using (driver_id = (select auth.uid()) or (select public.is_superadmin())
     or (company_id = (select public.my_company_id()) and (select public.my_role()) in ('admin','manager')));
create policy live_pictures_insert on public.live_pictures for insert to authenticated
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and (select public.my_role()) = 'driver' and (select public.live_pictures_allowed()));
create policy live_pictures_update on public.live_pictures for update to authenticated
  using (driver_id = (select auth.uid()))
  with check (driver_id = (select auth.uid()) and company_id = (select public.my_company_id())
     and (select public.my_role()) = 'driver' and (select public.live_pictures_allowed()));
create policy live_pictures_delete on public.live_pictures for delete to authenticated
  using (driver_id = (select auth.uid()) or (select public.can_manage_driver(driver_id)));

revoke all on public.live_pictures from anon, authenticated;
grant select, insert, update, delete on public.live_pictures to authenticated;

-- Turning pictures off removes the picture already stored.
create or replace function public.drop_live_picture_when_disabled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.live_pictures then delete from public.live_pictures where driver_id = new.driver_id; end if;
  return new;
end $$;
revoke execute on function public.drop_live_picture_when_disabled() from anon, public, authenticated;
create trigger driver_alert_settings_drop_picture after insert or update of live_pictures on public.driver_alert_settings
  for each row execute function public.drop_live_picture_when_disabled();

alter publication supabase_realtime add table public.live_pictures;
