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

export type DriverSessionProblem = 'not-driver' | 'inactive' | 'no-company' | 'unverified';

export const DRIVER_SESSION_MESSAGE: Record<DriverSessionProblem, string> = {
  'not-driver': 'This app is for driver accounts. Sign in to the fleet dashboard instead.',
  inactive: 'This driver account is deactivated. Contact your employer.',
  'no-company': 'This driver account is not linked to a company. Contact your employer.',
  unverified: 'The account could not be checked. Connect to the internet and sign in again.',
};

type SessionFields = Pick<AccountState, 'signedIn' | 'superadmin' | 'active' | 'companyId' | 'role'>;

/**
 * Why a signed-in account may not use the driver app, or null when it may: an active driver
 * with a company. A session whose profile has not been read yet counts as unverified.
 */
export function driverSessionProblem(state: SessionFields): DriverSessionProblem | null {
  if (!state.signedIn) return null;
  if (state.superadmin || (state.role !== null && state.role !== 'driver')) return 'not-driver';
  if (state.role === null) return 'unverified';
  if (!state.active) return 'inactive';
  if (!state.companyId) return 'no-company';
  return null;
}

/** True for an active driver session with a company, the only kind the driver app accepts. */
export function isDriverSession(state: SessionFields): boolean {
  return state.signedIn && driverSessionProblem(state) === null;
}
