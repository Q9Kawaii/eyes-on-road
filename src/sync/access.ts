import type { AccountState } from './auth';

/** What a signed-in person may do in the dashboard. */
export type AccessLevel = 'superadmin' | 'admin' | 'manager' | 'driver' | 'inactive' | 'none';

/**
 * Resolves the access level of an account. The platform owner is never locked
 * out by a company setting. Everyone else needs a company and an active profile.
 */
export function resolveAccess(state: Pick<AccountState, 'signedIn' | 'superadmin' | 'active' | 'companyId' | 'role'>): AccessLevel {
  if (!state.signedIn) return 'none';
  if (state.superadmin) return 'superadmin';
  if (!state.companyId || !state.role) return 'none';
  if (!state.active) return 'inactive';
  return state.role;
}

/** Levels that see the whole company. */
export function isStaff(level: AccessLevel): boolean {
  return level === 'superadmin' || level === 'admin' || level === 'manager';
}
