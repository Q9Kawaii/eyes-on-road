import { describe, expect, it } from 'vitest';
import { canCreateStaff, canManageDrivers, canRemoveMember, canSetActive, type Caller } from './policy';
import { buildDriverEmail, generateTemporaryPassword, parseRequest } from './validate';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

describe('parseRequest', () => {
  it('accepts a valid driver and normalises the name', () => {
    const parsed = parseRequest({ action: 'create_driver', driverCode: 'D-104', fullName: '  Asha   Rao ', pin: '123456' });
    expect(parsed).toEqual({ ok: true, request: { action: 'create_driver', companyId: null, driverCode: 'D-104', fullName: 'Asha Rao', pin: '123456' } });
  });

  it('rejects bad driver codes and PINs', () => {
    expect(parseRequest({ action: 'create_driver', driverCode: 'a b', fullName: 'A', pin: '123456' }).ok).toBe(false);
    expect(parseRequest({ action: 'create_driver', driverCode: 'x', fullName: 'A', pin: '123456' }).ok).toBe(false);
    expect(parseRequest({ action: 'create_driver', driverCode: 'ok', fullName: 'A', pin: '12345' }).ok).toBe(false);
    expect(parseRequest({ action: 'create_driver', driverCode: 'ok', fullName: 'A', pin: '1234567890123' }).ok).toBe(false);
    expect(parseRequest({ action: 'create_driver', driverCode: 'ok', fullName: 'A', pin: '12345a' }).ok).toBe(false);
  });

  it('validates staff requests', () => {
    const base = { action: 'create_staff', companyId: COMPANY, email: ' Boss@Example.COM ', fullName: 'Boss', role: 'manager' };
    expect(parseRequest(base)).toMatchObject({ ok: true, request: { email: 'boss@example.com', password: null } });
    expect(parseRequest({ ...base, role: 'driver' }).ok).toBe(false);
    expect(parseRequest({ ...base, email: 'nope' }).ok).toBe(false);
    expect(parseRequest({ ...base, companyId: 'x' }).ok).toBe(false);
    expect(parseRequest({ ...base, password: 'short' }).ok).toBe(false);
    expect(parseRequest({ ...base, password: 'long enough' }).ok).toBe(true);
  });

  it('validates other actions and rejects unknown ones', () => {
    expect(parseRequest({ action: 'set_active', userId: USER, active: false }).ok).toBe(true);
    expect(parseRequest({ action: 'set_active', userId: USER, active: 'no' }).ok).toBe(false);
    expect(parseRequest({ action: 'reset_driver_pin', userId: USER, pin: '654321' }).ok).toBe(true);
    expect(parseRequest({ action: 'delete_member', userId: USER }).ok).toBe(false);
    expect(parseRequest({ action: 'remove_member', userId: USER })).toEqual({ ok: true, request: { action: 'remove_member', userId: USER } });
    expect(parseRequest({ action: 'remove_member', userId: 'x' }).ok).toBe(false);
    expect(parseRequest({ action: 'reveal_driver_pin', userId: USER })).toEqual({ ok: true, request: { action: 'reveal_driver_pin', userId: USER } });
    expect(parseRequest({ action: 'reveal_driver_pin', userId: 'x' }).ok).toBe(false);
    expect(parseRequest(null).ok).toBe(false);
    expect(parseRequest([]).ok).toBe(false);
  });
});

describe('driver sign-in address', () => {
  it('is lower case and built from driver and company code', () => {
    expect(buildDriverEmail('AB12CD34', 'D-104')).toBe('d-104.ab12cd34@drivers.eyes-on-road.app');
  });
});

describe('generateTemporaryPassword', () => {
  it('has 14 characters from the allowed alphabet', () => {
    let n = 0;
    const password = generateTemporaryPassword((max) => n++ % max);
    expect(password).toHaveLength(14);
    expect(password).toMatch(/^[A-Za-z2-9]+$/);
  });
});

const caller = (patch: Partial<Caller>): Caller => ({ id: USER, email: 'me@example.com', role: 'admin', companyId: COMPANY, active: true, superadmin: false, ...patch });

describe('policy', () => {
  it('lets only the owner create admins and employers create managers in their company', () => {
    expect(canCreateStaff(caller({ superadmin: true, role: null, companyId: null }), OTHER, 'admin')).toBe(true);
    expect(canCreateStaff(caller({}), COMPANY, 'manager')).toBe(true);
    expect(canCreateStaff(caller({}), COMPANY, 'admin')).toBe(false);
    expect(canCreateStaff(caller({}), OTHER, 'manager')).toBe(false);
    expect(canCreateStaff(caller({ role: 'manager' }), COMPANY, 'manager')).toBe(false);
    expect(canCreateStaff(caller({ active: false }), COMPANY, 'manager')).toBe(false);
  });

  it('limits driver management to the own company', () => {
    expect(canManageDrivers(caller({ role: 'manager' }), COMPANY)).toBe(true);
    expect(canManageDrivers(caller({ role: 'manager' }), OTHER)).toBe(false);
    expect(canManageDrivers(caller({ role: 'driver' }), COMPANY)).toBe(false);
    expect(canManageDrivers(caller({ superadmin: true }), OTHER)).toBe(true);
  });

  it('applies the activation matrix', () => {
    const target = (role: 'admin' | 'manager' | 'driver', companyId: string | null = COMPANY) => ({ id: OTHER, role, companyId });
    expect(canSetActive(caller({ role: 'admin' }), target('manager'))).toBe(true);
    expect(canSetActive(caller({ role: 'admin' }), target('admin'))).toBe(false);
    expect(canSetActive(caller({ role: 'manager' }), target('driver'))).toBe(true);
    expect(canSetActive(caller({ role: 'manager' }), target('manager'))).toBe(false);
    expect(canSetActive(caller({ role: 'manager' }), target('driver', OTHER))).toBe(false);
    expect(canSetActive(caller({ superadmin: true }), target('admin', OTHER))).toBe(true);
    expect(canSetActive(caller({ superadmin: true }), { id: USER, role: 'admin', companyId: null })).toBe(false);
  });

  it('applies the removal rules', () => {
    const target = (role: 'admin' | 'manager' | 'driver', companyId: string | null = COMPANY) => ({ id: OTHER, role, companyId });
    expect(canRemoveMember(caller({ role: 'admin' }), target('manager'), 1)).toBe(true);
    expect(canRemoveMember(caller({ role: 'admin' }), target('manager', OTHER), 1)).toBe(false);
    expect(canRemoveMember(caller({ role: 'admin' }), target('admin'), 2)).toBe(false);
    expect(canRemoveMember(caller({ role: 'manager' }), target('manager'), 1)).toBe(false);
    expect(canRemoveMember(caller({ role: 'admin' }), target('driver'), 1)).toBe(false);
    expect(canRemoveMember(caller({ superadmin: true, role: null, companyId: null }), target('admin'), 2)).toBe(true);
    expect(canRemoveMember(caller({ superadmin: true, role: null, companyId: null }), target('admin'), 1)).toBe(true);
    expect(canRemoveMember(caller({ superadmin: true }), target('driver'), 1)).toBe(false);
    expect(canRemoveMember(caller({ superadmin: true }), { id: USER, role: 'admin', companyId: COMPANY }, 2)).toBe(false);
    expect(canRemoveMember(caller({ active: false }), target('manager'), 1)).toBe(false);
  });
});
