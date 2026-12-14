import type { SupabaseClient } from '@supabase/supabase-js';
import type { Role } from '../shared/dbTypes';
import { Emitter } from '../shared/emitter';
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
  role: UserRole | null;
}

export const SIGNED_OUT: AccountState = {
  available: false,
  signedIn: false,
  userId: null,
  email: null,
  fullName: '',
  companyId: null,
  role: null,
};

interface ProfileRow {
  company_id: string | null;
  role: UserRole;
  full_name: string | null;
}

export const MIN_PASSWORD_LENGTH = 8;

export function validateCredentials(email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
  if (password.length < MIN_PASSWORD_LENGTH) return `The password must have at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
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

export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Account session, profile lookup and company membership. */
export class AuthService extends Emitter<{ change: AccountState }> {
  private current: AccountState;
  private readonly client: SupabaseClient | null;

  constructor(client: SupabaseClient | null = getSupabase()) {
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
    this.client.auth.onAuthStateChange((_event, session) => {
      // Do not call the client from inside this callback; defer to avoid a deadlock.
      setTimeout(() => void this.refresh(session?.user.id ?? null, session?.user.email ?? null), 0);
    });
    const { data } = await this.client.auth.getSession();
    await this.refresh(data.session?.user.id ?? null, data.session?.user.email ?? null);
  }

  /** Returns an error message, or null on success. */
  async signUp(email: string, password: string, fullName: string): Promise<string | null> {
    const invalid = validateCredentials(email, password);
    if (invalid) return invalid;
    if (!this.client) return 'Accounts are not available in this build.';
    const { data, error } = await this.client.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim().slice(0, 120) } },
    });
    if (error) return error.message;
    if (!data.session) return 'Check your email to confirm the account, then sign in.';
    return null;
  }

  async signIn(email: string, password: string): Promise<string | null> {
    if (!this.client) return 'Accounts are not available in this build.';
    const { error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    return error ? error.message : null;
  }

  async signOut(): Promise<void> {
    await this.client?.auth.signOut();
    this.setState({ ...SIGNED_OUT, available: this.client !== null });
  }

  /** Joins a company with an invite code. Returns an error message, or null on success. */
  async joinCompany(code: string): Promise<string | null> {
    if (!this.client || !this.current.userId) return 'Sign in before joining a company.';
    const normalized = normalizeInviteCode(code);
    if (normalized.length === 0) return 'Enter the invite code from your fleet manager.';
    const { error } = await this.client.rpc('join_company', { code: normalized });
    if (error) return error.message;
    await this.refresh(this.current.userId, this.current.email);
    return null;
  }

  /** Creates a company and makes the caller its administrator. Returns an error message, or null on success. */
  async createCompany(name: string): Promise<string | null> {
    if (!this.client || !this.current.userId) return 'Sign in before creating a company.';
    const invalid = validateCompanyName(name);
    if (invalid) return invalid;
    const { error } = await this.client.rpc('create_company', { company_name: name.trim() });
    if (error) return error.message;
    await this.refresh(this.current.userId, this.current.email);
    return null;
  }

  private async refresh(userId: string | null, email: string | null): Promise<void> {
    const available = this.client !== null;
    if (!this.client || !userId) {
      this.setState({ ...SIGNED_OUT, available });
      return;
    }
    const { data, error } = await this.client
      .from('profiles')
      .select('company_id, role, full_name')
      .eq('id', userId)
      .maybeSingle<ProfileRow>();
    if (error && this.current.userId === userId) {
      // Offline or a transient failure: keep the last known membership.
      this.setState({ ...this.current, available, email });
      return;
    }
    this.setState({
      available,
      signedIn: true,
      userId,
      email,
      fullName: data?.full_name ?? '',
      companyId: data?.company_id ?? null,
      role: data?.role ?? null,
    });
  }

  private setState(next: AccountState): void {
    this.current = next;
    this.emit('change', next);
  }
}
