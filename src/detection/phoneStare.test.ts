import { describe, expect, it } from 'vitest';
import { DetectionEngine } from './engine';
import type { Baseline, DetectionEvent, DetectionEventType, FaceMetrics } from './types';

/** Numbers from a real drive: a phone at 7 fps, calibrated earOpen 0.266 (limit 0.199 at the old 0.75 ratio). */
const BASELINE: Baseline = { earOpen: 0.266, blinkOpen: 0.1, marRest: 0.08, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 };
const STEP = 143;

function face(o: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.266,
    earLeft: 0.266,
    earRight: 0.266,
    mar: 0.08,
    jawOpen: 0.03,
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

/** Awake and staring at the phone: lids lowered (EAR 0.178 to 0.193), blink low, eyes and head down. */
function stare(i: number): FaceMetrics {
  const wobble = i % 7;
  return face({
    ear: 0.178 + (wobble / 6) * 0.015,
    blink: 0.15 + (i % 3) * 0.05,
    gazeV: -0.5 - (i % 4) * 0.03,
    pitch: -27 - (i % 5),
  });
}

const closedFace = face({ ear: 0.12, earLeft: 0.12, earRight: 0.12, blink: 0.8, blinkLeft: 0.8, blinkRight: 0.8 });

function setup() {
  let n = 0;
  const engine = new DetectionEngine({
    tripId: 'drive',
    baseline: BASELINE,
    epochOffsetMs: Date.UTC(2026, 0, 1),
    createId: () => `id-${(n += 1)}`,
  });
  const started: DetectionEvent[] = [];
  let t = 0;
  let frame = 0;
  const run = (ms: number, make: (i: number) => FaceMetrics | null) => {
    const end = t + ms;
    while (t < end) {
      t += STEP;
      frame += 1;
      started.push(...engine.update({ t, face: make(frame), phoneDetected: null, light: null }).started);
    }
  };
  run(2000, () => face());
  return { engine, run, started };
}

const types = (events: readonly DetectionEvent[]): DetectionEventType[] => events.map((e) => e.type);

describe('staring at the phone with the eyes open (7 fps)', () => {
  it('reports LOOKING_AT_PHONE after 2.5 s and nothing about the eyes or the head', () => {
    const { engine, run, started } = setup();
    run(2200, stare);
    expect(started).toHaveLength(0);
    run(600, stare);
    expect(types(started)).toEqual(['LOOKING_AT_PHONE']);
    run(9000, stare);
    expect(types(started)).toEqual(['LOOKING_AT_PHONE']);
    const d = engine.getDebugState();
    expect(d.eyesClosed).toBe(false);
    expect(d.perclos).toBe(0);
    expect(engine.getStatus().state).not.toBe('ok');
  });

  it('keeps PERCLOS at zero and the fatigue score low over a long stare', () => {
    const { engine, run, started } = setup();
    run(70_000, stare);
    expect(types(started)).toEqual(['LOOKING_AT_PHONE']);
    expect(engine.getDebugState().perclos).toBe(0);
    expect(engine.getStatus().fatigueScore).toBeLessThan(40);
  });

  it('does not report a 1.5 s glance at the phone', () => {
    const { run, started } = setup();
    run(1500, stare);
    run(3000, () => face());
    expect(started).toHaveLength(0);
  });

  it('does not close the eyes on lowered lids with the head up either, when the blink score is low', () => {
    const { run, started } = setup();
    run(6000, (i) => face({ ear: 0.18 + (i % 3) * 0.005, blink: 0.2 }));
    expect(started).toHaveLength(0);
  });
});

describe('genuine closure (7 fps)', () => {
  it('raises EYES_CLOSED and MICROSLEEP after 3 s of ear 0.12 and blink 0.8', () => {
    const { run, started } = setup();
    run(3000, () => closedFace);
    expect(types(started)).toEqual(['EYES_CLOSED', 'MICROSLEEP']);
  });

  it('raises them even while the head is down and the eyes point down, because the blink score agrees', () => {
    const { run, started } = setup();
    run(3000, () => ({ ...closedFace, gazeV: -0.6, pitch: -30 }));
    expect(types(started)).toContain('MICROSLEEP');
  });

  it('does not let one open frame bridge a closure at a low frame rate', () => {
    const { run, started } = setup();
    run(1500, () => closedFace);
    run(STEP, () => face());
    run(1500, () => closedFace);
    expect(started).toHaveLength(0);
  });

  it('counts a head drop with the eyes closing as a nod', () => {
    const { run, started } = setup();
    run(1800, () => ({ ...closedFace, ear: 0.2, earLeft: 0.2, earRight: 0.2, blink: 0.6, pitch: -30 }));
    expect(types(started)).toContain('HEAD_NOD');
  });
});
