import { describe, expect, it } from 'vitest';
import { RULES } from './config';
import { DetectionEngine } from './engine';
import type { Baseline, FaceMetrics, FrameLight } from './types';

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

function setup() {
  let n = 0;
  const engine = new DetectionEngine({
    tripId: 'live',
    baseline: BASELINE,
    epochOffsetMs: Date.UTC(2026, 0, 1),
    createId: () => `id-${(n += 1)}`,
  });
  let t = 0;
  let frame = 0;
  const run = (ms: number, f: FaceMetrics | null, light: FrameLight | null = null) => {
    const end = t + ms;
    while (t < end) {
      t += STEP;
      frame += 1;
      engine.update({ t, face: f, phoneDetected: null, light: frame % 10 === 0 ? light : null });
    }
  };
  return { engine, run, now: () => t };
}

const closed = face({ ear: 0.1, earLeft: 0.1, earRight: 0.1 });

describe('engine debug state', () => {
  it('counts a blink and latches the indicator for at least the latch time', () => {
    const { engine, run } = setup();
    run(1000, face());
    run(165, closed);
    // The closure ends once the eyes stay open past the release hold.
    run(200, face());
    const state = engine.getDebugState();
    expect(state.blinkCount).toBe(1);
    expect(state.blinkLatched).toBe(true);
    expect(state.lastBlinkMs).toBeGreaterThan(100);
    expect(state.lastBlinkMs).toBeLessThan(RULES.blinkMaxMs);

    run(RULES.blinkLatchMs - 150, face());
    expect(engine.getDebugState().blinkLatched).toBe(true);
    run(400, face());
    expect(engine.getDebugState().blinkLatched).toBe(false);
    expect(engine.getDebugState().blinkCount).toBe(1);
  });

  it('latches a closed-eye frame even when it lasts a single frame', () => {
    const { engine, run } = setup();
    run(500, face());
    run(STEP, closed);
    run(STEP, face());
    expect(engine.getDebugState().eyesClosedLatched).toBe(true);
    run(RULES.blinkLatchMs + 100, face());
    expect(engine.getDebugState().eyesClosedLatched).toBe(false);
  });

  it('reports the closed timer live and remembers the last closure', () => {
    const { engine, run } = setup();
    run(500, face());
    run(900, closed);
    const during = engine.getDebugState();
    expect(during.eyesClosed).toBe(true);
    expect(during.closedMs).toBeGreaterThan(800);
    expect(during.eyesClosedLimitMs).toBe(RULES.eyesClosedMs);
    expect(during.microsleepLimitMs).toBe(RULES.microsleepMs);

    run(400, face());
    const after = engine.getDebugState();
    expect(after.closedMs).toBe(0);
    expect(after.lastClosureMs).toBeGreaterThan(800);
    expect(after.blinkCount).toBe(0);
  });

  it('does not count a long closure as a blink', () => {
    const { engine, run } = setup();
    run(500, face());
    run(1500, closed);
    run(500, face());
    expect(engine.getDebugState().blinkCount).toBe(0);
  });

  it('tracks the yawn timer and the yawn count after a yawn event ends', () => {
    const { engine, run } = setup();
    const yawning = face({ mar: 0.9, jawOpen: 0.8 });
    run(500, face());
    run(800, yawning);
    expect(engine.getDebugState().mouthOpen).toBe(true);
    expect(engine.getDebugState().yawnMs).toBeGreaterThan(700);
    expect(engine.getDebugState().yawnsRecent).toBe(0);
    run(1200, yawning);
    expect(engine.getDebugState().yawnsRecent).toBe(1);
    expect(engine.isActive('YAWN')).toBe(true);
    run(500, face());
    expect(engine.getDebugState().yawnsRecent).toBe(1);
    expect(engine.isActive('YAWN')).toBe(false);
  });

  it('reports head deviation, away and nod timers', () => {
    const { engine, run } = setup();
    run(300, face());
    run(600, face({ yaw: 40, pitch: -25 }));
    const state = engine.getDebugState();
    expect(state.yawDelta).toBe(40);
    expect(state.pitchDelta).toBe(-25);
    expect(state.lookingAway).toBe(true);
    expect(state.awayMs).toBeGreaterThan(500);
    expect(state.nodMs).toBeGreaterThan(500);
    expect(state.awayLimitMs).toBe(RULES.lookAwayMs);
  });

  it('times how long the face has been missing and flags a blocked lens', () => {
    const { engine, run } = setup();
    run(500, face(), BRIGHT);
    expect(engine.getDebugState().faceVisible).toBe(true);
    run(1500, null, BRIGHT);
    const lost = engine.getDebugState();
    expect(lost.faceVisible).toBe(false);
    expect(lost.faceLostMs).toBeGreaterThan(1200);
    expect(lost.blocked).toBe(false);
    run(500, null, { mean: 10, stdDev: 1 });
    expect(engine.getDebugState().blocked).toBe(true);
    expect(engine.getDebugState().luminance).toBe(10);
  });

  it('flags low light from the latest luminance sample', () => {
    const { engine, run } = setup();
    run(500, face(), { mean: 20, stdDev: 30 });
    expect(engine.getDebugState().lowLight).toBe(true);
    expect(engine.getDebugState().blocked).toBe(false);
  });

  it('returns the same object every time so the frame loop does not allocate', () => {
    const { engine, run } = setup();
    const first = engine.getDebugState();
    run(200, face());
    expect(engine.getDebugState()).toBe(first);
  });
});
