import { describe, expect, it } from 'vitest';
import { PhoneUseDetector } from './phoneUse';

/** Detector results at roughly 6 Hz (every 5th frame at 30 fps). */
function feed(d: PhoneUseDetector, from: number, to: number, detected: boolean): boolean {
  let active = false;
  for (let t = from; t <= to; t += 167) active = d.update(t, detected);
  return active;
}

describe('PhoneUseDetector', () => {
  it('stays inactive without detections', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 10_000, false)).toBe(false);
  });

  it('activates after 1.5 s of continuous detection', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 1000, true)).toBe(false);
    expect(feed(d, 1167, 2000, true)).toBe(true);
  });

  it('ignores null results (detector not run)', () => {
    const d = new PhoneUseDetector();
    for (let t = 0; t < 3000; t += 33) d.update(t, null);
    expect(d.detectedMs(3000)).toBe(0);
  });

  it('does not activate on a brief false positive', () => {
    const d = new PhoneUseDetector();
    feed(d, 0, 500, true);
    expect(feed(d, 667, 6000, false)).toBe(false);
  });

  it('accumulates intermittent detections inside the window', () => {
    const d = new PhoneUseDetector();
    let active = false;
    // Alternate detected / not detected: roughly half of the time is positive.
    for (let t = 0, i = 0; t < 6000; t += 167, i += 1) active = d.update(t, i % 3 !== 0);
    expect(active).toBe(true);
  });

  it('releases after the phone has been absent', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 2500, true)).toBe(true);
    expect(feed(d, 2667, 3500, false)).toBe(true);
    expect(feed(d, 3667, 5000, false)).toBe(false);
  });

  it('scales the requirement for sensitivity', () => {
    const strict = new PhoneUseDetector(1050);
    expect(feed(strict, 0, 1400, true)).toBe(true);
    const lax = new PhoneUseDetector(2100);
    expect(feed(lax, 0, 1900, true)).toBe(false);
  });
});
