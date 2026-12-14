import { describe, expect, it } from 'vitest';
import { isStaff, resolveAccess } from './access';

const base = { signedIn: true, superadmin: false, active: true, companyId: 'c1', role: 'driver' as const };

describe('resolveAccess', () => {
  it('treats signed out visitors as having no access', () => {
    expect(resolveAccess({ ...base, signedIn: false })).toBe('none');
  });

  it('gives the platform owner full access without a company', () => {
    expect(resolveAccess({ ...base, superadmin: true, companyId: null, role: null })).toBe('superadmin');
    expect(resolveAccess({ ...base, superadmin: true, active: false })).toBe('superadmin');
  });

  it('maps company roles', () => {
    expect(resolveAccess({ ...base, role: 'admin' })).toBe('admin');
    expect(resolveAccess({ ...base, role: 'manager' })).toBe('manager');
    expect(resolveAccess({ ...base, role: 'driver' })).toBe('driver');
  });

  it('reports no access without a company', () => {
    expect(resolveAccess({ ...base, companyId: null, role: null })).toBe('none');
  });

  it('reports deactivated accounts', () => {
    expect(resolveAccess({ ...base, role: 'manager', active: false })).toBe('inactive');
  });

  it('knows which levels are staff', () => {
    expect(isStaff('superadmin')).toBe(true);
    expect(isStaff('admin')).toBe(true);
    expect(isStaff('manager')).toBe(true);
    expect(isStaff('driver')).toBe(false);
    expect(isStaff('none')).toBe(false);
  });
});
