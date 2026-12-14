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

test('the live monitor renders a card for every detector', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();

  await page.getByRole('button', { name: 'Live detection monitor' }).click();
  await expect(page).toHaveURL(/#\/live$/);
  await expect(page.getByRole('heading', { name: 'Live detection monitor' })).toBeVisible();

  const titles = [
    'Fatigue score',
    'Eyes',
    'Blinks',
    'Eyes closed / microsleep',
    'PERCLOS (60 s)',
    'Yawn',
    'Head pose',
    'Looking away',
    'Phone use',
    'Face presence',
    'Camera quality',
    'Performance',
  ];
  for (const title of titles) {
    await expect(page.getByRole('region', { name: title, exact: true })).toBeVisible();
  }
  await expect(page.locator('.mon-card')).toHaveCount(titles.length);
  await expect(page.getByRole('region', { name: 'Live event log' })).toBeVisible();

  // The fake camera delivers frames to the large preview.
  await expect(page.locator('.mon-preview video')).toBeVisible();
  const size = await page.locator('video').evaluate((video: HTMLVideoElement) => ({ w: video.videoWidth, h: video.videoHeight }));
  expect(size.w).toBeGreaterThan(0);

  // Without a stored calibration the monitor offers a quick one before it starts.
  await expect(page.getByRole('button', { name: 'Begin 10 s calibration' })).toBeVisible({ timeout: 30_000 });

  const sound = page.getByRole('button', { name: 'Sound on' });
  await sound.click();
  await expect(page.getByRole('button', { name: 'Sound off' })).toBeVisible();
  await page.getByRole('button', { name: 'Overlay on' }).click();
  await expect(page.getByRole('button', { name: 'Overlay off' })).toBeVisible();
});
