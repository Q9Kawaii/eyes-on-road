import { describe, expect, it } from 'vitest';
import { DetectionEngine, type EngineUpdate } from './engine';
import type { Baseline, DetectionEvent, DetectionEventType, FaceMetrics, FrameLight, Sensitivity } from './types';

const BASELINE: Baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 };
const STEP = 33;
const BRIGHT: FrameLight = { mean: 120, stdDev: 40 };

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

interface RunExtra {
  /** Detector result applied on every 5th frame; other frames pass null. */
  phone?: boolean;
  /** Luminance sample applied on every 10th frame; other frames pass null. */
  light?: FrameLight;
}

interface Harness {
  engine: DetectionEngine;
  t: number;
  started: DetectionEvent[];
  ended: DetectionEvent[];
  frame: number;
  run: (ms: number, f: FaceMetrics | null, extra?: RunExtra) => void;
}

function harness(sensitivity: Sensitivity = 'medium', baseline: Baseline = BASELINE): Harness {
  let n = 0;
  const engine = new DetectionEngine({
    tripId: 'trip-1',
    baseline,
    sensitivity,
    epochOffsetMs: Date.UTC(2026, 0, 1),
    createId: () => `id-${(n += 1)}`,
  });
  const h: Harness = {
    engine,
    t: 0,
    started: [],
    ended: [],
    frame: 0,
    run(ms, f, extra = {}) {
      const end = h.t + ms;
      while (h.t < end) {
        h.t += STEP;
        h.frame += 1;
        const phone = extra.phone !== undefined && h.frame % 5 === 0 ? extra.phone : null;
        const light = h.frame % 10 === 0 ? (extra.light ?? BRIGHT) : null;
        const update: EngineUpdate = engine.update({ t: h.t, face: f, phoneDetected: phone, light });
        h.started.push(...update.started);
        h.ended.push(...update.ended);
      }
    },
  };
  // Warm up with an open face so timers start from a known state.
  h.run(500, face());
  return h;
}

const types = (events: readonly DetectionEvent[]): DetectionEventType[] => events.map((e) => e.type);
const count = (events: readonly DetectionEvent[], type: DetectionEventType): number =>
  events.filter((e) => e.type === type).length;

describe('eyes closed, blinks and microsleep', () => {
  it('treats short closures as blinks, not events', () => {
    const h = harness();
    for (let i = 0; i < 5; i += 1) {
      h.run(200, face({ ear: 0.1 }));
      h.run(1500, face());
    }
    expect(h.started).toHaveLength(0);
    h.run(8000, face());
    expect(h.engine.getStatus().blinkRate).toBeGreaterThan(0);
  });

  it('fires EYES_CLOSED at 1.8 s with level 2 and finalises duration', () => {
    const h = harness();
    h.run(1700, face({ ear: 0.1 }));
    expect(h.started).toHaveLength(0);
    h.run(300, face({ ear: 0.1 }));
    expect(types(h.started)).toEqual(['EYES_CLOSED']);
    expect(h.started[0]?.level).toBe(2);
    expect(h.started[0]?.durationMs).toBe(0);
    h.run(500, face());
    const ended = h.ended.find((e) => e.type === 'EYES_CLOSED');
    expect(ended?.id).toBe(h.started[0]?.id);
    expect(ended?.durationMs).toBeGreaterThan(1800);
    expect(ended?.durationMs).toBeLessThan(2500);
  });

  it('converts to MICROSLEEP (level 3) at 2.5 s', () => {
    const h = harness();
    h.run(2700, face({ ear: 0.1 }));
    expect(types(h.started)).toEqual(['EYES_CLOSED', 'MICROSLEEP']);
    expect(h.started[1]?.level).toBe(3);
    expect(types(h.ended)).toEqual(['EYES_CLOSED']);
    h.run(300, face());
    expect(types(h.ended)).toEqual(['EYES_CLOSED', 'MICROSLEEP']);
    expect(h.ended[1]?.durationMs).toBeGreaterThan(2500);
  });

  it('ignores a single noisy open frame during a closure', () => {
    const h = harness();
    h.run(1000, face({ ear: 0.1 }));
    h.run(STEP, face());
    h.run(1000, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
  });

  it('applies the absolute EAR floor', () => {
    const engine = new DetectionEngine({
      tripId: 't',
      baseline: { ...BASELINE, earOpen: 0.16 },
      epochOffsetMs: 0,
      createId: () => 'id',
    });
    // 0.16 * 0.75 = 0.12 sits at the floor; an EAR of 0.125 is still open.
    let started = 0;
    for (let t = 33; t < 4000; t += 33) {
      started += engine.update({ t, face: face({ ear: 0.125 }), phoneDetected: null, light: null }).started.length;
    }
    expect(started).toBe(0);
  });
});

describe('sensitivity', () => {
  it('delays events at low sensitivity', () => {
    const h = harness('low');
    h.run(2400, face({ ear: 0.1 }));
    expect(h.started).toHaveLength(0);
    h.run(300, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
  });

  it('fires earlier at high sensitivity', () => {
    const h = harness('high');
    h.run(1300, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
  });

  it('can be changed at runtime', () => {
    const h = harness('low');
    h.engine.setSensitivity('high');
    h.run(1300, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
  });
});

describe('PERCLOS fatigue', () => {
  function pattern(h: Harness, closedMs: number, openMs: number, cycles: number): void {
    for (let i = 0; i < cycles; i += 1) {
      h.run(closedMs, face({ ear: 0.1 }));
      h.run(openMs, face());
    }
  }

  it('does not trigger on normal blinking', () => {
    const h = harness();
    pattern(h, 200, 3000, 20);
    expect(count(h.started, 'FATIGUE')).toBe(0);
  });

  it('triggers level 1 at PERCLOS >= 0.20 after a full minute of data', () => {
    const h = harness();
    pattern(h, 450, 1550, 35);
    const fatigue = h.started.filter((e) => e.type === 'FATIGUE');
    expect(fatigue).toHaveLength(1);
    expect(fatigue[0]?.level).toBe(1);
  });

  it('escalates to level 2 at PERCLOS >= 0.30', () => {
    const h = harness();
    pattern(h, 450, 1550, 35);
    pattern(h, 700, 1300, 40);
    const levels = h.started.filter((e) => e.type === 'FATIGUE').map((e) => e.level);
    expect(levels).toEqual([1, 2]);
    expect(h.ended.some((e) => e.type === 'FATIGUE' && e.level === 1)).toBe(true);
  });

  it('does not trigger before warm-up data exists', () => {
    const h = harness();
    pattern(h, 900, 600, 30);
    expect(count(h.started, 'FATIGUE')).toBe(0);
  });
});

describe('yawns', () => {
  const yawn = (h: Harness): void => {
    h.run(1800, face({ mar: 0.8 }));
    h.run(2000, face());
  };

  it('fires a level 0 YAWN after 1.5 s of wide mouth', () => {
    const h = harness();
    h.run(1300, face({ mar: 0.8 }));
    expect(count(h.started, 'YAWN')).toBe(0);
    h.run(400, face({ mar: 0.8 }));
    expect(h.started[0]?.type).toBe('YAWN');
    expect(h.started[0]?.level).toBe(0);
  });

  it('also uses the jawOpen blendshape', () => {
    const h = harness();
    h.run(1800, face({ jawOpen: 0.8 }));
    expect(count(h.started, 'YAWN')).toBe(1);
  });

  it('ignores a short mouth opening such as speech', () => {
    const h = harness();
    h.run(800, face({ mar: 0.8 }));
    h.run(800, face());
    h.run(800, face({ mar: 0.8 }));
    expect(count(h.started, 'YAWN')).toBe(0);
  });

  it('raises FATIGUE level 1 after three yawns in ten minutes', () => {
    const h = harness();
    yawn(h);
    h.run(3000, face());
    yawn(h);
    h.run(3000, face());
    expect(count(h.started, 'FATIGUE')).toBe(0);
    yawn(h);
    const fatigue = h.started.filter((e) => e.type === 'FATIGUE');
    expect(fatigue).toHaveLength(1);
    expect(fatigue[0]?.level).toBe(1);
    expect(fatigue[0]?.metrics.yawns).toBe(3);
    expect(h.ended.some((e) => e.id === fatigue[0]?.id)).toBe(true);
  });

  it('forgets yawns older than ten minutes', () => {
    const h = harness();
    yawn(h);
    h.run(3000, face());
    yawn(h);
    h.run(11 * 60_000, face());
    yawn(h);
    expect(count(h.started, 'FATIGUE')).toBe(0);
  });
});

describe('head nod', () => {
  const drowsy = (pitch: number) => face({ pitch, blink: 0.5, blinkLeft: 0.5, blinkRight: 0.5 });

  it('fires at 1.5 s with a pitch drop over 20 degrees and the eyes closing', () => {
    const h = harness();
    h.run(1300, drowsy(-25));
    expect(count(h.started, 'HEAD_NOD')).toBe(0);
    h.run(400, drowsy(-25));
    expect(h.started.at(-1)?.type).toBe('HEAD_NOD');
    expect(h.started.at(-1)?.level).toBe(2);
  });

  it('does not fire for a sustained head-down with the eyes open', () => {
    const h = harness();
    h.run(8000, face({ pitch: -25 }));
    expect(count(h.started, 'HEAD_NOD')).toBe(0);
  });

  it('counts only a drop (negative pitch), not a head tilted back', () => {
    const h = harness();
    h.run(3000, drowsy(25));
    expect(count(h.started, 'HEAD_NOD')).toBe(0);
  });

  it('fires for repeated quick drops and recoveries', () => {
    const h = harness();
    h.run(600, face({ pitch: -25 }));
    h.run(600, face());
    expect(count(h.started, 'HEAD_NOD')).toBe(0);
    h.run(600, face({ pitch: -25 }));
    h.run(300, face());
    expect(count(h.started, 'HEAD_NOD')).toBe(1);
    expect(count(h.ended, 'HEAD_NOD')).toBe(1);
  });

  it('is relative to the calibrated baseline', () => {
    const engine = new DetectionEngine({
      tripId: 't',
      baseline: { ...BASELINE, pitch: -25 },
      epochOffsetMs: 0,
      createId: () => 'id',
    });
    let started = 0;
    for (let t = 33; t < 3000; t += 33) {
      started += engine.update({ t, face: face({ pitch: -25 }), phoneDetected: null, light: null }).started.length;
    }
    expect(started).toBe(0);
  });

  it('ignores deviations under 20 degrees', () => {
    const h = harness();
    h.run(3000, face({ pitch: -17 }));
    expect(count(h.started, 'HEAD_NOD')).toBe(0);
  });
});

describe('look away', () => {
  it('fires level 1 at 3.5 s and escalates to level 2 at 6 s', () => {
    const h = harness();
    h.run(3300, face({ yaw: 40 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(0);
    h.run(400, face({ yaw: 40 }));
    expect(h.started.at(-1)?.level).toBe(1);
    h.run(2800, face({ yaw: 40 }));
    const levels = h.started.filter((e) => e.type === 'LOOK_AWAY').map((e) => e.level);
    expect(levels).toEqual([1, 2]);
    expect(h.ended.filter((e) => e.type === 'LOOK_AWAY')).toHaveLength(1);
  });

  it('triggers on gaze off the road', () => {
    const h = harness();
    h.run(3800, face({ gazeH: 0.8 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(1);
  });

  it('measures gaze relative to the calibrated gaze, so an off-axis mount does not alert', () => {
    const h = harness('medium', { ...BASELINE, gazeH: 0.6, gazeV: -0.2 });
    h.run(8000, face({ gazeH: 0.6, gazeV: -0.2, gazeOff: 0.6 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(0);
  });

  it('alerts when the eyes move away from the calibrated gaze', () => {
    const h = harness('medium', { ...BASELINE, gazeH: 0.6, gazeV: 0 });
    h.run(3800, face({ gazeH: -0.4, gazeV: 0 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(1);
  });

  it('works for negative yaw', () => {
    const h = harness();
    h.run(3800, face({ yaw: -40 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(1);
  });

  it('ignores yaw within 35 degrees', () => {
    const h = harness();
    h.run(8000, face({ yaw: 30 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(0);
  });
});

describe('phone use', () => {
  it('fires level 2 after sustained phone detection and ends when it leaves', () => {
    const h = harness();
    h.run(2000, face(), { phone: true });
    expect(count(h.started, 'PHONE_USE')).toBe(0);
    h.run(1500, face(), { phone: true });
    expect(h.started.at(-1)?.type).toBe('PHONE_USE');
    expect(h.started.at(-1)?.level).toBe(2);
    h.run(3000, face(), { phone: false });
    expect(count(h.ended, 'PHONE_USE')).toBe(1);
  });

  it('ignores frames where the detector did not run', () => {
    const h = harness();
    h.run(5000, face());
    expect(count(h.started, 'PHONE_USE')).toBe(0);
  });
});

describe('looking at the phone', () => {
  const OFF_AXIS: Baseline = { ...BASELINE, yaw: -25, gazeH: 0.3 };
  const road = face({ yaw: -25, gazeH: 0.3 });
  const atScreen = face({ yaw: 3, gazeH: 0.03 });

  it('fires LOOKING_AT_PHONE after 2.5 s of looking at the mounted screen, without LOOK_AWAY', () => {
    const h = harness('medium', OFF_AXIS);
    h.run(2000, road);
    h.run(2400, atScreen);
    expect(h.started).toHaveLength(0);
    h.run(400, atScreen);
    expect(types(h.started)).toEqual(['LOOKING_AT_PHONE']);
    expect(h.started[0]?.level).toBe(2);
    h.run(6000, atScreen);
    expect(count(h.started, 'LOOK_AWAY')).toBe(0);
    h.run(500, road);
    expect(h.ended.find((e) => e.type === 'LOOKING_AT_PHONE')?.durationMs).toBeGreaterThan(7000);
    expect(h.engine.getDebugState().lookPhone).toBe('no');
  });

  it('does nothing for a glance shorter than the limit', () => {
    const h = harness('medium', OFF_AXIS);
    h.run(1000, road);
    h.run(1000, atScreen);
    h.run(1000, road);
    expect(h.started).toHaveLength(0);
  });

  it('cannot tell the screen from the road when the baseline is near frontal, and says so', () => {
    const h = harness();
    h.run(5000, face({ yaw: 3, gazeH: 0.03 }));
    expect(h.started).toHaveLength(0);
    const d = h.engine.getDebugState();
    expect(d.lookPhoneScreenAvailable).toBe(false);
    expect(d.lookPhone).toBe('no');
  });

  it('fires for a phone in the lap from the downward gaze', () => {
    const h = harness();
    h.run(2600, face({ gazeV: -0.5, pitch: 10 }));
    expect(types(h.started)).toEqual(['LOOKING_AT_PHONE']);
    expect(h.engine.getDebugState().lookPhone).toBe('lap');
    expect(h.engine.getDebugState().gazeDownDelta).toBeLessThan(-0.35);
  });

  it('does not also report LOOK_AWAY for a long glance at the lap', () => {
    const h = harness();
    h.run(8000, face({ gazeV: -0.8 }));
    expect(count(h.started, 'LOOK_AWAY')).toBe(0);
    expect(count(h.started, 'LOOKING_AT_PHONE')).toBe(1);
  });

  it('still reports LOOK_AWAY for looking to the side', () => {
    const h = harness();
    h.run(4000, face({ yaw: 50 }));
    expect(types(h.started)).toEqual(['LOOK_AWAY']);
  });

  it('leaves closed eyes to EYES_CLOSED', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1, gazeV: -0.6, blink: 0.8, blinkLeft: 0.8, blinkRight: 0.8 }));
    expect(types(h.started)).toEqual(['EYES_CLOSED']);
  });

  it('includes a detected phone with a downward gaze in the indicator', () => {
    const h = harness();
    h.run(4000, face({ gazeV: -0.2 }), { phone: true });
    const d = h.engine.getDebugState();
    expect(d.phoneGazeDown).toBe(true);
    expect(d.lookPhone).toBe('lap');
  });

  it('keeps quiet for 8 s after an event ends', () => {
    const h = harness();
    h.run(2800, face({ gazeV: -0.6 }));
    h.run(500, face());
    h.run(3000, face({ gazeV: -0.6 }));
    expect(count(h.started, 'LOOKING_AT_PHONE')).toBe(1);
    h.run(8000, face());
    h.run(3000, face({ gazeV: -0.6 }));
    expect(count(h.started, 'LOOKING_AT_PHONE')).toBe(2);
  });
});

describe('NO_FACE and CAMERA_BLOCKED', () => {
  it('raises NO_FACE after 5 s without a face in a normal scene', () => {
    const h = harness();
    h.run(4700, null);
    expect(count(h.started, 'NO_FACE')).toBe(0);
    h.run(500, null);
    expect(h.started.at(-1)?.type).toBe('NO_FACE');
    expect(h.started.at(-1)?.level).toBe(1);
    h.run(300, face());
    expect(count(h.ended, 'NO_FACE')).toBe(1);
  });

  it('raises CAMERA_BLOCKED instead when the frame is dark and uniform', () => {
    const h = harness();
    h.run(4000, null, { light: { mean: 4, stdDev: 1 } });
    expect(types(h.started)).toEqual(['CAMERA_BLOCKED']);
    expect(h.started[0]?.level).toBe(1);
  });

  it('does not report either while a face is present', () => {
    const h = harness();
    h.run(6000, face());
    expect(count(h.started, 'NO_FACE')).toBe(0);
    expect(count(h.started, 'CAMERA_BLOCKED')).toBe(0);
  });
});

describe('low light', () => {
  const dim: FrameLight = { mean: 25, stdDev: 20 };

  it('warns once per trip after 5 s of low luminance', () => {
    const h = harness();
    h.run(4000, face(), { light: dim });
    expect(count(h.started, 'LOW_LIGHT')).toBe(0);
    h.run(1500, face(), { light: dim });
    expect(count(h.started, 'LOW_LIGHT')).toBe(1);
    expect(h.started.at(-1)?.level).toBe(0);
    h.run(2000, face(), { light: BRIGHT });
    expect(count(h.ended, 'LOW_LIGHT')).toBe(1);
    h.run(8000, face(), { light: dim });
    expect(count(h.started, 'LOW_LIGHT')).toBe(1);
  });
});

describe('cooldown', () => {
  it('suppresses a repeat of the same event inside the cooldown', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1 }));
    h.run(300, face());
    h.run(2000, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
  });

  it('allows the event again once the cooldown has passed', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1 }));
    h.run(6000, face());
    h.run(2000, face({ ear: 0.1 }));
    expect(count(h.started, 'EYES_CLOSED')).toBe(2);
  });
});

describe('event shape and lifecycle', () => {
  it('produces ISO timestamps from the onset and numeric metrics', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1 }));
    const event = h.started[0];
    expect(event?.tripId).toBe('trip-1');
    expect(event?.startedAt).toMatch(/^2026-01-01T00:00:0\d\.\d{3}Z$/);
    expect(Object.values(event?.metrics ?? {}).every((v) => Number.isFinite(v))).toBe(true);
  });

  it('records external events', () => {
    const h = harness();
    const event = h.engine.recordEvent('TAMPER_APP_HIDDEN', 1, h.t, 4000, { hiddenMs: 4000 });
    expect(event.type).toBe('TAMPER_APP_HIDDEN');
    expect(event.durationMs).toBe(4000);
    expect(h.engine.getStatus().lastEvent?.id).toBe(event.id);
  });

  it('finalises open events when finished', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1 }));
    const closed = h.engine.finish(h.t);
    expect(types(closed)).toEqual(['EYES_CLOSED']);
    expect(closed[0]?.durationMs).toBeGreaterThan(1000);
  });

  it('closes events and restarts timers after a long gap', () => {
    const h = harness();
    h.run(2000, face({ ear: 0.1 }));
    const update = h.engine.update({ t: h.t + 10_000, face: face({ ear: 0.1 }), phoneDetected: null, light: null });
    expect(types(update.ended)).toEqual(['EYES_CLOSED']);
    expect(update.started).toHaveLength(0);
  });
});

describe('status and fatigue score', () => {
  it('starts ok with a zero score', () => {
    const h = harness();
    h.run(5000, face());
    const status = h.engine.getStatus();
    expect(status.state).toBe('ok');
    expect(status.fatigueScore).toBe(0);
    expect(status.lastEvent).toBeNull();
  });

  it('reports danger during a microsleep', () => {
    const h = harness();
    h.run(2800, face({ ear: 0.1 }));
    expect(h.engine.getStatus().state).toBe('danger');
  });

  it('keeps the score within 0 to 100 and raises it with drowsy behaviour', () => {
    const h = harness();
    let max = 0;
    for (let i = 0; i < 40; i += 1) {
      h.run(2000, face({ ear: 0.1 }));
      h.run(500, face({ mar: 0.9, pitch: -25 }));
      h.run(1200, face());
      const score = h.engine.getStatus().fatigueScore;
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
      max = Math.max(max, score);
    }
    expect(max).toBeGreaterThan(40);
    const summary = h.engine.summary();
    expect(summary.fatigueMax).toBeGreaterThanOrEqual(summary.fatigueAvg);
    expect(summary.alertCount).toBeGreaterThan(0);
  });
});
