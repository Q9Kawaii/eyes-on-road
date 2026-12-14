import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from './supabase';

export type StaffRole = 'admin' | 'manager';

export type AdminRequest =
  | { action: 'create_staff'; companyId: string; email: string; fullName: string; role: StaffRole; password?: string }
  | { action: 'create_driver'; companyId?: string; driverCode: string; fullName: string; pin: string }
  | { action: 'reset_driver_pin'; userId: string; pin: string }
  | { action: 'set_active'; userId: string; active: boolean }
  | { action: 'remove_member'; userId: string }
  | { action: 'reveal_driver_pin'; userId: string };

export interface CreatedUser {
  userId: string;
  /** Present once, only when the server generated the password. */
  temporaryPassword?: string;
}

export interface ActiveResult {
  userId: string;
  active: boolean;
}

export class AdminApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = 'AdminApiError';
  }
}

const FALLBACK = 'The request could not be completed.';

/** Maps a failed function call to a readable error. Exported for tests. */
export async function toAdminError(error: unknown): Promise<AdminApiError> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    let body: { error?: unknown; code?: unknown } | null = null;
    try {
      body = (await context.clone().json()) as { error?: unknown; code?: unknown };
    } catch {
      body = null;
    }
    const message = typeof body?.error === 'string' ? body.error : statusMessage(context.status);
    return new AdminApiError(message, typeof body?.code === 'string' ? body.code : 'error', context.status);
  }
  return new AdminApiError('The server could not be reached. Check the connection and try again.', 'network', 0);
}

function statusMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'The account management service is not available yet.';
  if (status === 429) return 'Too many requests. Try again in a minute.';
  return FALLBACK;
}

/** Client for the manage-users edge function. */
export class AdminApi {
  constructor(private readonly client: SupabaseClient | null = getSupabase()) {}

  createStaff(input: Omit<Extract<AdminRequest, { action: 'create_staff' }>, 'action'>): Promise<CreatedUser> {
    return this.call<CreatedUser>({ action: 'create_staff', ...input });
  }

  createDriver(input: Omit<Extract<AdminRequest, { action: 'create_driver' }>, 'action'>): Promise<CreatedUser> {
    return this.call<CreatedUser>({ action: 'create_driver', ...input });
  }

  resetDriverPin(userId: string, pin: string): Promise<CreatedUser> {
    return this.call<CreatedUser>({ action: 'reset_driver_pin', userId, pin });
  }

  setActive(userId: string, active: boolean): Promise<ActiveResult> {
    return this.call<ActiveResult>({ action: 'set_active', userId, active });
  }

  /** The driver's stored PIN, or null when it was set before PINs were kept. Every lookup is recorded. */
  async revealDriverPin(userId: string): Promise<string | null> {
    const result = await this.call<{ userId: string; pin: string | null }>({ action: 'reveal_driver_pin', userId });
    return result.pin;
  }

  removeMember(userId: string): Promise<{ userId: string }> {
    return this.call<{ userId: string }>({ action: 'remove_member', userId });
  }

  private async call<T>(request: AdminRequest): Promise<T> {
    if (!this.client) throw new AdminApiError('This build is not connected to a backend.', 'unavailable', 0);
    const { data, error } = await this.client.functions.invoke<T>('manage-users', { body: request });
    if (error) throw await toAdminError(error);
    if (!data) throw new AdminApiError(FALLBACK, 'empty', 0);
    return data;
  }
}
