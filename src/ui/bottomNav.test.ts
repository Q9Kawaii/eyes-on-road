import { describe, expect, it } from 'vitest';
import { activeNavRoute, showsBottomNav } from './bottomNav';

describe('bottom navigation', () => {
  it('is shown on every signed-in screen except drive and calibrate', () => {
    for (const name of ['home', 'setup', 'live', 'history', 'trip', 'summary', 'settings'] as const) {
      expect(showsBottomNav(name)).toBe(true);
    }
    for (const name of ['drive', 'calibrate', 'account', 'consent'] as const) {
      expect(showsBottomNav(name)).toBe(false);
    }
  });

  it('highlights the matching item, including trip details under history', () => {
    expect(activeNavRoute('live')).toBe('live');
    expect(activeNavRoute('history')).toBe('history');
    expect(activeNavRoute('trip')).toBe('history');
    expect(activeNavRoute('settings')).toBe('settings');
    expect(activeNavRoute('home')).toBeNull();
  });
});
