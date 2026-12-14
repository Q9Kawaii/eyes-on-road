import { describe, expect, it } from 'vitest';
import { SampleRing } from './sampleRing';

function collect(ring: SampleRing, now: number, span: number): [number, number][] {
  const out: [number, number][] = [];
  ring.forEachSince(now, span, (t, v) => out.push([t, Math.round(v * 100) / 100]));
  return out;
}

describe('SampleRing', () => {
  it('returns samples oldest first', () => {
    const ring = new SampleRing(8);
    ring.push(1, 0.1);
    ring.push(2, 0.2);
    ring.push(3, 0.3);
    expect(collect(ring, 3, 10)).toEqual([[1, 0.1], [2, 0.2], [3, 0.3]]);
  });

  it('overwrites the oldest samples when full', () => {
    const ring = new SampleRing(3);
    for (let i = 1; i <= 5; i += 1) ring.push(i, i / 10);
    expect(ring.size).toBe(3);
    expect(collect(ring, 5, 10)).toEqual([[3, 0.3], [4, 0.4], [5, 0.5]]);
  });

  it('limits the result to the requested span', () => {
    const ring = new SampleRing(8);
    for (let i = 0; i < 6; i += 1) ring.push(i * 1000, i);
    expect(collect(ring, 5000, 2000).map(([t]) => t)).toEqual([3000, 4000, 5000]);
  });

  it('finds the minimum so a short dip is never hidden', () => {
    const ring = new SampleRing(16);
    ring.push(0, 0.3);
    ring.push(33, 0.05);
    ring.push(66, 0.3);
    expect(ring.minSince(66, 1000)).toBeCloseTo(0.05);
    expect(new SampleRing(4).minSince(0, 1000)).toBeNull();
  });

  it('can be cleared', () => {
    const ring = new SampleRing(4);
    ring.push(1, 1);
    ring.clear();
    expect(ring.size).toBe(0);
    expect(collect(ring, 1, 10)).toEqual([]);
  });
});
