import type { SupabaseClient } from '@supabase/supabase-js';
import type { Role } from '../shared/dbTypes';
import { Emitter } from '../shared/emitter';
import { DRIVER_SESSION_MESSAGE, driverSessionProblem } from './access';
import { buildDriverEmail, validateDriverLogin } from './identity';
import { getSupabase } from './supabase';

export type UserRole = Role;

export interface AccountState {
  /** False when the build has no backend configuration. */
  available: boolean;
  signedIn: boolean;
  userId: string | null;
  email: string | null;
  fullName: string;
  companyId: string | null;
  companyName: string | null;
  /** Driver ID of a driver account. */
  driverCode: string | null;
  role: UserRole | null;
  /** False once an administrator has deactivated the account. */
  active: boolean;
  /** True for the platform owner. */
  superadmin: boolean;
  /** True while a password recovery link is being used and a new password is expected. */
  recovery: boolean;
}

type CachedAccount = Pick<AccountState, 'userId' | 'fullName' | 'companyId' | 'companyName' | 'driverCode' | 'role' | 'active' | 'superadmin'>;

const ACCOUNT_CACHE_KEY = 'eor.account';

export const SIGNED_OUT: AccountState = {
  available: false,
  signedIn: false,
  userId: null,
  email: null,
  fullName: '',
  companyId: null,
  companyName: null,
  driverCode: null,
  role: null,
  active: true,
  superadmin: false,
  recovery: false,
};

interface ProfileRow {
  company_id: string | null;
  role: UserRole;
  full_name: string | null;
  driver_code: string | null;
  active: boolean;
}

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72;

export function validateEmail(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Enter a valid email address.';
}

export function validateNewPassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `The password must have at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `The password must have at most ${MAX_PASSWORD_LENGTH} characters.`;
  return null;
}

export function validateCredentials(email: string, password: string): string | null {
  return validateEmail(email) ?? (password.length === 0 ? 'Enter your password.' : null);
}

export const MIN_COMPANY_NAME_LENGTH = 2;
export const MAX_COMPANY_NAME_LENGTH = 120;

/** Returns a message when the company name is not acceptable, or null. */
export function validateCompanyName(name: string): string | null {
  const length = name.trim().length;
  if (length < MIN_COMPANY_NAME_LENGTH) return `The company name must have at least ${MIN_COMPANY_NAME_LENGTH} characters.`;
  if (length > MAX_COMPANY_NAME_LENGTH) return `The company name must have at most ${MAX_COMPANY_NAME_LENGTH} characters.`;
  return null;
}

/** Turns a raw authentication error into a message for people. */
export function friendlyAuthError(message: string, subject: 'account' | 'driver' = 'account'): string {
  const text = message.toLowerCase();
  if (text.includes('banned') || text.includes('deactivated')) {
    return subject === 'driver' ? DRIVER_SESSION_MESSAGE.inactive : 'This account has been deactivated. Contact your administrator.';
  }
  if (text.includes('invalid login credentials')) {
    return subject === 'driver' ? 'The company code, Driver ID or PIN is not correct.' : 'The email or password is not correct.';
  }
  if (text.includes('rate limit') || text.includes('too many')) return 'Too many attempts. Wait a few minutes and try again.';
  if (text.includes('failed to fetch') || text.includes('network')) return 'The server could not be reached. Check the connection and try again.';
  return message;
}

/** Reads an error returned by the identity provider in the page address, for example a cancelled Google sign-in. */
export function readRedirectError(search: string, hash: string): string | null {
  const params = new URLSearchParams(search.replace(/^\?/, ''));
  const fromHash = new URLSearchParams(hash.replace(/^#\/?/, ''));
  const description = params.get('error_description') ?? fromHash.get('error_description');
  const code = params.get('error') ?? fromHash.get('error');
  if (!description && !code) return null;
  return friendlyAuthError((description ?? code ?? '').replace(/\+/g, ' '));
}

/** Account session, profile lookup and sign in methods. */
export class AuthService extends Emitter<{ change: AccountState }> {
  private current: AccountState;
  private recovery = false;
  private readonly client: SupabaseClient | null;

  constructor(
    client: SupabaseClient | null = getSupabase(),
    private readonly cache: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
  ) {
    super();
    this.client = client;
    this.current = { ...SIGNED_OUT, available: client !== null };
  }

  get state(): AccountState {
    return this.current;
  }

  /** Restores a persisted session and starts following auth changes. */
  async init(): Promise<void> {
    if (!this.client) return;
    this.client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') this.recovery = true;
      if (event === 'SIGNED_OUT') this.recovery = false;
      // Do not call the client from inside this callback; defer to avoid a deadlock.
      setTimeout(() => void this.refresh(session?.user.id ?? null, session?.user.email ?? null), 0);
    });
    const { data } = await this.client.auth.getSession();
    await this.refresh(data.session?.user.id ?? null, data.session?.user.email ?? null);
  }

  /** Email and password sign in for staff. Returns an error message, or null on success. */
  async signIn(email: string, password: string): Promise<string | null> {
    const invalid = validateCredentials(email, password);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    return error ? friendlyAuthError(error.message) : null;
  }

  /** Driver sign in with company code, Driver ID and PIN. */
  async driverSignIn(companyCode: string, driverCode: string, pin: string): Promise<string | null> {
    const invalid = validateDriverLogin(companyCode, driverCode, pin);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { data, error } = await this.client.auth.signInWithPassword({ email: buildDriverEmail(companyCode, driverCode), password: pin });
    if (error) return friendlyAuthError(error.message, 'driver');
    // The driver app accepts only active driver accounts. Read the profile now so a staff or
    // deactivated account is turned away with a clear message and signed out again.
    await this.refresh(data.user?.id ?? null, data.user?.email ?? null);
    const problem = driverSessionProblem(this.current);
    if (problem && problem !== 'unverified') {
      await this.signOut();
      return DRIVER_SESSION_MESSAGE[problem];
    }
    return null;
  }

  /** Starts the Google flow. The browser leaves the page; returns an error message only when it cannot start. */
  async signInWithGoogle(redirectTo: string): Promise<string | null> {
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    return error ? friendlyAuthError(error.message) : null;
  }

  /** Emails a one-time sign-in link. New addresses get an account without access until an administrator assigns one. */
  async signInWithEmailLink(email: string, redirectTo: string): Promise<string | null> {
    const invalid = validateEmail(email);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
    });
    return error ? friendlyAuthError(error.message) : null;
  }

  /** Emails a password reset link. */
  async sendPasswordReset(email: string, redirectTo: string): Promise<string | null> {
    const invalid = validateEmail(email);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    return error ? friendlyAuthError(error.message) : null;
  }

  /** Sets a new password for the signed-in user, for example after a recovery link. */
  async updatePassword(password: string): Promise<string | null> {
    const invalid = validateNewPassword(password);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.updateUser({ password });
    if (error) return friendlyAuthError(error.message);
    this.recovery = false;
    this.setState({ ...this.current, recovery: false });
    return null;
  }

  async signOut(): Promise<void> {
    this.recovery = false;
    // Local scope: only this app on this device. Other sessions of the account (the dashboard) stay signed in.
    await this.client?.auth.signOut({ scope: 'local' });
    this.writeCache(null);
    this.setState({ ...SIGNED_OUT, available: this.client !== null });
  }

  private async refresh(userId: string | null, email: string | null): Promise<void> {
    const available = this.client !== null;
    if (!this.client || !userId) {
      this.setState({ ...SIGNED_OUT, available });
      return;
    }
    const [profile, owner] = await Promise.all([
      this.client
        .from('profiles')
        .select('company_id, role, full_name, driver_code, active')
        .eq('id', userId)
        .maybeSingle<ProfileRow>(),
      this.client.rpc('is_superadmin'),
    ]);
    if (profile.error || owner.error) {
      // Offline or a transient failure: keep the last known membership, from memory or from the last successful read.
      const known = this.current.userId === userId ? this.current : this.readCache(userId);
      if (known) {
        this.setState({ ...SIGNED_OUT, ...known, available, signedIn: true, userId, email, recovery: this.recovery });
        return;
      }
    }
    const data = profile.data;
    let companyName: string | null = null;
    if (data?.company_id) {
      const company = await this.client.from('companies').select('name').eq('id', data.company_id).maybeSingle<{ name: string }>();
      companyName = company.data?.name ?? null;
    }
    const next: AccountState = {
      available,
      signedIn: true,
      userId,
      email,
      fullName: data?.full_name ?? '',
      companyId: data?.company_id ?? null,
      companyName,
      driverCode: data?.driver_code ?? null,
      role: data?.role ?? null,
      active: data?.active ?? true,
      superadmin: owner.data === true,
      recovery: this.recovery,
    };
    if (!profile.error && !owner.error) this.writeCache(next);
    this.setState(next);
  }

  private writeCache(state: AccountState | null): void {
    try {
      if (!state) {
        this.cache?.removeItem(ACCOUNT_CACHE_KEY);
        return;
      }
      const value: CachedAccount = {
        userId: state.userId,
        fullName: state.fullName,
        companyId: state.companyId,
        companyName: state.companyName,
        driverCode: state.driverCode,
        role: state.role,
        active: state.active,
        superadmin: state.superadmin,
      };
      this.cache?.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(value));
    } catch {
      // Storage can be full or blocked. The session still works while online.
    }
  }

  private readCache(userId: string): CachedAccount | null {
    try {
      const raw = this.cache?.getItem(ACCOUNT_CACHE_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw) as CachedAccount;
      return value.userId === userId ? value : null;
    } catch {
      return null;
    }
  }

  private setState(next: AccountState): void {
    this.current = next;
    this.emit('change', next);
  }
}
