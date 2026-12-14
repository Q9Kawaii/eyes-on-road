import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 4173;
const FIXTURES = join(import.meta.dirname, 'tests', 'fixtures');

/** An optional recording used as the fake camera. Large files are not committed. */
function fixtureVideo(): string | null {
  if (!existsSync(FIXTURES)) return null;
  const file = readdirSync(FIXTURES).find((name) => name.endsWith('.y4m'));
  return file ? join(FIXTURES, file) : null;
}

const video = fixtureVideo();

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    permissions: ['camera'],
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        ...(video ? [`--use-file-for-media-stream=${video}`] : []),
      ],
    },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  // The production build is served, so the service worker and headers-free routing behave as deployed.
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
