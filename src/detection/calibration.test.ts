import { describe, expect, it } from 'vitest';
import { Calibrator, computeBaseline, median } from './calibration';
import type { FaceMetrics } from './types';

function face(overrides: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.3,
    earLeft: 0.3,
    earRight: 0.3,
    mar: 0.05,
    jawOpen: 0.02,
    yaw: 2,
    pitch: -3,
    roll: 0,
    gazeOff: 0,
    gazeH: 0,
    gazeV: 0,
    interOcularPx: 120,
    blinkLeft: 0.05,
    blinkRight: 0.05,
    blink: 0.05,
    ...overrides,
  };
}

describe('median', () => {
  it('handles odd, even and empty inputs', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe('computeBaseline', () => {
  it('returns medians of each metric', () => {
    const faces = Array.from({ length: 100 }, () => face());
    const result = computeBaseline(faces, 100);
    expect(result).toEqual({ ok: true, baseline: { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.05, pitch: -3, yaw: 2, gazeH: 0, gazeV: 0 } });
  });

  it('ignores blink and outlier frames', () => {
    const faces = [
      ...Array.from({ length: 90 }, () => face()),
      ...Array.from({ length: 10 }, () => face({ ear: 0.05, pitch: 40, blink: 0.9 })),
    ];
    const result = computeBaseline(faces, 100);
    expect(result.ok && result.baseline.earOpen).toBeCloseTo(0.3, 5);
    expect(result.ok && result.baseline.blinkOpen).toBeCloseTo(0.05, 5);
    expect(result.ok && result.baseline.pitch).toBeCloseTo(-3, 5);
  });

  it('rejects when the face is missing for more than 30 percent of samples', () => {
    const faces = Array.from({ length: 69 }, () => face());
    expect(computeBaseline(faces, 100)).toEqual({ ok: false, reason: 'FACE_MISSING' });
  });

  it('accepts exactly 30 percent missing', () => {
    const faces = Array.from({ length: 70 }, () => face());
    expect(computeBaseline(faces, 100).ok).toBe(true);
  });

  it('stores the median gaze direction as the baseline gaze', () => {
    const faces = Array.from({ length: 100 }, () => face({ gazeH: 0.4, gazeV: -0.1 }));
    const result = computeBaseline(faces, 100);
    expect(result.ok && result.baseline.gazeH).toBeCloseTo(0.4, 5);
    expect(result.ok && result.baseline.gazeV).toBeCloseTo(-0.1, 5);
  });

  it('rejects a phone mounted too far to the side', () => {
    expect(computeBaseline(Array.from({ length: 100 }, () => face({ yaw: 50 })), 100)).toEqual({ ok: false, reason: 'ANGLE_TOO_WIDE' });
    expect(computeBaseline(Array.from({ length: 100 }, () => face({ yaw: -46 })), 100)).toEqual({ ok: false, reason: 'ANGLE_TOO_WIDE' });
    expect(computeBaseline(Array.from({ length: 100 }, () => face({ yaw: 45 })), 100).ok).toBe(true);
  });

  it('rejects too few samples', () => {
    expect(computeBaseline([face()], 5)).toEqual({ ok: false, reason: 'TOO_FEW_SAMPLES' });
  });

  it('rejects when eyes were not open', () => {
    const faces = Array.from({ length: 60 }, () => face({ ear: 0.08 }));
    expect(computeBaseline(faces, 60)).toEqual({ ok: false, reason: 'EYES_NOT_OPEN' });
  });
});

describe('Calibrator', () => {
  it('tracks progress over the configured duration', () => {
    const calibrator = new Calibrator(10_000);
    expect(calibrator.progress(0)).toBe(0);
    calibrator.add(1000, face());
    expect(calibrator.progress(6000)).toBeCloseTo(0.5, 5);
    expect(calibrator.isComplete(11_000)).toBe(true);
  });

  it('produces a baseline from collected frames', () => {
    const calibrator = new Calibrator(10_000);
    for (let i = 0; i < 100; i += 1) {
      calibrator.add(i * 100, i % 10 === 0 ? null : face());
    }
    const result = calibrator.result();
    expect(result.ok).toBe(true);
  });

  it('fails when the face is mostly absent', () => {
    const calibrator = new Calibrator(10_000);
    for (let i = 0; i < 100; i += 1) {
      calibrator.add(i * 100, i % 2 === 0 ? null : face());
    }
    expect(calibrator.result()).toEqual({ ok: false, reason: 'FACE_MISSING' });
  });
});
