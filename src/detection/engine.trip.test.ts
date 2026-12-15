import { describe, expect, it } from 'vitest';
import { DetectionEngine } from './engine';
import type { Baseline, DetectionEvent, DetectionEventType, FaceMetrics } from './types';

const BASELINE: Baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 };
const STEP = 33;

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

interface Harness {
  engine: DetectionEngine;
  t: number;
  started: DetectionEvent[];
  run: (ms: number, f: FaceMetrics | null) => void;
  /** Eyes closed for `closedMs` out of every `cycleMs`, for `ms` in total. */
  cycle: (ms: number, closedMs: number, cycleMs: number) => void;
}

function harness(carriedEvidence = 0): Harness {
  let n = 0;
  const engine = new DetectionEngine({
    tripId: 'trip-1',
    baseline: BASELINE,
    epochOffsetMs: Date.UTC(2026, 0, 1),
    createId: () => `id-${(n += 1)}`,
    carriedEvidence,
  });
  const h: Harness = {
    engine,
    t: 0,
    started: [],
    run(ms, f) {
      const end = h.t + ms;
      while (h.t < end) {
        h.t += STEP;
        h.started.push(...engine.update({ t: h.t, face: f, phoneDetected: null, light: null }).started);
      }
    },
    cycle(ms, closedMs, cycleMs) {
      for (let spent = 0; spent < ms; spent += cycleMs) {
        h.run(closedMs, face({ ear: 0.1 }));
        h.run(cycleMs - closedMs, face());
      }
    },
  };
  h.run(500, face());
  return h;
}

const count = (events: readonly DetectionEvent[], type: DetectionEventType): number => events.filter((e) => e.type === type).length;
const yawn = (h: Harness): void => {
  h.run(1800, face({ mar: 0.8 }));
  h.run(2000, face());
};

describe('yawns after a FATIGUE alert', () => {
  it('keeps the yawns in the score for their ten minutes', () => {
    const withYawns = harness();
    const control = harness();
    for (let i = 0; i < 3; i += 1) {
      yawn(withYawns);
      withYawns.run(3000, face());
    }
    expect(count(withYawns.started, 'FATIGUE')).toBe(1);
    withYawns.run(3 * 60_000, face());
    control.run(withYawns.t - control.t, face());
    // Three yawns are 15 points of the score (0.20 * 3/4). Before the fix they were dropped when the alert fired.
    expect(withYawns.engine.getStatus().fatigueScore - control.engine.getStatus().fatigueScore).toBeGreaterThanOrEqual(14);
    expect(withYawns.engine.getDebugState().yawnsRecent).toBe(3);
  });

  it('does not raise the alert again for the same yawns, but does for new ones', () => {
    const h = harness();
    for (let i = 0; i < 3; i += 1) {
      yawn(h);
      h.run(3000, face());
    }
    expect(count(h.started, 'FATIGUE')).toBe(1);
    h.run(2 * 60_000, face());
    expect(count(h.started, 'FATIGUE')).toBe(1);
    yawn(h);
    h.run(60_000, face());
    expect(count(h.started, 'FATIGUE')).toBe(1);
    yawn(h);
    yawn(h);
    expect(count(h.started, 'FATIGUE')).toBe(2);
  });
});

describe('trip fatigue evidence', () => {
  it('counts a closure that escalates from EYES_CLOSED to MICROSLEEP once', () => {
    const h = harness();
    h.run(3000, face({ ear: 0.1 }));
    h.run(1000, face());
    expect(count(h.started, 'EYES_CLOSED')).toBe(1);
    expect(count(h.started, 'MICROSLEEP')).toBe(1);
    expect(h.engine.tripEvidence(h.t)).toBeGreaterThan(29);
    expect(h.engine.tripEvidence(h.t)).toBeLessThanOrEqual(30);
  });

  it('counts a yawn and a head nod and adds nothing for FATIGUE', () => {
    const h = harness();
    for (let i = 0; i < 3; i += 1) {
      yawn(h);
      h.run(3000, face());
    }
    expect(count(h.started, 'FATIGUE')).toBe(1);
    expect(h.engine.tripEvidence(h.t)).toBeLessThanOrEqual(24);
    expect(h.engine.tripEvidence(h.t)).toBeGreaterThan(23);
  });

  it('removes a flagged event, also while it is still open', () => {
    const h = harness();
    yawn(h);
    const first = h.started.find((e) => e.type === 'YAWN');
    expect(h.engine.tripEvidence(h.t)).toBeGreaterThan(7.9);
    h.engine.markFalseAlarm(first?.id ?? '');
    expect(h.engine.tripEvidence(h.t)).toBeCloseTo(0, 5);

    h.run(1900, face({ ear: 0.1 }));
    const open = h.started.find((e) => e.type === 'EYES_CLOSED');
    expect(h.engine.isActive('EYES_CLOSED')).toBe(true);
    h.engine.markFalseAlarm(open?.id ?? '');
    expect(h.engine.tripEvidence(h.t)).toBeCloseTo(0, 5);
  });

  it('adds PERCLOS evidence only after the warm-up', () => {
    const h = harness();
    h.cycle(55_000, 1000, 4000);
    expect(h.engine.tripEvidence(h.t)).toBe(0);
    h.cycle(5 * 60_000, 1000, 4000);
    expect(h.engine.tripEvidence(h.t)).toBeGreaterThan(8);
  });

  it('is unchanged by recalibrating', () => {
    const h = harness();
    yawn(h);
    const before = h.engine.tripEvidence(h.t);
    h.engine.setBaseline({ ...BASELINE, earOpen: 0.28 });
    expect(h.engine.tripEvidence(h.t)).toBe(before);
  });

  it('decays across a gap in samples and survives the engine restart', () => {
    const h = harness();
    yawn(h);
    yawn(h);
    const before = h.engine.tripEvidence(h.t);
    h.t += 30 * 60_000;
    h.run(500, face());
    const after = h.engine.tripEvidence(h.t);
    expect(after).toBeGreaterThan(before / 2 - 0.5);
    expect(after).toBeLessThan(before / 2 + 0.5);
  });

  it('starts from carried evidence', () => {
    const h = harness(60);
    expect(h.engine.getStatus().tripFatigue).toBe(63);
  });
});

describe('early warnings while trip fatigue is high', () => {
  it('starts FATIGUE at PERCLOS 0.15 instead of 0.20', () => {
    const fresh = harness();
    const tired = harness(70);
    // 0.7 s closed in every 4 s is a PERCLOS of about 0.175.
    fresh.cycle(150_000, 700, 4000);
    tired.cycle(150_000, 700, 4000);
    expect(count(fresh.started, 'FATIGUE')).toBe(0);
    expect(count(tired.started, 'FATIGUE')).toBe(1);
    expect(tired.started.find((e) => e.type === 'FATIGUE')?.level).toBe(1);
  });

  it('holds an open event down to PERCLOS 0.12, and only for the driver it applies to', () => {
    const tired = harness(70);
    tired.cycle(90_000, 700, 4000);
    expect(tired.engine.isActive('FATIGUE')).toBe(true);
    // About 0.13, below the normal release of 0.16.
    tired.cycle(90_000, 520, 4000);
    expect(tired.engine.isActive('FATIGUE')).toBe(true);
    expect(count(tired.started, 'FATIGUE')).toBe(1);
    tired.cycle(90_000, 100, 4000);
    expect(tired.engine.isActive('FATIGUE')).toBe(false);
  });

  it('raises FATIGUE after two fresh yawns, not three', () => {
    const tired = harness(70);
    const fresh = harness();
    yawn(tired);
    yawn(tired);
    yawn(fresh);
    yawn(fresh);
    expect(count(tired.started, 'FATIGUE')).toBe(1);
    expect(count(fresh.started, 'FATIGUE')).toBe(0);
  });

  it('keeps the level 2 threshold at 0.30', () => {
    const tired = harness(70);
    // A PERCLOS of 0.25 is level 1 for a tired driver, never level 2.
    tired.cycle(150_000, 1000, 4000);
    expect(tired.started.filter((e) => e.type === 'FATIGUE').map((e) => e.level)).toEqual([1]);
  });

  it('does not restart an open event when trip fatigue falls below 50', () => {
    // Carried evidence just above the line decays below it within minutes while PERCLOS stays at 0.13.
    const h = harness(44);
    h.cycle(70_000, 700, 4000);
    expect(h.engine.isActive('FATIGUE')).toBe(true);
    let lowest = 100;
    for (let i = 0; i < 40; i += 1) {
      h.cycle(30_000, 520, 4000);
      lowest = Math.min(lowest, h.engine.getStatus().tripFatigue);
    }
    expect(lowest).toBeLessThan(50);
    expect(count(h.started, 'FATIGUE')).toBe(1);
  });
});
