import { describe, expect, it } from 'vitest';
import { LOOK_PHONE } from './config';
import { readLookAtPhone, screenCaseAvailable } from './lookAtPhone';
import type { Baseline, FaceMetrics } from './types';

const FRONTAL: Baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 0, yaw: 2, gazeH: 0.02, gazeV: 0 };
const OFF_AXIS: Baseline = { ...FRONTAL, yaw: -25, pitch: 3, gazeH: 0.3 };

function face(overrides: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.3,
    earLeft: 0.3,
    earRight: 0.3,
    mar: 0.1,
    jawOpen: 0.05,
    yaw: 0,
    pitch: 0,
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

const read = (f: FaceMetrics | null, baseline: Baseline, extra: { eyesClosed?: boolean; phoneActive?: boolean } = {}) =>
  readLookAtPhone({ face: f, baseline, eyesClosed: extra.eyesClosed ?? false, phoneActive: extra.phoneActive ?? false });

describe('screen case availability', () => {
  it('needs a baseline off the camera axis', () => {
    expect(screenCaseAvailable(FRONTAL)).toBe(false);
    expect(screenCaseAvailable({ ...FRONTAL, yaw: 15 })).toBe(true);
    expect(screenCaseAvailable({ ...FRONTAL, yaw: -14.9 })).toBe(false);
    expect(screenCaseAvailable({ ...FRONTAL, gazeV: -0.25 })).toBe(true);
    expect(screenCaseAvailable({ ...FRONTAL, gazeH: 0.24 })).toBe(false);
  });
});

describe('looking at the mounted screen', () => {
  it('is detected when the face and eyes point at the camera and the road view is off-axis', () => {
    const r = read(face({ yaw: 4, pitch: -6, gazeH: 0.05, gazeV: -0.05 }), OFF_AXIS);
    expect(r.state).toBe('screen');
    expect(r.screenAvailable).toBe(true);
  });

  it('is not detected while looking at the road from the off-axis position', () => {
    expect(read(face({ yaw: -25, pitch: 3, gazeH: 0.3 }), OFF_AXIS).state).toBe('no');
  });

  it('needs the head nearly frontal', () => {
    expect(read(face({ yaw: 13 }), OFF_AXIS).state).toBe('no');
    expect(read(face({ pitch: 16 }), OFF_AXIS).state).toBe('no');
  });

  it('needs the eyes centred', () => {
    expect(read(face({ gazeH: 0.25 }), OFF_AXIS).state).toBe('no');
    expect(read(face({ gazeV: -0.19 }), OFF_AXIS).state).toBe('screen');
  });

  it('is disabled when the baseline is near frontal', () => {
    const r = read(face(), FRONTAL);
    expect(r.state).toBe('no');
    expect(r.screenAvailable).toBe(false);
  });

  it('is not reported with closed eyes', () => {
    expect(read(face(), OFF_AXIS, { eyesClosed: true }).state).toBe('no');
  });
});

describe('looking down at a phone in the lap', () => {
  it('is detected from the gaze below the road baseline', () => {
    expect(read(face({ gazeV: -0.4 }), FRONTAL).state).toBe('lap');
    expect(read(face({ gazeV: -0.3 }), FRONTAL).state).toBe('no');
  });

  it('measures the gaze against the baseline, not the camera axis', () => {
    const base: Baseline = { ...FRONTAL, gazeV: 0.1 };
    expect(read(face({ gazeV: -0.2 }), base).state).toBe('no');
    expect(read(face({ gazeV: -0.26 }), base).state).toBe('lap');
  });

  it('accepts a head tipped down (negative pitch) together with a smaller gaze drop', () => {
    expect(read(face({ pitch: -24, gazeV: -0.2 }), FRONTAL).state).toBe('lap');
    expect(read(face({ pitch: 24, gazeV: -0.2 }), FRONTAL).state).toBe('no');
  });

  it('does not take a head pitch alone', () => {
    expect(read(face({ pitch: 30 }), FRONTAL).state).toBe('no');
    expect(read(face({ pitch: -30, gazeV: 0.1 }), FRONTAL).state).toBe('no');
  });

  it('is not reported with closed eyes', () => {
    expect(read(face({ gazeV: -0.6 }), FRONTAL, { eyesClosed: true }).state).toBe('no');
  });

  it('counts a detected phone with a modest downward gaze', () => {
    const f = face({ gazeV: -(LOOK_PHONE.supportGazeDown + 0.01) });
    expect(read(f, FRONTAL).state).toBe('no');
    const r = read(f, FRONTAL, { phoneActive: true });
    expect(r.state).toBe('lap');
    expect(r.phoneGazeDown).toBe(true);
  });

  it('reports nothing without a face', () => {
    expect(read(null, OFF_AXIS)).toMatchObject({ state: 'no', gazeDownDelta: 0, phoneGazeDown: false });
  });
});
