import { describe, expect, it } from 'vitest';
import { Perclos } from './perclos';

describe('Perclos', () => {
  it('is zero with no data', () => {
    expect(new Perclos().value()).toBe(0);
  });

  it('weights by elapsed time, not frame count', () => {
    const p = new Perclos(60_000);
    p.add(0, false);
    // One long closed interval followed by many short open frames.
    p.add(3000, true);
    for (let t = 3010; t <= 6000; t += 10) p.add(t, false);
    expect(p.value()).toBeCloseTo(3000 / 6000, 2);
  });

  it('is independent of frame rate', () => {
    const slow = new Perclos();
    const fast = new Perclos();
    for (let t = 0; t <= 20_000; t += 100) slow.add(t, t % 2000 < 500 && t > 0);
    for (let t = 0; t <= 20_000; t += 10) fast.add(t, t % 2000 < 500 && t > 0);
    expect(Math.abs(slow.value() - fast.value())).toBeLessThan(0.05);
  });

  it('drops data older than the window', () => {
    const p = new Perclos(10_000);
    p.add(0, true);
    for (let t = 100; t <= 10_000; t += 100) p.add(t, true);
    expect(p.value()).toBe(1);
    for (let t = 10_100; t <= 30_000; t += 100) p.add(t, false);
    expect(p.value()).toBe(0);
    expect(p.coverageMs()).toBeLessThanOrEqual(10_000);
  });

  it('trims partially expired segments proportionally', () => {
    const p = new Perclos(10_000);
    p.add(0, false);
    p.add(10_000, true);
    p.add(15_000, false);
    // The closed interval 0-10000 is clipped to 5000-10000 by the 10 s window.
    expect(p.coverageMs()).toBeCloseTo(10_000, 5);
    expect(p.value()).toBeCloseTo(0.5, 5);
  });

  it('ignores non-advancing timestamps', () => {
    const p = new Perclos();
    p.add(100, true);
    p.add(100, true);
    p.add(50, true);
    expect(p.value()).toBe(0);
  });

  it('reset clears state', () => {
    const p = new Perclos();
    p.add(0, true);
    p.add(1000, true);
    p.reset();
    expect(p.value()).toBe(0);
    expect(p.coverageMs()).toBe(0);
  });
});
