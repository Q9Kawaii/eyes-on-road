import { describe, expect, it } from 'vitest';
import { normalizeInviteCode, validateCompanyName, validateCredentials } from './auth';

describe('validateCompanyName', () => {
  it('accepts names of two to 120 characters after trimming', () => {
    expect(validateCompanyName('  Northline Freight ')).toBeNull();
    expect(validateCompanyName(' a ')).not.toBeNull();
    expect(validateCompanyName('x'.repeat(121))).not.toBeNull();
  });
});

describe('credentials and invite codes', () => {
  it('requires a password of at least eight characters', () => {
    expect(validateCredentials('a@b.co', '1234567')).not.toBeNull();
    expect(validateCredentials('a@b.co', '12345678')).toBeNull();
  });

  it('normalises invite codes', () => {
    expect(normalizeInviteCode('  ab12cd34 ')).toBe('AB12CD34');
  });
});
