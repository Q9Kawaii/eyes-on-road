-- Driver PINs kept encrypted so staff can look one up again instead of resetting it.
-- The key lives in Supabase Vault; nothing here is readable by signed-in users directly:
-- only the manage-users function (service role) stores and reveals, after its own checks.
create extension if not exists pgcrypto with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'driver_pin_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'driver_pin_key', 'Encrypts stored driver PINs');
  end if;
end $$;

create table public.driver_pins (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  pin_encrypted bytea not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.driver_pins enable row level security;
revoke all on public.driver_pins from anon, authenticated;

-- Every reveal is recorded: who looked up which driver's PIN and when.
create table public.driver_pin_reveals (
  id bigint generated always as identity primary key,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  revealed_by uuid references auth.users(id) on delete set null,
  revealed_at timestamptz not null default now()
);
alter table public.driver_pin_reveals enable row level security;
revoke all on public.driver_pin_reveals from anon, authenticated;

create or replace function public.store_driver_pin(target uuid, pin text, actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'driver_pin_key';
  insert into public.driver_pins (driver_id, pin_encrypted, updated_at, updated_by)
  values (target, extensions.pgp_sym_encrypt(pin, k), now(), actor)
  on conflict (driver_id) do update set pin_encrypted = excluded.pin_encrypted, updated_at = now(), updated_by = actor;
end;
$$;

create or replace function public.reveal_driver_pin(target uuid, actor uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare k text; result text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'driver_pin_key';
  select extensions.pgp_sym_decrypt(pin_encrypted, k) into result from public.driver_pins where driver_id = target;
  if result is not null then
    insert into public.driver_pin_reveals (driver_id, revealed_by) values (target, actor);
  end if;
  return result;
end;
$$;

revoke execute on function public.store_driver_pin(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.reveal_driver_pin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_driver_pin(uuid, text, uuid) to service_role;
grant execute on function public.reveal_driver_pin(uuid, uuid) to service_role;
