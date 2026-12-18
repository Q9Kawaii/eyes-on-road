import { expect, test, type Request } from '@playwright/test';
import { chromiumInstalled } from './browser';
import { productionPolicy, signInAndConsent } from './helpers';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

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

  await signInAndConsent(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Live detection' }).click();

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
