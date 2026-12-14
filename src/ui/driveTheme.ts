import type { DriveTheme } from '../storage/db';

export type ResolvedTheme = 'light' | 'dim';

/** Auto follows the system dark mode, which phones switch on at night. */
export function resolveDriveTheme(setting: DriveTheme, systemPrefersDark: boolean): ResolvedTheme {
  if (setting === 'light') return 'light';
  if (setting === 'dim') return 'dim';
  return systemPrefersDark ? 'dim' : 'light';
}

const META_SELECTOR = 'meta[name="theme-color"]';
const DIM_COLOR = '#0b1220';

/**
 * Applies the night driving theme to the page while the drive screen is shown and
 * returns a function that restores the light theme. Nothing outside the drive screen is affected.
 */
export function applyDriveTheme(setting: DriveTheme): () => void {
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const root = document.documentElement;
  const meta = document.querySelector<HTMLMetaElement>(META_SELECTOR);
  const lightColor = meta?.content ?? null;

  const update = (): void => {
    const theme = resolveDriveTheme(setting, query?.matches ?? false);
    if (theme === 'dim') root.dataset.theme = 'dim';
    else delete root.dataset.theme;
    if (meta && lightColor) meta.content = theme === 'dim' ? DIM_COLOR : lightColor;
  };
  update();
  query?.addEventListener('change', update);

  return () => {
    query?.removeEventListener('change', update);
    delete root.dataset.theme;
    if (meta && lightColor) meta.content = lightColor;
  };
}
