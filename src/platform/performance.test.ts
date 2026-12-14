import { describe, expect, it, vi } from 'vitest';
import { AdaptiveQuality, QUALITY_PROFILES, RECOVERY_MS } from './performance';

function feed(q: AdaptiveQuality, from: number, to: number, ms: number): number {
  let t = from;
  for (; t <= to; t += 33) q.report(ms, t);
  return t;
}

describe('AdaptiveQuality', () => {
  it('analyses at most 15 frames a second at full quality and 10 when reduced', () => {
    expect(QUALITY_PROFILES.map((p) => p.fps)).toEqual([15, 10]);
    for (const profile of QUALITY_PROFILES) expect(profile.cameraFps).toBeLessThanOrEqual(30);
  });

  it('stays at full quality while frames are fast', () => {
    const onChange = vi.fn();
    const q = new AdaptiveQuality(onChange);
    feed(q, 0, 10_000, 20);
    expect(onChange).not.toHaveBeenCalled();
    expect(q.profile.label).toBe('full');
  });

  it('steps down when average processing exceeds 50 ms over 3 s', () => {
    const onChange = vi.fn();
    const q = new AdaptiveQuality(onChange);
    feed(q, 0, 2000, 80);
    expect(onChange).not.toHaveBeenCalled();
    feed(q, 2033, 4000, 80);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(q.profile).toMatchObject({ label: 'reduced', fps: 10 });
  });

  it('steps down on low battery that is not charging', () => {
    const onChange = vi.fn();
    const q = new AdaptiveQuality(onChange);
    q.setBattery({ level: 0.15, charging: false }, 0);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('ignores low battery while charging', () => {
    const onChange = vi.fn();
    const q = new AdaptiveQuality(onChange);
    q.setBattery({ level: 0.1, charging: true }, 0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('steps back up after sustained healthy operation', () => {
    const onChange = vi.fn();
    const q = new AdaptiveQuality(onChange);
    let t = feed(q, 0, 4000, 80);
    expect(q.profile.label).toBe('reduced');
    t = feed(q, t, t + RECOVERY_MS + 5000, 15);
    expect(q.profile.label).toBe('full');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('does not step up while the battery is low', () => {
    const q = new AdaptiveQuality(() => undefined);
    q.setBattery({ level: 0.1, charging: false }, 0);
    feed(q, 0, RECOVERY_MS * 2, 10);
    expect(q.profile.label).toBe('reduced');
  });
});
