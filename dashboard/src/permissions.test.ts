import { describe, expect, it } from 'vitest';
import { assignableRoles, canRemoveStaff, canToggleActive, creatableStaffRoles } from './permissions';

describe('dashboard permissions', () => {
  it('offers staff roles by level', () => {
    expect(creatableStaffRoles('superadmin')).toEqual(['admin', 'manager']);
    expect(creatableStaffRoles('admin')).toEqual(['manager']);
    expect(creatableStaffRoles('manager')).toEqual([]);
    expect(creatableStaffRoles('driver')).toEqual([]);
  });

  it('never lets someone change their own role or status', () => {
    expect(assignableRoles('superadmin', 'a', { id: 'a', role: 'admin' })).toEqual([]);
    expect(canToggleActive('admin', 'a', { id: 'a', role: 'admin' })).toBe(false);
  });

  it('lets an employer manage managers and drivers but not other employers', () => {
    expect(assignableRoles('admin', 'a', { id: 'b', role: 'manager' })).toEqual(['manager', 'driver']);
    expect(assignableRoles('admin', 'a', { id: 'b', role: 'admin' })).toEqual([]);
    expect(canToggleActive('admin', 'a', { id: 'b', role: 'manager' })).toBe(true);
    expect(canToggleActive('admin', 'a', { id: 'b', role: 'admin' })).toBe(false);
  });

  it('lets a manager switch drivers only', () => {
    expect(canToggleActive('manager', 'a', { id: 'b', role: 'driver' })).toBe(true);
    expect(canToggleActive('manager', 'a', { id: 'b', role: 'manager' })).toBe(false);
    expect(assignableRoles('manager', 'a', { id: 'b', role: 'driver' })).toEqual([]);
  });

  it('lets the owner do anything to others', () => {
    expect(assignableRoles('superadmin', 'o', { id: 'b', role: 'driver' })).toEqual(['admin', 'manager', 'driver']);
    expect(canToggleActive('superadmin', 'o', { id: 'b', role: 'admin' })).toBe(true);
  });

  it('offers removal of staff by level', () => {
    expect(canRemoveStaff('superadmin', 'a', { id: 'b', role: 'admin' })).toBe(true);
    expect(canRemoveStaff('superadmin', 'a', { id: 'a', role: 'admin' })).toBe(false);
    expect(canRemoveStaff('admin', 'a', { id: 'b', role: 'manager' })).toBe(true);
    expect(canRemoveStaff('admin', 'a', { id: 'b', role: 'admin' })).toBe(false);
    expect(canRemoveStaff('admin', 'a', { id: 'b', role: 'driver' })).toBe(false);
    expect(canRemoveStaff('manager', 'a', { id: 'b', role: 'manager' })).toBe(false);
  });
});
