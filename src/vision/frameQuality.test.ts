import { describe, expect, it } from 'vitest';
import { isBlocked, isLowLight, luminanceStats } from './frameQuality';

function solid(r: number, g: number, b: number, pixels = 64): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels; i += 1) {
    data.set([r, g, b, 255], i * 4);
  }
  return data;
}

describe('luminanceStats', () => {
  it('returns zeros for empty data', () => {
    expect(luminanceStats(new Uint8ClampedArray(0))).toEqual({ mean: 0, stdDev: 0 });
  });

  it('computes mean and zero deviation for a uniform frame', () => {
    const stats = luminanceStats(solid(100, 100, 100));
    expect(stats.mean).toBeCloseTo(100, 3);
    expect(stats.stdDev).toBeCloseTo(0, 3);
  });

  it('computes deviation for a half black, half white frame', () => {
    const data = new Uint8ClampedArray(8 * 4);
    for (let i = 0; i < 8; i += 1) {
      const v = i < 4 ? 0 : 255;
      data.set([v, v, v, 255], i * 4);
    }
    const stats = luminanceStats(data);
    expect(stats.mean).toBeCloseTo(127.5, 2);
    expect(stats.stdDev).toBeCloseTo(127.5, 2);
  });

  it('weights green more heavily than blue', () => {
    expect(luminanceStats(solid(0, 255, 0)).mean).toBeGreaterThan(luminanceStats(solid(0, 0, 255)).mean);
  });
});

describe('frame classification', () => {
  it('flags dark scenes as low light', () => {
    expect(isLowLight({ mean: 20, stdDev: 30 })).toBe(true);
    expect(isLowLight({ mean: 120, stdDev: 30 })).toBe(false);
  });

  it('flags dark uniform frames as blocked', () => {
    expect(isBlocked({ mean: 8, stdDev: 1 })).toBe(true);
  });

  it('does not flag a dark but detailed scene as blocked', () => {
    expect(isBlocked({ mean: 20, stdDev: 25 })).toBe(false);
  });

  it('does not flag a bright uniform wall as blocked', () => {
    expect(isBlocked({ mean: 200, stdDev: 2 })).toBe(false);
  });
});
