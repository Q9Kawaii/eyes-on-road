import { expect, test } from '@playwright/test';
import { chromiumInstalled } from './browser';
import { mockBackend, signIn, signInAndConsent } from './helpers';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

const X_ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 TwitterAndroid';

test('sign in, then consent, lead to a camera preview on the setup screen', async ({ page }) => {
  await signInAndConsent(page);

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
  // The Google button appears only when the project reports the provider as enabled.
  await page.route('**/auth/v1/settings', (route) => route.fulfill({ json: { external: { google: true } } }));
  await page.goto('/dashboard/');
  await expect(page.getByRole('heading', { name: 'EyesOnRoad Fleet Dashboard' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();

  // Accounts are created by administrators: there is no public sign up.
  await expect(page.getByRole('button', { name: /create an account/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /sign up|create an account/i })).toHaveCount(0);
  await expect(page.getByLabel('Full name')).toHaveCount(0);
});

test('the Google button stays hidden while the provider is off', async ({ page }) => {
  await page.route('**/auth/v1/settings', (route) => route.fulfill({ json: { external: { google: false } } }));
  await page.goto('/dashboard/');
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
});

test('the sign-in screen is the landing page and offers no way around it', async ({ page }) => {
  const signedOut = page;
  await mockBackend(signedOut);
  await signedOut.goto('/');
  await expect(signedOut.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
  await expect(signedOut.getByLabel('Company code')).toBeVisible();
  await expect(signedOut.getByLabel('Driver ID')).toBeVisible();
  await expect(signedOut.getByLabel('PIN')).toBeVisible();
  await expect(signedOut.getByRole('button', { name: /continue without|local only/i })).toHaveCount(0);
  await expect(signedOut.getByRole('button', { name: /create an account/i })).toHaveCount(0);
  await expect(signedOut.getByRole('navigation', { name: 'Main' })).toBeHidden();

  // Every other screen sends a signed-out visitor back to sign in.
  for (const route of ['settings', 'history', 'live', 'setup', 'drive']) {
    await signedOut.goto(`/#/${route}`);
    await expect(signedOut.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
  }
});

test('a staff account is turned away from the driver app', async ({ page }) => {
  await mockBackend(page, { role: 'manager' });
  await signIn(page);
  await expect(page.getByText('This app is for driver accounts. Sign in to the fleet dashboard instead.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test('a deactivated driver is turned away', async ({ page }) => {
  await mockBackend(page, { active: false });
  await signIn(page);
  await expect(page.getByText('This driver account is deactivated. Contact your employer.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
});

test('the session survives a reload and Sign out in Settings ends it', async ({ page }) => {
  await signInAndConsent(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ready to drive' })).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Driver sign in' })).toBeVisible();
});

test('the bottom navigation reaches live detection, trip history and settings', async ({ page }) => {
  await signInAndConsent(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText(['Live detection', 'Trip history', 'Settings']);
  // Home keeps the big button and has no duplicate links in the page itself.
  await expect(page.getByRole('button', { name: 'Start trip' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Trip history' })).toHaveCount(0);

  await nav.getByRole('link', { name: 'Trip history' }).click();
  await expect(page.getByRole('heading', { name: 'Trip history' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Trip history' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Settings' })).not.toHaveAttribute('aria-current', 'page');

  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');

  // The bar stays clear of the content: the last element can be scrolled above it.
  const bar = await page.locator('.bottom-bar').boundingBox();
  expect(bar).not.toBeNull();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const last = await page.locator('footer.app-footer').boundingBox();
  expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual((bar?.y ?? 0) + 1);
});

test('Settings shows the alert settings managed by the employer, read only', async ({ page }) => {
  await signInAndConsent(page, { alertSettings: { sensitivity: 'high', voice_enabled: false, volume: 0.4, vibration_enabled: true } });
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('Alert settings are managed by your employer.')).toBeVisible();
  await expect(page.getByText('High sensitivity, spoken warnings off, volume 40%, vibration on')).toBeVisible();
  await expect(page.getByLabel('Sensitivity')).toHaveCount(0);
  await expect(page.getByLabel('Alarm volume')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Test alarm' })).toBeVisible();
});

test('without an alert settings row the defaults are shown', async ({ page }) => {
  await signInAndConsent(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('Medium sensitivity, spoken warnings on, volume 80%, vibration on')).toBeVisible();
});

test('an in-app browser sees a warning with a way out', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: X_ANDROID_UA });
  const page = await context.newPage();
  await signInAndConsent(page);

  await expect(page.getByText('This in-app browser cannot use the camera. Open EyesOnRoad in Chrome or Safari.')).toBeVisible();
  const link = page.getByRole('link', { name: 'Open in Chrome' });
  await expect(link).toHaveAttribute('href', /^intent:\/\/.+package=com\.android\.chrome/);
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await context.close();
});

test('the live monitor renders a card for every detector', async ({ page }) => {
  await signInAndConsent(page);

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Live detection' }).click();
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
    'Looking at phone',
    'Face presence',
    'Stand',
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

test('Recalibrate appears only with a stored calibration and starts the calibration flow', async ({ page }) => {
  await signInAndConsent(page);
  await expect(page.getByRole('button', { name: 'Recalibrate' })).toBeHidden();

  // Seed a current calibration the way the app stores it, then reload so it is read.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('eyes-on-road');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('settings', 'readwrite');
          tx.objectStore('settings').put(
            { baseline: { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 }, version: 4, calibratedAt: new Date().toISOString() },
            'baseline',
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await expect(page.getByText('Use after moving the phone, changing glasses or seat')).toBeVisible();
  await page.getByRole('button', { name: 'Recalibrate' }).click();

  // The camera is started first; its button leads to the calibration screen instead of a trip.
  await expect(page.getByRole('heading', { name: 'Set up the camera' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue to calibration' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start trip' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('Calibrated just now')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recalibrate now' })).toBeVisible();
});

test('Install app sits above the navigation on home and in the footer elsewhere, with manual steps', async ({ page }) => {
  await signInAndConsent(page);

  await page.locator('.bottom-bar').getByRole('button', { name: 'Install app' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('list')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The page footer does not repeat the button on the home screen.
  await expect(page.locator('footer.app-footer').getByRole('button', { name: 'Install app' })).toBeHidden();

  await page.getByRole('link', { name: 'Trip history' }).click();
  await expect(page.getByRole('heading', { name: 'Trip history' })).toBeVisible();
  await expect(page.locator('.bottom-bar').getByRole('button', { name: 'Install app' })).toBeHidden();
  await page.locator('footer.app-footer').getByRole('button', { name: 'Install app' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
});
