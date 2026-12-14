import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { AuthService, friendlyAuthError, readRedirectError, validateCompanyName, validateCredentials, validateEmail, validateNewPassword } from './auth';

describe('validateCompanyName', () => {
  it('accepts names of two to 120 characters after trimming', () => {
    expect(validateCompanyName('  Northline Freight ')).toBeNull();
    expect(validateCompanyName(' a ')).not.toBeNull();
    expect(validateCompanyName('x'.repeat(121))).not.toBeNull();
  });
});

describe('credentials', () => {
  it('requires a valid email and a password to sign in', () => {
    expect(validateCredentials('not-an-email', 'secret')).not.toBeNull();
    expect(validateCredentials('a@b.co', '')).not.toBeNull();
    expect(validateCredentials('a@b.co', 'x')).toBeNull();
  });

  it('requires a new password of 8 to 72 characters', () => {
    expect(validateNewPassword('1234567')).not.toBeNull();
    expect(validateNewPassword('12345678')).toBeNull();
    expect(validateNewPassword('x'.repeat(73))).not.toBeNull();
  });

  it('checks email shape', () => {
    expect(validateEmail(' a@b.co ')).toBeNull();
    expect(validateEmail('a@b')).not.toBeNull();
  });
});

describe('friendlyAuthError', () => {
  it('describes wrong credentials per kind of account', () => {
    expect(friendlyAuthError('Invalid login credentials')).toBe('The email or password is not correct.');
    expect(friendlyAuthError('Invalid login credentials', 'driver')).toMatch(/Driver ID or PIN/);
  });

  it('reports a deactivated account', () => {
    expect(friendlyAuthError('User is banned')).toMatch(/deactivated/);
    expect(friendlyAuthError('User is banned', 'driver')).toBe('This driver account is deactivated. Contact your employer.');
  });
});

describe('readRedirectError', () => {
  it('reads provider errors from the query or the hash', () => {
    expect(readRedirectError('?error=access_denied&error_description=Access+denied', '')).toBe('Access denied');
    expect(readRedirectError('', '#error=server_error&error_description=Boom')).toBe('Boom');
    expect(readRedirectError('?code=abc', '')).toBeNull();
  });
});

describe('driverSignIn', () => {
  function clientFor(profile: Record<string, unknown>) {
    const signOut = vi.fn(async () => ({ error: null }));
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: profile, error: null }),
    };
    const client = {
      auth: {
        signInWithPassword: async () => ({ data: { user: { id: 'u1', email: 'x@drivers.eyes-on-road.app' } }, error: null }),
        signOut,
        onAuthStateChange: () => undefined,
      },
      from: () => query,
      rpc: async () => ({ data: false, error: null }),
    } as unknown as SupabaseClient;
    return { client, signOut };
  }
  const memory = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

  it('accepts an active driver with a company', async () => {
    const { client, signOut } = clientFor({ company_id: 'c1', role: 'driver', full_name: 'Sam', driver_code: 'D1', active: true });
    const auth = new AuthService(client, memory);
    expect(await auth.driverSignIn('ACME1234', 'D1', '123456')).toBeNull();
    expect(auth.state.signedIn).toBe(true);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('turns staff accounts away and signs them out', async () => {
    const { client, signOut } = clientFor({ company_id: 'c1', role: 'manager', full_name: 'Mia', driver_code: null, active: true });
    const auth = new AuthService(client, memory);
    expect(await auth.driverSignIn('ACME1234', 'D1', '123456')).toBe('This app is for driver accounts. Sign in to the fleet dashboard instead.');
    expect(signOut).toHaveBeenCalled();
    expect(auth.state.signedIn).toBe(false);
  });

  it('turns deactivated drivers away and signs them out', async () => {
    const { client, signOut } = clientFor({ company_id: 'c1', role: 'driver', full_name: 'Sam', driver_code: 'D1', active: false });
    const auth = new AuthService(client, memory);
    expect(await auth.driverSignIn('ACME1234', 'D1', '123456')).toBe('This driver account is deactivated. Contact your employer.');
    expect(signOut).toHaveBeenCalled();
    expect(auth.state.signedIn).toBe(false);
  });
});
