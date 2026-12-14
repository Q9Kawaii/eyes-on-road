import { describe, expect, it } from 'vitest';
import { clamp01, formatSeconds, LightLatch } from './widgets';

describe('LightLatch', () => {
  it('keeps a building light for the hold time after the condition ends', () => {
    const latch = new LightLatch(400);
    expect(latch.apply(0, 'building')).toBe('building');
    expect(latch.apply(100, 'ok')).toBe('building');
    expect(latch.apply(399, 'ok')).toBe('building');
    expect(latch.apply(401, 'ok')).toBe('ok');
  });

  it('upgrades to triggered and holds that instead', () => {
    const latch = new LightLatch(400);
    latch.apply(0, 'building');
    expect(latch.apply(50, 'triggered')).toBe('triggered');
    expect(latch.apply(300, 'building')).toBe('triggered');
    expect(latch.apply(449, 'ok')).toBe('triggered');
    expect(latch.apply(1000, 'ok')).toBe('ok');
  });

  it('does not hold ok or idle', () => {
    const latch = new LightLatch(400);
    expect(latch.apply(0, 'ok')).toBe('ok');
    expect(latch.apply(10, 'idle')).toBe('idle');
  });

  it('clears on reset', () => {
    const latch = new LightLatch(400);
    latch.apply(0, 'triggered');
    latch.reset();
    expect(latch.apply(10, 'ok')).toBe('ok');
  });
});

describe('helpers', () => {
  it('clamps to the unit range', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(3)).toBe(1);
  });

  it('formats seconds with one decimal', () => {
    expect(formatSeconds(1250)).toBe('1.3 s');
  });
});
