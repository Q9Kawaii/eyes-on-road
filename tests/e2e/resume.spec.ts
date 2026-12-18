import { expect, test, type Page } from '@playwright/test';
import { chromiumInstalled } from './browser';
import { signInAndConsent } from './helpers';

test.skip(!chromiumInstalled(), 'Chromium is not installed. Run: npx playwright install chromium');

/**
 * Seeds a calibration so a trip can start straight from the camera setup, then starts one and waits until it has
 * analysed frames, so a pause below starts from working detection. With `leaveAtOnce` the app goes to the background
 * right after Start trip, while the models are still loading.
 */
async function startTrip(page: Page, options: { leaveAtOnce?: boolean } = {}): Promise<void> {
  await signInAndConsent(page);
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
  await page.getByRole('button', { name: 'Start trip' }).click();
  await expect(page.getByRole('heading', { name: 'Set up the camera' })).toBeVisible();
  await expect(page.locator('.preview-status')).toBeHidden();
  // The test camera shows no face, so the placement checks never pass; detection still analyses its frames.
  const start = page.getByRole('button', { name: 'Start trip' });
  await start.evaluate((button: HTMLButtonElement) => {
    button.disabled = false;
  });
  await start.click();
  if (options.leaveAtOnce) {
    await setVisibility(page, 'hidden');
    return;
  }
  await expect(page.getByRole('button', { name: 'Hold to stop trip' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Face not visible' })).toBeVisible({ timeout: 30_000 });
}

/** Pretends the page went to the background or came back, the way a phone reports it. */
async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((next) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => next === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

async function storedEvents(page: Page, type: string): Promise<{ metrics: Record<string, unknown>; durationMs: number }[]> {
  return page.evaluate(
    (wanted) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('eyes-on-road');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction('events').objectStore('events').getAll();
          request.onsuccess = () => resolve((request.result as { type: string }[]).filter((e) => e.type === wanted) as never);
          request.onerror = () => reject(request.error);
        };
      }),
    type,
  );
}

test('a trip resumes by itself after the app was in the background with the video paused', async ({ page }) => {
  test.setTimeout(90_000);
  await startTrip(page);

  await setVisibility(page, 'hidden');
  // Phones pause the camera video while the app is in the background.
  await page.locator('video.camera-video').evaluate((video: HTMLVideoElement) => video.pause());
  await page.waitForTimeout(2500);
  await setVisibility(page, 'visible');

  await expect(page.getByText(/Monitoring resumed automatically\. It was paused for \d+ s while the app was in the background/)).toBeVisible({ timeout: 15_000 });
  expect(await page.locator('video.camera-video').evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);

  await expect.poll(async () => (await storedEvents(page, 'MONITORING_PAUSED')).length).toBe(1);
  const [pause] = await storedEvents(page, 'MONITORING_PAUSED');
  expect(pause?.metrics).toMatchObject({ cause: 'background', resumed: 1, recovery: 'restart_loop' });
  expect(pause?.durationMs).toBeGreaterThan(2000);
  expect(await storedEvents(page, 'TAMPER_APP_HIDDEN')).toHaveLength(1);

  // The notice goes away on its own.
  await expect(page.getByText(/Monitoring resumed automatically/)).toBeHidden({ timeout: 15_000 });
});

test('leaving the app while the trip is still starting counts as a pause from the start', async ({ page }) => {
  test.setTimeout(90_000);
  await startTrip(page, { leaveAtOnce: true });
  await page.waitForTimeout(2000);
  await setVisibility(page, 'visible');
  await expect(page.getByText(/Monitoring resumed automatically\. It was paused for \d+ s while the app was in the background/)).toBeVisible({ timeout: 30_000 });
});

test('detection that stops while the app is in front is restarted and logged', async ({ page }) => {
  test.setTimeout(90_000);
  await startTrip(page);

  await page.locator('video.camera-video').evaluate((video: HTMLVideoElement) => video.pause());
  await expect(page.getByText(/Monitoring resumed automatically\. It was paused for \d+ s while detection was restarted/)).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await storedEvents(page, 'MONITORING_PAUSED')).length).toBe(1);
  const [pause] = await storedEvents(page, 'MONITORING_PAUSED');
  expect(pause?.metrics).toMatchObject({ cause: 'stalled', resumed: 1 });
});
