import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Request } from '@playwright/test';
import { chromiumInstalled } from './browser';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

/** The production policy from vercel.json, minus the directives that do not apply to a local http server. */
function productionPolicy(): string {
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

test('the vision models run in a worker under the production content security policy', async ({ page }) => {
  const policy = productionPolicy();
  await page.route('**/*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });

  const problems: string[] = [];
  page.on('console', (message) => {
    // MediaPipe prints informational lines at error level, so only the failures that matter here are collected.
    const text = message.text();
    if (/Content Security Policy|vision worker could not start|violates/i.test(text)) problems.push(text);
  });
  page.on('pageerror', (error) => problems.push(error.message));
  const requests: string[] = [];
  page.on('request', (request: Request) => requests.push(request.url()));
  await page.addInitScript(() => {
    // Counts the frames the worker answered, to show that analysis really runs there.
    const state = window as unknown as { __results: number };
    state.__results = 0;
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
          if (event.data?.type === 'result') state.__results += 1;
        });
      }
    };
    (window as unknown as { __violations: string[] }).__violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __violations: string[] }).__violations.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });

  await page.goto('/');
  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await page.getByRole('button', { name: 'Live detection monitor' }).click();

  // The models are loaded before the monitor offers calibration.
  const begin = page.getByRole('button', { name: 'Begin 10 s calibration' });
  await expect(begin).toBeVisible({ timeout: 60_000 });
  await begin.click();
  await page.waitForTimeout(3000);

  const answered = await page.evaluate(() => (window as unknown as { __results: number }).__results);
  expect(answered).toBeGreaterThan(5);
  expect(page.workers().some((worker) => worker.url().includes('vision.worker'))).toBe(true);
  expect(requests.some((url) => /mainBackend/.test(url))).toBe(false);
  expect(requests.some((url) => /mediapipe-wasm\/vision_wasm_internal\.js/.test(url))).toBe(true);
  expect(requests.some((url) => /models\/face_landmarker\.task/.test(url))).toBe(true);

  const violations = await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);
  expect(violations).toEqual([]);
  expect(problems).toEqual([]);
});
