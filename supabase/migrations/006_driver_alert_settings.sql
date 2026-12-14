-- Alert settings per driver, set by the company's staff or the platform owner.
-- The driver app reads its own row; drivers cannot change it.
create table public.driver_alert_settings (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  sensitivity text not null default 'medium' check (sensitivity in ('low','medium','high')),
  voice_enabled boolean not null default true,
  volume real not null default 0.8 check (volume >= 0 and volume <= 1),
  vibration_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.driver_alert_settings enable row level security;

-- True when the signed-in user may manage the given driver.
create or replace function public.can_manage_driver(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select public.is_superadmin()) or exists (
    select 1 from public.profiles d
    where d.id = target and d.role = 'driver' and d.company_id is not null
      and d.company_id = (select public.my_company_id())
      and (select public.my_role()) in ('admin','manager')
      and exists (select 1 from public.profiles me where me.id = auth.uid() and me.active))
$$;
revoke execute on function public.can_manage_driver(uuid) from anon, public;
grant execute on function public.can_manage_driver(uuid) to authenticated;

create policy driver_alert_settings_read on public.driver_alert_settings for select to authenticated
  using (driver_id = (select auth.uid()) or (select public.can_manage_driver(driver_id)));
create policy driver_alert_settings_insert on public.driver_alert_settings for insert to authenticated
  with check ((select public.can_manage_driver(driver_id)) and updated_by = (select auth.uid()));
create policy driver_alert_settings_update on public.driver_alert_settings for update to authenticated
  using ((select public.can_manage_driver(driver_id)))
  with check ((select public.can_manage_driver(driver_id)) and updated_by = (select auth.uid()));

revoke all on public.driver_alert_settings from anon;
grant select, insert, update on public.driver_alert_settings to authenticated;
