// Account management for the fleet dashboard. Runs with the service role, so every
// request is authenticated and authorised here before anything is written.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { canCreateStaff, canManageDrivers, canRemoveMember, canSetActive, type Caller, type Role } from './policy.ts';
import { buildDriverEmail, generateTemporaryPassword, parseRequest, type Request } from './validate.ts';

const ALLOWED_ORIGINS = ['https://eyes-on-road.vercel.app', 'http://localhost:5173'];
const MAX_BODY_BYTES = 8 * 1024;
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const BAN_FOREVER = '876000h';

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function respond(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// Best-effort limit per caller. State is per function instance, so it slows abuse
// but is not a global quota; see docs/SECURITY.md.
const hits = new Map<string, number[]>();
function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
  return recent.length > RATE_LIMIT;
}

function randomInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer); while ((buffer[0] ?? 0) >= limit);
  return (buffer[0] ?? 0) % max;
}

interface ProfileRow {
  id: string;
  company_id: string | null;
  role: Role;
  active: boolean;
  email: string | null;
}

interface Context {
  admin: SupabaseClient;
  caller: Caller;
}

async function authenticate(req: Request_, admin: SupabaseClient): Promise<Caller> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in first.');

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthenticated', 'The session is not valid. Sign in again.');
  const user = data.user;

  const [profile, owners] = await Promise.all([
    admin.from('profiles').select('id, company_id, role, active, email').eq('id', user.id).maybeSingle<ProfileRow>(),
    admin.from('platform_admins').select('email'),
  ]);
  if (profile.error || owners.error) throw new HttpError(500, 'internal', 'The request could not be checked.');
  const email = (user.email ?? '').toLowerCase();
  const superadmin = Boolean(user.email_confirmed_at) && (owners.data ?? []).some((row: { email: string }) => row.email.toLowerCase() === email);
  return {
    id: user.id,
    email,
    role: profile.data?.role ?? null,
    companyId: profile.data?.company_id ?? null,
    active: profile.data?.active ?? false,
    superadmin,
  };
}

type Request_ = globalThis.Request;

function isAuthDuplicate(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === 'email_exists' || error.code === 'user_already_exists' || /already (been )?registered|already exists/i.test(error.message ?? '')));
}

async function loadProfile(admin: SupabaseClient, userId: string): Promise<ProfileRow> {
  const { data, error } = await admin.from('profiles').select('id, company_id, role, active, email').eq('id', userId).maybeSingle<ProfileRow>();
  if (error) throw new HttpError(500, 'internal', 'The account could not be loaded.');
  if (!data) throw new HttpError(404, 'not_found', 'Account not found.');
  return data;
}

async function loadCompany(admin: SupabaseClient, companyId: string): Promise<{ id: string; invite_code: string; active: boolean }> {
  const { data, error } = await admin.from('companies').select('id, invite_code, active').eq('id', companyId).maybeSingle<{ id: string; invite_code: string; active: boolean }>();
  if (error) throw new HttpError(500, 'internal', 'The company could not be loaded.');
  if (!data) throw new HttpError(404, 'not_found', 'Company not found.');
  return data;
}

/** Keeps the PIN encrypted so staff can look it up later. A failure only loses that convenience. */
async function storePin(ctx: Context, userId: string, pin: string): Promise<void> {
  const stored = await ctx.admin.rpc('store_driver_pin', { target: userId, pin, actor: ctx.caller.id });
  if (stored.error) console.error('manage-users pin store failed');
}

async function removeUser(admin: SupabaseClient, userId: string): Promise<void> {
  await admin.auth.admin.deleteUser(userId).catch(() => undefined);
}

async function createStaff(ctx: Context, req: Extract<Request, { action: 'create_staff' }>) {
  if (!canCreateStaff(ctx.caller, req.companyId, req.role)) throw new HttpError(403, 'forbidden', 'You may not add this kind of account.');
  const company = await loadCompany(ctx.admin, req.companyId);
  if (!company.active && !ctx.caller.superadmin) throw new HttpError(403, 'company_inactive', 'This company is deactivated.');

  if (req.email === ctx.caller.email) throw new HttpError(409, 'self', 'You cannot add your own account to a company.');
  const owner = await ctx.admin.from('platform_admins').select('email').ilike('email', req.email).limit(1);
  if (owner.error) throw new HttpError(500, 'internal', 'The account could not be checked.');
  if ((owner.data ?? []).length > 0) throw new HttpError(409, 'platform_owner', 'This email belongs to the platform owner and cannot be added to a company.');

  const existing = await ctx.admin.from('profiles').select('id, company_id, role, active, email').eq('email', req.email).maybeSingle<ProfileRow>();
  if (existing.error) throw new HttpError(500, 'internal', 'The account could not be checked.');

  let userId: string;
  let temporaryPassword: string | undefined;
  let created = false;
  if (existing.data) {
    if (existing.data.company_id) throw new HttpError(409, 'conflict', 'This email already belongs to a company.');
    userId = existing.data.id;
  } else {
    const password = req.password ?? generateTemporaryPassword(randomInt);
    const result = await ctx.admin.auth.admin.createUser({ email: req.email, password, email_confirm: true, user_metadata: { full_name: req.fullName } });
    if (isAuthDuplicate(result.error)) throw new HttpError(409, 'conflict', 'An account with this email already exists.');
    if (result.error || !result.data.user) throw new HttpError(500, 'internal', 'The account could not be created.');
    userId = result.data.user.id;
    created = true;
    if (!req.password) temporaryPassword = password;
  }

  const update = await ctx.admin
    .from('profiles')
    .update({ company_id: req.companyId, role: req.role, full_name: req.fullName, email: req.email, active: true })
    .eq('id', userId);
  if (update.error) {
    if (created) await removeUser(ctx.admin, userId);
    throw new HttpError(500, 'internal', 'The account could not be set up.');
  }
  return { userId, ...(temporaryPassword ? { temporaryPassword } : {}) };
}

async function createDriver(ctx: Context, req: Extract<Request, { action: 'create_driver' }>) {
  const companyId = req.companyId ?? ctx.caller.companyId;
  if (!companyId) throw new HttpError(400, 'invalid', 'Choose a company.');
  if (!canManageDrivers(ctx.caller, companyId)) throw new HttpError(403, 'forbidden', 'You may not add drivers to this company.');
  const company = await loadCompany(ctx.admin, companyId);
  if (!company.active) throw new HttpError(403, 'company_inactive', 'This company is deactivated.');

  const clash = await ctx.admin.from('profiles').select('id').eq('company_id', companyId).ilike('driver_code', req.driverCode).limit(1);
  if (clash.error) throw new HttpError(500, 'internal', 'The Driver ID could not be checked.');
  if ((clash.data ?? []).length > 0) throw new HttpError(409, 'conflict', 'This Driver ID is already used in the company.');

  const email = buildDriverEmail(company.invite_code, req.driverCode);
  const result = await ctx.admin.auth.admin.createUser({ email, password: req.pin, email_confirm: true, user_metadata: { full_name: req.fullName } });
  if (isAuthDuplicate(result.error)) throw new HttpError(409, 'conflict', 'This Driver ID is already used in the company.');
  if (result.error || !result.data.user) throw new HttpError(500, 'internal', 'The driver could not be created.');
  const userId = result.data.user.id;

  const update = await ctx.admin
    .from('profiles')
    .update({ company_id: companyId, role: 'driver', driver_code: req.driverCode, full_name: req.fullName, email, active: true })
    .eq('id', userId);
  if (update.error) {
    await removeUser(ctx.admin, userId);
    if (update.error.code === '23505') throw new HttpError(409, 'conflict', 'This Driver ID is already used in the company.');
    throw new HttpError(500, 'internal', 'The driver could not be set up.');
  }
  await storePin(ctx, userId, req.pin);
  return { userId };
}

async function resetDriverPin(ctx: Context, req: Extract<Request, { action: 'reset_driver_pin' }>) {
  const target = await loadProfile(ctx.admin, req.userId);
  if (target.role !== 'driver' || !target.company_id) throw new HttpError(400, 'invalid', 'Only driver accounts have a PIN.');
  if (!canManageDrivers(ctx.caller, target.company_id)) throw new HttpError(403, 'forbidden', 'You may not change this driver.');
  const result = await ctx.admin.auth.admin.updateUserById(req.userId, { password: req.pin });
  if (result.error) throw new HttpError(500, 'internal', 'The PIN could not be changed.');
  // Sign the driver out everywhere so the old PIN's sessions end too (for example a lost phone).
  const revoke = await ctx.admin.rpc('revoke_user_sessions', { target: req.userId });
  if (revoke.error) console.error('manage-users session revoke failed');
  await storePin(ctx, req.userId, req.pin);
  return { userId: req.userId };
}

async function revealDriverPin(ctx: Context, req: Extract<Request, { action: 'reveal_driver_pin' }>) {
  const target = await loadProfile(ctx.admin, req.userId);
  if (target.role !== 'driver' || !target.company_id) throw new HttpError(400, 'invalid', 'Only driver accounts have a PIN.');
  if (!canManageDrivers(ctx.caller, target.company_id)) throw new HttpError(403, 'forbidden', 'You may not see this driver\'s PIN.');
  const { data, error } = await ctx.admin.rpc('reveal_driver_pin', { target: req.userId, actor: ctx.caller.id });
  if (error) throw new HttpError(500, 'internal', 'The PIN could not be read.');
  return { userId: req.userId, pin: typeof data === 'string' ? data : null };
}

async function setActive(ctx: Context, req: Extract<Request, { action: 'set_active' }>) {
  const target = await loadProfile(ctx.admin, req.userId);
  if (!canSetActive(ctx.caller, { id: target.id, role: target.role, companyId: target.company_id })) {
    throw new HttpError(403, 'forbidden', 'You may not change this account.');
  }
  const ban = await ctx.admin.auth.admin.updateUserById(req.userId, { ban_duration: req.active ? 'none' : BAN_FOREVER });
  if (ban.error) throw new HttpError(500, 'internal', 'The account could not be updated.');
  const update = await ctx.admin.from('profiles').update({ active: req.active }).eq('id', req.userId);
  if (update.error) {
    await ctx.admin.auth.admin.updateUserById(req.userId, { ban_duration: req.active ? BAN_FOREVER : 'none' }).catch(() => undefined);
    throw new HttpError(500, 'internal', 'The account could not be updated.');
  }
  return { userId: req.userId, active: req.active };
}

async function removeMember(ctx: Context, req: Extract<Request, { action: 'remove_member' }>) {
  const target = await loadProfile(ctx.admin, req.userId);
  if (target.id === ctx.caller.id) throw new HttpError(403, 'forbidden', 'You cannot remove yourself.');
  if (target.role === 'driver') throw new HttpError(400, 'invalid', 'Drivers keep their trip history and are not removed. Use Deactivate instead.');
  if (!target.company_id) throw new HttpError(400, 'invalid', 'This account does not belong to a company.');
  let employers = 0;
  if (target.role === 'admin') {
    const count = await ctx.admin.from('profiles').select('id', { count: 'exact', head: true }).eq('company_id', target.company_id).eq('role', 'admin');
    if (count.error) throw new HttpError(500, 'internal', 'The company could not be checked.');
    employers = count.count ?? 0;
  }
  if (!canRemoveMember(ctx.caller, { id: target.id, role: target.role, companyId: target.company_id }, employers)) {
    const last = target.role === 'admin' && employers <= 1 && !ctx.caller.superadmin;
    throw new HttpError(403, 'forbidden', last ? 'The last employer of a company can only be removed by the platform owner.' : 'You may not remove this account.');
  }
  const update = await ctx.admin.from('profiles').update({ company_id: null, role: 'driver', active: true }).eq('id', req.userId);
  if (update.error) throw new HttpError(500, 'internal', 'The account could not be removed.');
  return { userId: req.userId };
}

async function handle(req: Request_): Promise<Response> {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  try {
    if (origin && !ALLOWED_ORIGINS.includes(origin)) throw new HttpError(403, 'forbidden', 'Origin not allowed.');
    if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.');

    const url = Deno.env.get('SUPABASE_URL');
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !service || !Deno.env.get('SUPABASE_ANON_KEY')) throw new HttpError(500, 'internal', 'The function is not configured.');
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

    const caller = await authenticate(req, admin);
    if (rateLimited(caller.id)) throw new HttpError(429, 'rate_limited', 'Too many requests. Try again in a minute.');
    if (!caller.superadmin && (!caller.active || !caller.companyId)) throw new HttpError(403, 'forbidden', 'This account has no access.');

    const declared = Number(req.headers.get('Content-Length') ?? '0');
    if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'too_large', 'The request is too large.');
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'too_large', 'The request is too large.');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'invalid', 'The request body is not valid JSON.');
    }
    const parsed = parseRequest(body);
    if (!parsed.ok) throw new HttpError(400, 'invalid', parsed.message);

    const ctx: Context = { admin, caller };
    const request = parsed.request;
    let result: unknown;
    switch (request.action) {
      case 'create_staff':
        result = await createStaff(ctx, request);
        break;
      case 'create_driver':
        result = await createDriver(ctx, request);
        break;
      case 'reset_driver_pin':
        result = await resetDriverPin(ctx, request);
        break;
      case 'set_active':
        result = await setActive(ctx, request);
        break;
      case 'remove_member':
        result = await removeMember(ctx, request);
        break;
      case 'reveal_driver_pin':
        result = await revealDriverPin(ctx, request);
        break;
    }
    return respond(200, result, origin);
  } catch (error) {
    if (error instanceof HttpError) return respond(error.status, { error: error.message, code: error.code }, origin);
    // Log the kind of failure only; request bodies and credentials never reach the log.
    console.error('manage-users failure', error instanceof Error ? error.name : 'unknown');
    return respond(500, { error: 'Something went wrong.', code: 'internal' }, origin);
  }
}

Deno.serve(handle);
