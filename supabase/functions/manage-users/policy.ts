// Authorisation rules of the manage-users function, kept free of I/O so they can be tested.

export type Role = 'admin' | 'manager' | 'driver';

export interface Caller {
  id: string;
  email: string;
  role: Role | null;
  companyId: string | null;
  active: boolean;
  superadmin: boolean;
}

export interface Target {
  id: string;
  role: Role;
  companyId: string | null;
}

/** An inactive caller (other than the platform owner) may do nothing. */
function usable(caller: Caller): boolean {
  return caller.superadmin || caller.active;
}

/** Superadmin: admin or manager anywhere. Employer: managers in their own company. */
export function canCreateStaff(caller: Caller, companyId: string, role: 'admin' | 'manager'): boolean {
  if (!usable(caller)) return false;
  if (caller.superadmin) return true;
  return caller.role === 'admin' && caller.companyId === companyId && role === 'manager';
}

/** Superadmin anywhere; admin or manager inside their own company. */
export function canManageDrivers(caller: Caller, companyId: string): boolean {
  if (!usable(caller)) return false;
  if (caller.superadmin) return true;
  return (caller.role === 'admin' || caller.role === 'manager') && caller.companyId === companyId;
}

/** Who may activate or deactivate whom. Nobody may change themselves. */
export function canSetActive(caller: Caller, target: Target): boolean {
  if (!usable(caller) || caller.id === target.id) return false;
  if (caller.superadmin) return true;
  if (!target.companyId || target.companyId !== caller.companyId) return false;
  if (caller.role === 'admin') return target.role === 'manager' || target.role === 'driver';
  if (caller.role === 'manager') return target.role === 'driver';
  return false;
}

/**
 * Who may detach a staff member from their company. Nobody removes themselves.
 * The owner removes anyone; an employer removes managers of their own company.
 * The last employer of a company can only be removed by the owner. Drivers are never
 * removed (their trip history stays); they are deactivated instead.
 */
export function canRemoveMember(caller: Caller, target: Target, employersInCompany: number): boolean {
  if (!usable(caller) || caller.id === target.id) return false;
  if (!target.companyId || target.role === 'driver') return false;
  if (caller.superadmin) return true;
  if (target.role === 'admin' && employersInCompany <= 1) return false;
  return caller.role === 'admin' && caller.companyId === target.companyId && target.role === 'manager';
}
