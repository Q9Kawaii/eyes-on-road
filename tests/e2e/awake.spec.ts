import { expect, test } from '@playwright/test';
import { chromiumInstalled } from './browser';
import { productionPolicy, signInAndConsent } from './helpers';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

test('without the wake lock API a muted looping video keeps the screen on, under the production policy', async ({ page }) => {
  const policy = productionPolicy();
  await page.route('**/*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
  });
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, 'wakeLock');
    (window as unknown as { __violations: string[] }).__violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __violations: string[] }).__violations.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });

  await signInAndConsent(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Live detection' }).click();

  const backup = page.locator('video[aria-hidden="true"][loop]');
  await expect(backup).toHaveCount(1);
  await expect.poll(() => backup.evaluate((video: HTMLVideoElement) => !video.paused && video.muted)).toBe(true);

  // Leaving the screen releases it.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.locator('video[aria-hidden="true"][loop]')).toHaveCount(0);

  const violations = await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);
  expect(violations).toEqual([]);
});

test('Settings offers an update check and a confirmed repair', async ({ page }) => {
  await signInAndConsent(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'App version' })).toBeVisible();
  await page.getByRole('button', { name: 'Check for updates' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: /latest version|Update available|not available|check failed|offline/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Repair and reload' }).click();
  await expect(page.getByText('Your trips, settings and sign-in are kept.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Your trips, settings and sign-in are kept.')).toHaveCount(0);
});
