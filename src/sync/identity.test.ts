import { describe, expect, it } from 'vitest';
import { buildDriverEmail, generatePin, normalizeCompanyCode, validateDriverLogin, validatePin } from './identity';

describe('buildDriverEmail', () => {
  it('lower-cases both codes and uses the driver domain', () => {
    expect(buildDriverEmail(' ab12cd34 ', 'D-104')).toBe('d-104.ab12cd34@drivers.eyes-on-road.app');
  });

  it('normalises company codes', () => {
    expect(normalizeCompanyCode('  ab12cd34 ')).toBe('AB12CD34');
  });
});

describe('validateDriverLogin', () => {
  it('accepts a complete login', () => {
    expect(validateDriverLogin('AB12CD34', 'D-104', '123456')).toBeNull();
  });

  it('names the first field that is wrong', () => {
    expect(validateDriverLogin('', 'D-104', '123456')).toMatch(/company code/);
    expect(validateDriverLogin('AB12CD34', 'a b', '123456')).toMatch(/Driver ID/);
    expect(validateDriverLogin('AB12CD34', 'D-104', '1234')).toMatch(/PIN/);
  });
});

describe('PIN rules', () => {
  it('accepts 6 to 12 digits only', () => {
    expect(validatePin('123456')).toBeNull();
    expect(validatePin('123456789012')).toBeNull();
    expect(validatePin('12345')).not.toBeNull();
    expect(validatePin('1234567890123')).not.toBeNull();
    expect(validatePin('12 456')).not.toBeNull();
  });

  it('generates valid PINs', () => {
    for (let i = 0; i < 20; i += 1) expect(validatePin(generatePin())).toBeNull();
  });
});
