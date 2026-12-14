alter table public.events add column false_alarm boolean not null default false;
revoke update on public.events from authenticated;
grant update (false_alarm) on public.events to authenticated;
create policy events_feedback on public.events for update to authenticated
  using (driver_id = (select auth.uid()))
  with check (driver_id = (select auth.uid()));
