import { expect, test } from '@playwright/test';
import { chromiumInstalled } from './browser';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

const X_ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 TwitterAndroid';

test('consent leads to a camera preview on the setup screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Before you drive' })).toBeVisible();

  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('heading', { name: 'EyesOnRoad' })).toBeVisible();

  await page.getByRole('button', { name: 'Start trip' }).click();
  await expect(page.getByRole('heading', { name: 'Set up the camera' })).toBeVisible();

  // The fake device delivers frames, so the status overlay disappears and the video has a size.
  await expect(page.locator('.preview-status')).toBeHidden();
  const size = await page.locator('video').evaluate((video: HTMLVideoElement) => ({ w: video.videoWidth, h: video.videoHeight }));
  expect(size.w).toBeGreaterThan(0);
  expect(size.h).toBeGreaterThan(0);
  await expect(page.getByLabel('Camera', { exact: true })).toBeEnabled();
});

test('the dashboard sign in page renders', async ({ page }) => {
  await page.goto('/dashboard/');
  await expect(page.getByRole('heading', { name: 'EyesOnRoad Fleet Dashboard' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();

  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByLabel('Full name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
});

test('an in-app browser sees a warning with a way out', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: X_ANDROID_UA });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();

  await expect(page.getByText('This in-app browser cannot use the camera. Open EyesOnRoad in Chrome or Safari.')).toBeVisible();
  const link = page.getByRole('link', { name: 'Open in Chrome' });
  await expect(link).toHaveAttribute('href', /^intent:\/\/.+package=com\.android\.chrome/);
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await context.close();
});
