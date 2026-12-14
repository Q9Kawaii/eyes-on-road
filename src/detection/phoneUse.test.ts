import { describe, expect, it } from 'vitest';
import { PhoneUseDetector } from './phoneUse';

/** Detector results every 700 ms, the cadence of the phone check. */
function feed(d: PhoneUseDetector, from: number, to: number, detected: boolean): boolean {
  let active = false;
  for (let t = from; t <= to; t += 700) active = d.update(t, detected);
  return active;
}

describe('PhoneUseDetector', () => {
  it('stays inactive without detections', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 10_000, false)).toBe(false);
  });

  it('activates after 2.5 s of continuous detection', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 1400, true)).toBe(false);
    expect(feed(d, 2100, 3500, true)).toBe(true);
  });

  it('ignores null results (detector not run)', () => {
    const d = new PhoneUseDetector();
    for (let t = 0; t < 3000; t += 33) d.update(t, null);
    expect(d.detectedMs(3000)).toBe(0);
  });

  it('does not activate on a brief false positive', () => {
    const d = new PhoneUseDetector();
    feed(d, 0, 700, true);
    expect(feed(d, 1400, 8000, false)).toBe(false);
  });

  it('accumulates intermittent detections inside the window', () => {
    const d = new PhoneUseDetector();
    let active = false;
    // Alternate detected / not detected: roughly half of the time is positive.
    for (let t = 0, i = 0; t < 12_000; t += 700, i += 1) active = d.update(t, i % 3 !== 0);
    expect(active).toBe(true);
  });

  it('releases after the phone has been absent', () => {
    const d = new PhoneUseDetector();
    expect(feed(d, 0, 3500, true)).toBe(true);
    expect(feed(d, 4200, 4900, false)).toBe(true);
    expect(feed(d, 5600, 8000, false)).toBe(false);
  });

  it('scales the requirement for sensitivity', () => {
    const strict = new PhoneUseDetector(1750);
    expect(feed(strict, 0, 2100, true)).toBe(true);
    const lax = new PhoneUseDetector(3500);
    expect(feed(lax, 0, 2800, true)).toBe(false);
  });
});
