// Pure input validation for the manage-users function. No runtime specific APIs,
// so the same file runs under Deno and in the unit tests.

export type StaffRole = 'admin' | 'manager';

export type Request =
  | { action: 'create_staff'; companyId: string; email: string; fullName: string; role: StaffRole; password: string | null }
  | { action: 'create_driver'; companyId: string | null; driverCode: string; fullName: string; pin: string }
  | { action: 'reset_driver_pin'; userId: string; pin: string }
  | { action: 'set_active'; userId: string; active: boolean }
  | { action: 'remove_member'; userId: string }
  | { action: 'reveal_driver_pin'; userId: string };

export type Parsed = { ok: true; request: Request } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRIVER_CODE = /^[A-Za-z0-9-]{2,32}$/;
const PIN = /^[0-9]{6,12}$/;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72;
export const MAX_NAME_LENGTH = 120;
export const DRIVER_EMAIL_DOMAIN = 'drivers.eyes-on-road.app';

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

export function isDriverCode(value: unknown): value is string {
  return typeof value === 'string' && DRIVER_CODE.test(value);
}

export function isPin(value: unknown): value is string {
  return typeof value === 'string' && PIN.test(value);
}

export function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= MAX_NAME_LENGTH ? name : null;
}

/** Synthetic sign-in address of a driver. It never receives mail. */
export function buildDriverEmail(companyCode: string, driverCode: string): string {
  return `${driverCode.toLowerCase()}.${companyCode.toLowerCase()}@${DRIVER_EMAIL_DOMAIN}`;
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random 14 character password without look-alike characters. */
export function generateTemporaryPassword(random: (max: number) => number): string {
  let out = '';
  for (let i = 0; i < 14; i += 1) out += PASSWORD_ALPHABET.charAt(random(PASSWORD_ALPHABET.length));
  return out;
}

export function parseRequest(body: unknown): Parsed {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, message: 'The request body must be a JSON object.' };
  const b = body as Record<string, unknown>;
  switch (b.action) {
    case 'create_staff': {
      const email = normalizeEmail(b.email);
      const fullName = cleanName(b.fullName);
      if (!isUuid(b.companyId)) return { ok: false, message: 'companyId is not valid.' };
      if (!email) return { ok: false, message: 'Enter a valid email address.' };
      if (!fullName) return { ok: false, message: 'Enter the full name (up to 120 characters).' };
      if (b.role !== 'admin' && b.role !== 'manager') return { ok: false, message: 'The role must be admin or manager.' };
      let password: string | null = null;
      if (b.password !== undefined && b.password !== null && b.password !== '') {
        if (typeof b.password !== 'string' || b.password.length < MIN_PASSWORD_LENGTH || b.password.length > MAX_PASSWORD_LENGTH) {
          return { ok: false, message: `The password must have ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.` };
        }
        password = b.password;
      }
      return { ok: true, request: { action: 'create_staff', companyId: b.companyId, email, fullName, role: b.role, password } };
    }
    case 'create_driver': {
      const fullName = cleanName(b.fullName);
      if (b.companyId !== undefined && b.companyId !== null && !isUuid(b.companyId)) return { ok: false, message: 'companyId is not valid.' };
      if (!isDriverCode(b.driverCode)) return { ok: false, message: 'The Driver ID must have 2 to 32 letters, digits or hyphens.' };
      if (!fullName) return { ok: false, message: 'Enter the full name (up to 120 characters).' };
      if (!isPin(b.pin)) return { ok: false, message: 'The PIN must have 6 to 12 digits.' };
      return {
        ok: true,
        request: { action: 'create_driver', companyId: (b.companyId as string | null | undefined) ?? null, driverCode: b.driverCode, fullName, pin: b.pin },
      };
    }
    case 'reset_driver_pin':
      if (!isUuid(b.userId)) return { ok: false, message: 'userId is not valid.' };
      if (!isPin(b.pin)) return { ok: false, message: 'The PIN must have 6 to 12 digits.' };
      return { ok: true, request: { action: 'reset_driver_pin', userId: b.userId, pin: b.pin } };
    case 'set_active':
      if (!isUuid(b.userId)) return { ok: false, message: 'userId is not valid.' };
      if (typeof b.active !== 'boolean') return { ok: false, message: 'active must be true or false.' };
      return { ok: true, request: { action: 'set_active', userId: b.userId, active: b.active } };
    case 'remove_member':
      if (!isUuid(b.userId)) return { ok: false, message: 'userId is not valid.' };
      return { ok: true, request: { action: 'remove_member', userId: b.userId } };
    case 'reveal_driver_pin':
      if (!isUuid(b.userId)) return { ok: false, message: 'userId is not valid.' };
      return { ok: true, request: { action: 'reveal_driver_pin', userId: b.userId } };
    default:
      return { ok: false, message: 'Unknown action.' };
  }
}
