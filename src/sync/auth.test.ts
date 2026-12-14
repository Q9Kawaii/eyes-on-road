import { describe, expect, it } from 'vitest';
import { friendlyAuthError, readRedirectError, validateCompanyName, validateCredentials, validateEmail, validateNewPassword } from './auth';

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
  });
});

describe('readRedirectError', () => {
  it('reads provider errors from the query or the hash', () => {
    expect(readRedirectError('?error=access_denied&error_description=Access+denied', '')).toBe('Access denied');
    expect(readRedirectError('', '#error=server_error&error_description=Boom')).toBe('Boom');
    expect(readRedirectError('?code=abc', '')).toBeNull();
  });
});
