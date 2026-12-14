import { describe, expect, it } from 'vitest';
import { blinkLimit, readEyes } from './eyes';
import type { Baseline, FaceMetrics } from './types';

const BASE: Baseline = { earOpen: 0.266, blinkOpen: 0.1, marRest: 0.1, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 };

function face(o: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.266,
    earLeft: 0.266,
    earRight: 0.266,
    mar: 0.1,
    jawOpen: 0.05,
    yaw: 0,
    pitch: 0,
    roll: 0,
    gazeOff: 0,
    gazeH: 0,
    gazeV: 0,
    interOcularPx: 120,
    blinkLeft: 0.1,
    blinkRight: 0.1,
    blink: 0.1,
    ...o,
  };
}

describe('eyes closed decision', () => {
  it('needs the blink score above max(0.5, blinkOpen + 0.3)', () => {
    expect(blinkLimit(BASE)).toBe(0.5);
    expect(blinkLimit({ ...BASE, blinkOpen: 0.3 })).toBeCloseTo(0.6, 10);
  });

  it('closes on blink plus a lowered EAR', () => {
    expect(readEyes(face({ ear: 0.2, blink: 0.6 }), BASE)).toMatchObject({ closed: true, by: 'blink' });
    expect(readEyes(face({ ear: 0.24, blink: 0.9 }), BASE).closed).toBe(false);
    expect(readEyes(face({ ear: 0.2, blink: 0.45 }), BASE).closed).toBe(false);
  });

  it('closes on a very low EAR alone, so missing blendshapes still work', () => {
    expect(readEyes(face({ ear: 0.12, blink: 0 }), BASE)).toMatchObject({ closed: true, by: 'ear' });
    expect(readEyes(face({ ear: 0.15 }), BASE).closed).toBe(false);
  });

  it('does not close on lowered lids while the eyes point down', () => {
    const stare = face({ ear: 0.18, blink: 0.2, gazeV: -0.6 });
    expect(readEyes(stare, BASE).closed).toBe(false);
    expect(readEyes(face({ ear: 0.12, blink: 0.2, gazeV: -0.6 }), BASE).closed).toBe(false);
    expect(readEyes(face({ ear: 0.12, blink: 0.8, gazeV: -0.6 }), BASE)).toMatchObject({ closed: true, by: 'blink' });
  });

  it('measures the downward gaze against the baseline', () => {
    const base = { ...BASE, gazeV: -0.4 };
    expect(readEyes(face({ ear: 0.12, gazeV: -0.45 }), base).closed).toBe(true);
  });

  it('is open without a face', () => {
    expect(readEyes(null, BASE).closed).toBe(false);
  });
});
