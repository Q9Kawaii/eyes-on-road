import type { Role } from '../../src/shared/dbTypes';
import { isStaff, type AccessLevel } from '../../src/sync/access';

/** What the interface offers. The database and the edge function enforce the same rules. */
export interface MemberRef {
  id: string;
  role: Role;
}

/** Staff roles the viewer may create. The owner adds employers and managers, an employer adds managers. */
export function creatableStaffRoles(level: AccessLevel): ('admin' | 'manager')[] {
  if (level === 'superadmin') return ['admin', 'manager'];
  if (level === 'admin') return ['manager'];
  return [];
}

/** Employers and managers add drivers; so does the owner. */
export function canAddDrivers(level: AccessLevel): boolean {
  return isStaff(level);
}

/** Roles the viewer may assign to a member. Nobody changes their own role. */
export function assignableRoles(level: AccessLevel, selfId: string | null, target: MemberRef): Role[] {
  if (target.id === selfId) return [];
  if (level === 'superadmin') return ['admin', 'manager', 'driver'];
  if (level === 'admin' && target.role !== 'admin') return ['manager', 'driver'];
  return [];
}

/** Who may switch accounts off or on. Nobody changes themselves. */
export function canToggleActive(level: AccessLevel, selfId: string | null, target: MemberRef): boolean {
  if (target.id === selfId) return false;
  if (level === 'superadmin') return true;
  if (level === 'admin') return target.role === 'manager' || target.role === 'driver';
  if (level === 'manager') return target.role === 'driver';
  return false;
}

/**
 * Who may detach a staff member from their company. The owner removes anyone but themselves;
 * an employer removes managers. The last employer is also protected by the server.
 */
export function canRemoveStaff(level: AccessLevel, selfId: string | null, target: MemberRef): boolean {
  if (target.id === selfId || target.role === 'driver') return false;
  if (level === 'superadmin') return true;
  return level === 'admin' && target.role === 'manager';
}

export function accessLabel(level: AccessLevel): string {
  switch (level) {
    case 'superadmin':
      return 'Platform owner';
    case 'admin':
      return 'Employer';
    case 'manager':
      return 'Manager';
    case 'driver':
      return 'Driver';
    default:
      return 'No access';
  }
}

export function roleLabel(role: Role): string {
  return role === 'admin' ? 'Employer' : role === 'manager' ? 'Manager' : 'Driver';
}
