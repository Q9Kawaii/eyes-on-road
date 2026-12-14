import { describe, expect, it } from 'vitest';
import { describeLastChange } from './alertSettings';

const now = new Date('2026-05-10T12:00:00Z');

describe('describeLastChange', () => {
  it('says the defaults apply when no row exists', () => {
    expect(describeLastChange({ explicit: false, updatedAt: null }, null, now)).toBe('Not changed yet. The default settings apply.');
  });

  it('names the author and the time', () => {
    expect(describeLastChange({ explicit: true, updatedAt: '2026-05-07T12:00:00Z' }, 'Mia Chen', now)).toBe('Last changed 3 days ago by Mia Chen.');
  });

  it('copes with an unknown author', () => {
    expect(describeLastChange({ explicit: true, updatedAt: '2026-05-10T11:30:00Z' }, null, now)).toBe('Last changed 30 minutes ago.');
  });
});
