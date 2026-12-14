import { describe, expect, it } from 'vitest';
import { resolveDriveTheme } from './driveTheme';

describe('resolveDriveTheme', () => {
  it('follows the system setting in auto mode', () => {
    expect(resolveDriveTheme('auto', true)).toBe('dim');
    expect(resolveDriveTheme('auto', false)).toBe('light');
  });

  it('ignores the system setting when a theme is chosen', () => {
    expect(resolveDriveTheme('light', true)).toBe('light');
    expect(resolveDriveTheme('dim', false)).toBe('dim');
  });
});
