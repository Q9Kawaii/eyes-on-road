import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

/** True when the Chromium build that Playwright manages is installed. */
export function chromiumInstalled(): boolean {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}
