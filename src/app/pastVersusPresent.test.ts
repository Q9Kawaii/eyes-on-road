import { describe, expect, it } from 'vitest';
import { DetectionEngine } from '../detection/engine';
import { MinuteAggregator, type MinuteRecord } from '../detection/minuteAggregator';
import type { Baseline, FaceMetrics } from '../detection/types';
import { compareFatigue } from '../shared/fatigueTrend';

const BASELINE: Baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 0, yaw: 0, gazeH: 0, gazeV: 0 };
const STEP = 33;

function face(over: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.3, earLeft: 0.3, earRight: 0.3, mar: 0.1, jawOpen: 0.05, yaw: 0, pitch: 0, roll: 0, gazeOff: 0, gazeH: 0, gazeV: 0,
    interOcularPx: 120, blinkLeft: 0.05, blinkRight: 0.05, blink: 0.05, ...over,
  };
}

/** Drives the real engine and aggregator frame by frame, as a trip would. */
function drive(script: (t: number) => FaceMetrics, durationMs: number): { minutes: MinuteRecord[]; last: DetectionEngine } {
  const engine = new DetectionEngine({ tripId: 'trip', baseline: BASELINE, epochOffsetMs: Date.UTC(2026, 0, 1) });
  const agg = new MinuteAggregator(0, Date.UTC(2026, 0, 1));
  const minutes: MinuteRecord[] = [];
  for (let t = STEP; t <= durationMs; t += STEP) {
    const update = engine.update({ t, face: script(t), phoneDetected: null, light: null });
    for (const event of update.started) agg.noteEvent(event.type, t);
    const state = engine.getDebugState();
    agg.add({ t, fatigue: state.fatigueScore, tripFatigue: state.tripFatigue, faceVisible: state.faceVisible, eyesClosed: state.eyesClosed, blinkRate: state.blinkRate });
    minutes.push(...agg.take());
  }
  minutes.push(...agg.finish(durationMs));
  return { minutes, last: engine };
}

/** A calm driver: a quick blink every three seconds. */
const calm = (t: number): FaceMetrics => (t % 3000 < 200 ? face({ ear: 0.1, blink: 0.9, blinkLeft: 0.9, blinkRight: 0.9 }) : face());

/** Four yawns, 20 s apart, starting two minutes in, then calm driving. */
const yawns = (t: number): FaceMetrics => {
  const since = t - 120_000;
  if (since >= 0 && since < 4 * 20_000 && since % 20_000 < 2000) return face({ mar: 0.8 });
  return calm(t);
};

describe('past versus present', () => {
  it('a driver who yawned four times and then drove calmly for 15 minutes is not reported as fresh', () => {
    // The last yawn ends at 3:22; calm until 18:30.
    const { minutes } = drive(yawns, 18.5 * 60_000);
    const yawnCount = minutes.reduce((sum, m) => sum + m.yawns, 0);
    expect(yawnCount).toBe(4);

    const last = minutes.at(-1);
    expect(last?.minute).toBeGreaterThanOrEqual(17);
    // The current score has settled back down, but trip fatigue is still clearly elevated.
    expect(last?.fatigue).toBeLessThan(25);
    expect(last?.tripFatigue).toBeGreaterThanOrEqual(28);

    const result = compareFatigue(minutes.map((m) => ({ ...m })));
    expect(result.trend).not.toBe('rising');
    expect(result.sentence).toMatch(/^Calm now, but showed signs of fatigue \d+ min ago\.$/);
    expect(result.sentence).not.toMatch(/fresh|recovered|rested/i);
  });

  it('a driver who stayed calm all along is reported as calm', () => {
    const { minutes } = drive(calm, 18.5 * 60_000);
    const result = compareFatigue(minutes.map((m) => ({ ...m })));
    expect(result.tripFatigue).toBeLessThan(5);
    expect(result.sentence).toBe('Calm, with no recent signs of fatigue.');
  });

  it('records the yawn minutes, a face share of 1 and a blink rate', () => {
    const { minutes } = drive(yawns, 5 * 60_000);
    expect(minutes.find((m) => m.minute === 2)?.yawns).toBeGreaterThan(0);
    expect(minutes[0]).toMatchObject({ minute: 0, faceShare: expect.any(Number) });
    expect(minutes.every((m) => m.faceShare > 0.95)).toBe(true);
    expect(minutes.find((m) => m.minute === 3)?.blinkRate).toBeGreaterThan(15);
  });
});
