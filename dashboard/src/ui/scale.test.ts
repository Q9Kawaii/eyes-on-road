import { describe, expect, it } from 'vitest';
import { formatNumber, linear, niceMax, ticks } from './scale';

describe('niceMax', () => {
  it('rounds up to 1, 2, 5 or 10 times a power of ten', () => {
    expect([0.3, 1, 1.4, 3, 7, 12, 480].map(niceMax)).toEqual([0.5, 1, 2, 5, 10, 20, 500]);
  });

  it('returns 1 for empty or invalid input', () => {
    expect([0, -4, Number.NaN].map(niceMax)).toEqual([1, 1, 1]);
  });
});

describe('ticks and linear', () => {
  it('produces inclusive ticks', () => {
    expect(ticks(10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('maps values and tolerates a flat domain', () => {
    expect(linear(0, 10, 100, 0)(5)).toBe(50);
    expect(linear(3, 3, 7, 9)(3)).toBe(7);
  });
});

describe('formatNumber', () => {
  it('limits precision by magnitude', () => {
    expect([0.5, 1.25, 12.34, 250.6].map(formatNumber)).toEqual(['0.5', '1.25', '12.3', '251']);
  });
});
