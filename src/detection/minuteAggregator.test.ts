import { describe, expect, it } from 'vitest';
import { MAX_MINUTE, MinuteAggregator, type MinuteSample } from './minuteAggregator';

const ORIGIN = 1000;
const EPOCH = Date.UTC(2026, 0, 1);
const STEP = 500;

function sample(t: number, over: Partial<MinuteSample> = {}): MinuteSample {
  return { t: ORIGIN + t, fatigue: 10, tripFatigue: 20, faceVisible: true, eyesClosed: false, blinkRate: 15, ...over };
}

/** Feeds samples every STEP ms from `from` to `to` (relative to the trip start). */
function feed(agg: MinuteAggregator, from: number, to: number, over: Partial<MinuteSample> | ((t: number) => Partial<MinuteSample>) = {}): void {
  for (let t = from; t < to; t += STEP) agg.add(sample(t, typeof over === 'function' ? over(t) : over));
}

describe('MinuteAggregator', () => {
  it('emits one record per whole minute once the next minute begins', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000);
    expect(agg.take()).toEqual([]);
    feed(agg, 60_000, 61_000);
    const [first, ...rest] = agg.take();
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ minute: 0, at: '2026-01-01T00:00:00.000Z', fatigue: 10, tripFatigue: 20, perclos: 0, blinkRate: 15, yawns: 0, drowsyEvents: 0, faceShare: 1 });
    expect(agg.take()).toEqual([]);
  });

  it('uses the time weighted mean of the fatigue score', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 15_000, { fatigue: 80 });
    feed(agg, 15_000, 60_000, { fatigue: 20 });
    feed(agg, 60_000, 61_000);
    expect(agg.take()[0]?.fatigue).toBe(35);
  });

  it('takes trip fatigue from the end of the minute', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000, (t) => ({ tripFatigue: t < 30_000 ? 10 : 40 }));
    feed(agg, 60_000, 61_000);
    expect(agg.take()[0]?.tripFatigue).toBe(40);
  });

  it('measures PERCLOS over valid face frames only, and gives null without a face', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000, (t) => (t < 30_000 ? { faceVisible: false } : { eyesClosed: t % 2000 === 0 }));
    feed(agg, 60_000, 120_000, { faceVisible: false });
    feed(agg, 120_000, 121_000);
    const [a, b] = agg.take();
    expect(a?.perclos).toBe(0.25);
    expect(a?.faceShare).toBe(0.5);
    expect(b?.perclos).toBeNull();
    expect(b?.faceShare).toBe(0);
  });

  it('gives a null blink rate while there is too little data', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000, (t) => ({ blinkRate: t >= 50_000 ? 12 : null }));
    feed(agg, 60_000, 120_000, (t) => ({ blinkRate: t >= 70_000 ? 18 : null }));
    feed(agg, 120_000, 121_000);
    const [a, b] = agg.take();
    expect(a?.blinkRate).toBeNull();
    expect(b?.blinkRate).toBe(18);
  });

  it('counts yawns and drowsiness events by the minute they started', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 30_000);
    agg.noteEvent('YAWN', ORIGIN + 10_000);
    agg.noteEvent('EYES_CLOSED', ORIGIN + 20_000);
    agg.noteEvent('LOOK_AWAY', ORIGIN + 20_000);
    feed(agg, 30_000, 70_000);
    agg.noteEvent('FATIGUE', ORIGIN + 65_000);
    agg.noteEvent('HEAD_NOD', ORIGIN + 66_000);
    agg.noteEvent('MICROSLEEP', ORIGIN + 67_000);
    feed(agg, 70_000, 125_000);
    const [a, b] = agg.take();
    expect(a).toMatchObject({ minute: 0, yawns: 1, drowsyEvents: 1 });
    expect(b).toMatchObject({ minute: 1, yawns: 0, drowsyEvents: 3 });
  });

  it('counts an event reported just before the first sample of its minute', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000);
    agg.noteEvent('YAWN', ORIGIN + 60_000);
    feed(agg, 60_000, 121_000);
    expect(agg.take().map((m) => [m.minute, m.yawns])).toEqual([[0, 0], [1, 1]]);
  });

  it('gives no row to a minute without samples and does not invent calm data', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000);
    agg.noteEvent('YAWN', ORIGIN + 150_000);
    feed(agg, 240_000, 301_000);
    const minutes = agg.take().map((m) => m.minute);
    expect(minutes).toEqual([0, 4]);
  });

  it('does not cover a long gap and lowers the face share of the minute around it', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 20_000);
    feed(agg, 50_000, 61_000);
    const [only] = agg.take();
    expect(only?.minute).toBe(0);
    expect(only?.faceShare).toBeCloseTo(0.49, 2);
  });

  it('keeps a final partial minute only with at least 20 s of samples', () => {
    const short = new MinuteAggregator(ORIGIN, EPOCH);
    feed(short, 0, 70_000);
    expect(short.finish(ORIGIN + 70_000).map((m) => m.minute)).toEqual([0]);

    const long = new MinuteAggregator(ORIGIN, EPOCH);
    feed(long, 0, 85_000);
    const records = long.finish(ORIGIN + 85_000);
    expect(records.map((m) => m.minute)).toEqual([0, 1]);
    expect(records[1]?.faceShare).toBeGreaterThan(0.95);
  });

  it('numbers minutes from the trip start and caps them at 2880', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    const start = MAX_MINUTE * 60_000;
    feed(agg, start, start + 61_000);
    feed(agg, start + 61_000, start + 130_000);
    const minutes = agg.finish(ORIGIN + start + 130_000).map((m) => m.minute);
    expect(minutes).toEqual([MAX_MINUTE]);
  });

  it('clamps values and never produces NaN', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 60_000, { fatigue: Number.NaN, tripFatigue: 400, blinkRate: 5000 });
    feed(agg, 60_000, 61_000);
    const [row] = agg.take();
    expect(row?.fatigue).toBe(0);
    expect(row?.tripFatigue).toBe(100);
    expect(row?.blinkRate).toBe(200);
    for (const value of Object.values(row ?? {})) if (typeof value === 'number') expect(Number.isNaN(value)).toBe(false);
  });

  it('ignores samples that are not finite', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    agg.add({ ...sample(0), t: Number.NaN });
    expect(agg.finish(ORIGIN + 1000)).toEqual([]);
  });

  it('never emits a minute twice', () => {
    const agg = new MinuteAggregator(ORIGIN, EPOCH);
    feed(agg, 0, 150_000);
    const all = [...agg.take(), ...agg.finish(ORIGIN + 150_000)];
    expect(all.map((m) => m.minute)).toEqual([0, 1, 2]);
  });
});
