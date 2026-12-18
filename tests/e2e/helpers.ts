import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

export interface MockBackend {
  role?: 'driver' | 'manager' | 'admin';
  active?: boolean;
  companyId?: string | null;
  /** The alert settings row returned for the driver, or null for "no row". */
  alertSettings?: { sensitivity: 'low' | 'medium' | 'high'; voice_enabled: boolean; volume: number; vibration_enabled: boolean } | null;
}

const USER_ID = '11111111-1111-4111-8111-111111111111';

function fakeJwt(): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: USER_ID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.signature`;
}

/**
 * Answers every Supabase request the driver app makes, so the tests need no backend. Rows come back in the
 * single-object form that maybeSingle asks for; lists come back empty.
 */
export async function mockBackend(page: Page, options: MockBackend = {}): Promise<void> {
  const { role = 'driver', active = true, companyId = 'c1', alertSettings = null } = options;
  const profile = { company_id: companyId, role, full_name: 'Sam Driver', driver_code: role === 'driver' ? 'D100' : null, active };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/rest/v1/**', (route) => route.fulfill(json([])));
  await page.route('**/rest/v1/profiles*', (route) => route.fulfill(json(profile)));
  await page.route('**/rest/v1/companies*', (route) => route.fulfill(json({ name: 'Northline Freight' })));
  await page.route('**/rest/v1/rpc/is_superadmin*', (route) => route.fulfill(json(false)));
  await page.route('**/rest/v1/driver_alert_settings*', (route) =>
    alertSettings
      ? route.fulfill(json({ driver_id: USER_ID, ...alertSettings, updated_at: new Date().toISOString(), updated_by: null }))
      : route.fulfill(json({ code: 'PGRST116', message: 'The result contains 0 rows', details: null, hint: null }, 406)),
  );
  await page.route(/\/auth\/v1\/token\?grant_type=password/, (route) =>
    route.fulfill(
      json({
        access_token: fakeJwt(),
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh-token',
        user: { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'd100.northline@drivers.eyes-on-road.app', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
      }),
    ),
  );
  await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 204, body: '' }));
}

/** Opens the app and fills in the sign-in form. Skips the test when the build has no backend configuration. */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
  const form = page.getByLabel('Company code');
  const unavailable = page.getByText('This build is not connected to a backend');
  await expect(form.or(unavailable)).toBeVisible();
  test.skip(await unavailable.isVisible(), 'The build has no Supabase configuration, so drivers cannot sign in.');
  await form.fill('NORTHLINE');
  await page.getByLabel('Driver ID').fill('D100');
  await page.getByLabel('PIN').fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function acceptConsent(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Before you drive' })).toBeVisible();
  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Ready to drive' })).toBeVisible();
}

/** Mocks the backend, signs in as a driver and accepts the consent text. Ends on the home screen. */
export async function signInAndConsent(page: Page, options: MockBackend = {}): Promise<void> {
  await mockBackend(page, options);
  await signIn(page);
  await acceptConsent(page);
}

/** The production policy from vercel.json, minus the directives that do not apply to a local http server. */
export function productionPolicy(): string {
  const config = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'vercel.json'), 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const header = config.headers.flatMap((entry) => entry.headers).find((h) => h.key === 'Content-Security-Policy');
  if (!header) throw new Error('vercel.json has no Content-Security-Policy header');
  return header.value
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith('upgrade-insecure-requests'))
    .join('; ');
}
