// Takes the product screenshots in docs/screenshots. The dashboard uses mocked data and never contacts a backend.
// Usage: npm run build && npx vite preview --port 4173 --strictPort, then: node scripts/screenshots.mjs [outDir]
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const out = process.argv[2] ?? join(import.meta.dirname, '..', 'docs', 'screenshots');
mkdirSync(out, { recursive: true });

const env = readFileSync(join(import.meta.dirname, '..', '.env'), 'utf8');
const supabaseUrl = /^VITE_SUPABASE_URL=(.+)$/m.exec(env)?.[1]?.trim() ?? 'https://example.supabase.co';
const projectRef = new URL(supabaseUrl).hostname.split('.')[0];

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

// Deterministic mock fleet.
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const NAMES = ['Amara Okafor', 'Lukas Meyer', 'Priya Nair', 'Tomas Silva', 'Hannah Cole', 'Mateo Ruiz', 'Sofia Lindqvist', 'Daniel Brooks'];
const TYPES = ['EYES_CLOSED', 'FATIGUE', 'YAWN', 'LOOK_AWAY', 'PHONE_USE', 'HEAD_NOD', 'MICROSLEEP', 'NO_FACE'];
const day = 86_400_000;
const now = Date.now();
const members = NAMES.map((name, i) => ({
  id: `d${i}`,
  company_id: 'c1',
  role: 'driver',
  full_name: name,
  driver_code: `DRV-${100 + i}`,
  active: true,
  email: null,
  created_at: new Date(now - 90 * day).toISOString(),
}));
const trips = [];
const events = [];
for (let d = 0; d < 30; d += 1) {
  for (const m of members) {
    if (random() < 0.45) continue;
    const start = now - d * day - Math.floor(random() * 6 * 3_600_000);
    const hours = 1 + random() * 5;
    const id = `t${d}-${m.id}`;
    const count = Math.floor(random() * 5 * (m.id === 'd2' || m.id === 'd5' ? 1.8 : 0.9));
    trips.push({
      id, company_id: 'c1', driver_id: m.id, started_at: new Date(start).toISOString(),
      ended_at: new Date(start + hours * 3_600_000).toISOString(), source: 'phone', device: 'phone', distance_km: null,
      fatigue_score_max: 30 + Math.floor(random() * 55), fatigue_score_avg: 10 + Math.floor(random() * 25), alert_count: count,
      created_at: new Date(start).toISOString(),
    });
    for (let e = 0; e < count; e += 1) {
      events.push({
        id: `${id}-e${e}`, trip_id: id, company_id: 'c1', driver_id: m.id, type: TYPES[Math.floor(random() ** 1.6 * TYPES.length)],
        level: 1 + Math.floor(random() * 2), started_at: new Date(start + random() * hours * 3_600_000).toISOString(),
        duration_ms: 800 + Math.floor(random() * 4000), metrics: {}, false_alarm: random() < 0.12, created_at: new Date(start).toISOString(),
      });
    }
  }
}
const admin = { company_id: 'c1', role: 'admin', full_name: 'Jordan Hayes', driver_code: null, active: true };

async function mockBackend(context) {
  await context.route(`${new URL(supabaseUrl).origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    const asObject = (route.request().headers().accept ?? '').includes('pgrst.object');
    const reply = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.endsWith('/rpc/is_superadmin')) return reply(false);
    const table = url.pathname.split('/rest/v1/')[1];
    let rows = [];
    if (table === 'profiles') rows = url.searchParams.get('id') ? [admin] : members;
    else if (table === 'trips') rows = trips;
    else if (table === 'events') rows = events;
    else if (table === 'companies') rows = [{ id: 'c1', name: 'Northline Freight', invite_code: 'NLF-4821', active: true, created_at: new Date(now - 200 * day).toISOString() }];
    return reply(asObject ? (rows[0] ?? null) : rows);
  });
}

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const shot = async (page, name) => {
  await page.bringToFront();
  for (let attempt = 0; ; attempt += 1) {
    try {
      await page.screenshot({ path: join(out, name) });
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
      await page.waitForTimeout(500);
    }
  }
};

// Driver app
{
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, permissions: ['camera'], colorScheme: 'light' });
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.getByLabel(/I have read this and agree/).check();
  await shot(page, 'driver-consent.png');
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await page.getByRole('heading', { name: 'Ready to drive' }).waitFor();
  await shot(page, 'driver-home.png');

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('heading', { name: 'Driver sign in' }).or(page.getByText('Accounts are not available')).waitFor();
  await shot(page, 'driver-sign-in.png');

  await page.goto(`${BASE}/#/setup`);
  await page.locator('.preview-status').waitFor({ state: 'hidden', timeout: 20_000 });
  await page.waitForTimeout(1500);
  await shot(page, 'driver-setup.png');

  // Store a current calibration so the drive screen can open from the running camera.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('eyes-on-road');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ baseline: { earOpen: 0.3, marRest: 0.1, pitch: 0, yaw: 0 }, version: 2, calibratedAt: new Date().toISOString() }, 'baseline');
      tx.oncomplete = () => resolve(null);
    };
  }));
  await page.reload();
  await page.locator('.preview-status').waitFor({ state: 'hidden', timeout: 20_000 });
  await page.evaluate(() => { location.hash = '#/live'; });
  await page.getByRole('heading', { name: 'Live detection monitor' }).waitFor();
  await page.waitForTimeout(5000);
  await shot(page, 'live-monitor-phone.png');
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(1500);
  await shot(page, 'live-monitor.png');

  await page.setViewportSize(PHONE);
  await page.evaluate(() => { location.hash = '#/setup'; });
  await page.locator('.preview-status').waitFor({ state: 'hidden', timeout: 20_000 });
  await page.evaluate(() => { location.hash = '#/drive'; });
  await page.locator('.drive').waitFor({ timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(2500);
  if (await page.locator('.drive').count()) {
    await shot(page, 'drive-light.png');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(400);
    await shot(page, 'drive-dim.png');
    await page.emulateMedia({ colorScheme: 'light' });
    // Quality check only: force the danger look.
    await page.evaluate(() => {
      const root = document.querySelector('.drive');
      root.className = 'drive drive-danger';
      const siren = document.querySelector('.alert-siren');
      siren.hidden = false;
      siren.querySelector('.alert-siren-message').textContent = 'Drowsiness detected. Find a safe place to stop.';
    });
    await page.waitForTimeout(300);
    await shot(page, 'drive-danger.png');
  } else {
    console.log('drive screen not reachable');
  }
  await context.close();
}

// Dashboard
{
  const signInContext = await browser.newContext({ viewport: DESKTOP });
  const signIn = await signInContext.newPage();
  await signIn.goto(`${BASE}/dashboard/`);
  await signIn.getByRole('heading', { name: 'EyesOnRoad Fleet Dashboard' }).waitFor();
  await shot(signIn, 'dashboard-sign-in.png');
  await signInContext.close();

  const context = await browser.newContext({ viewport: DESKTOP });
  await mockBackend(context);
  const session = {
    access_token: 'mock', refresh_token: 'mock', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(now / 1000) + 36000,
    user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'jordan.hayes@northline.example', app_metadata: {}, user_metadata: {}, created_at: new Date(now).toISOString() },
  };
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${projectRef}-auth-token`, JSON.stringify(session)]);
  const page = await context.newPage();
  await page.goto(`${BASE}/dashboard/`);
  await page.getByRole('heading', { name: 'Fleet overview' }).waitFor({ timeout: 15_000 });
  await page.getByText('Active drivers').waitFor();
  await page.waitForTimeout(500);
  await shot(page, 'dashboard-overview.png');
  await page.getByRole('link', { name: 'Drivers', exact: true }).click();
  await page.getByRole('heading', { name: 'Drivers', exact: true }).waitFor();
  await page.locator('table.table').waitFor();
  await shot(page, 'dashboard-drivers.png');
  await page.setViewportSize(PHONE);
  await page.getByRole('link', { name: 'Overview' }).click();
  await page.waitForTimeout(800);
  await shot(page, 'dashboard-overview-phone.png');
  await context.close();
}

await browser.close();
