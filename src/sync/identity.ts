/** Driver sign-in identity: company code, Driver ID and PIN. Pure helpers shared by the app and the dashboard. */

export const DRIVER_EMAIL_DOMAIN = 'drivers.eyes-on-road.app';
export const MIN_PIN_LENGTH = 6;
export const MAX_PIN_LENGTH = 12;

const DRIVER_CODE = /^[A-Za-z0-9-]{2,32}$/;
const COMPANY_CODE = /^[A-Za-z0-9]{4,16}$/;
const PIN = /^[0-9]{6,12}$/;

export function normalizeCompanyCode(code: string): string {
  return code.trim().toUpperCase();
}

export function normalizeDriverCode(code: string): string {
  return code.trim();
}

export function validateCompanyCode(code: string): string | null {
  return COMPANY_CODE.test(normalizeCompanyCode(code)) ? null : 'Enter the company code from your employer.';
}

export function validateDriverCode(code: string): string | null {
  return DRIVER_CODE.test(normalizeDriverCode(code)) ? null : 'The Driver ID has 2 to 32 letters, digits or hyphens.';
}

export function validatePin(pin: string): string | null {
  return PIN.test(pin) ? null : `The PIN has ${MIN_PIN_LENGTH} to ${MAX_PIN_LENGTH} digits.`;
}

/** First problem found in the three sign-in fields, or null. */
export function validateDriverLogin(companyCode: string, driverCode: string, pin: string): string | null {
  return validateCompanyCode(companyCode) ?? validateDriverCode(driverCode) ?? validatePin(pin);
}

/** The synthetic address behind a Driver ID. It never receives mail. */
export function buildDriverEmail(companyCode: string, driverCode: string): string {
  return `${normalizeDriverCode(driverCode).toLowerCase()}.${normalizeCompanyCode(companyCode).toLowerCase()}@${DRIVER_EMAIL_DOMAIN}`;
}

/** A random numeric PIN for the "generate" button. */
export function generatePin(length = MIN_PIN_LENGTH): string {
  const digits = new Uint32Array(length);
  crypto.getRandomValues(digits);
  return Array.from(digits, (n) => String(n % 10)).join('');
}
