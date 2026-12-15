import { describe, expect, it } from 'vitest';
import { compareFatigue, isCalm, TREND, trendLabel, type TrendMinute } from './fatigueTrend';

function minute(n: number, over: Partial<TrendMinute> = {}): TrendMinute {
  return { minute: n, fatigue: 10, tripFatigue: 10, perclos: 0.05, blinkRate: 16, yawns: 0, drowsyEvents: 0, faceShare: 1, ...over };
}

function trip(count: number, make: (n: number) => Partial<TrendMinute> = () => ({})): TrendMinute[] {
  return Array.from({ length: count }, (_, n) => minute(n, make(n)));
}

describe('windows', () => {
  it('takes the latest 10 minutes, the first 10 and the 10 ending 30 minutes before the latest', () => {
    const result = compareFatigue(trip(60, (n) => ({ fatigue: n })));
    expect(result.now).toMatchObject({ from: 50, to: 59, fatigue: 54.5, usable: 10 });
    expect(result.start).toMatchObject({ from: 0, to: 9, fatigue: 4.5 });
    expect(result.earlier).toMatchObject({ from: 20, to: 29, fatigue: 24.5 });
  });

  it('averages PERCLOS and blink rate and sums yawns', () => {
    const result = compareFatigue(trip(60, (n) => (n >= 50 ? { perclos: 0.2, blinkRate: 8, yawns: 1 } : {})));
    expect(result.now).toMatchObject({ blinkRate: 8, yawns: 10 });
    expect(result.now?.perclos).toBeCloseTo(0.2, 6);
    expect(result.start).toMatchObject({ blinkRate: 16, yawns: 0 });
    expect(result.start?.perclos).toBeCloseTo(0.05, 6);
  });

  it('gives no start or earlier window on a short trip, where they would overlap the latest one', () => {
    const short = compareFatigue(trip(15));
    expect(short.now).not.toBeNull();
    expect(short.start).toBeNull();
    expect(short.earlier).toBeNull();
    const mid = compareFatigue(trip(35));
    expect(mid.start).not.toBeNull();
    expect(mid.earlier).toBeNull();
    expect(compareFatigue(trip(40)).earlier).not.toBeNull();
  });

  it('has nothing to compare on a trip shorter than the minimum', () => {
    const result = compareFatigue(trip(4));
    expect(result.now).toBeNull();
    expect(result.trend).toBe('unknown');
  });

  it('works with minutes missing from the middle, using minute numbers', () => {
    const minutes = [...trip(10), ...trip(70).slice(60)];
    const result = compareFatigue(minutes);
    expect(result.now).toMatchObject({ from: 60, to: 69 });
    expect(result.start).toMatchObject({ from: 0, to: 9 });
    expect(result.earlier).toBeNull();
  });

  it('leaves out minutes with little of the face and treats a window made of them as insufficient', () => {
    const result = compareFatigue(trip(60, (n) => (n >= 50 && n < 54 ? { fatigue: 0, faceShare: 0.1 } : { fatigue: 30 })));
    expect(result.now?.usable).toBe(6);
    expect(result.now?.fatigue).toBe(30);
    const thin = compareFatigue(trip(60, (n) => (n >= 50 ? { fatigue: 0, faceShare: 0.1 } : {})));
    expect(thin.now).toBeNull();
    expect(thin.sentence).toMatch(/not enough recent data/i);
    expect(thin.sentence).not.toMatch(/calm/i);
  });

  it('never produces NaN from bad numbers', () => {
    const result = compareFatigue(trip(30, () => ({ perclos: Number.NaN, blinkRate: Number.NaN, tripFatigue: Number.NaN })));
    expect(result.now?.perclos).toBeNull();
    expect(result.now?.blinkRate).toBeNull();
    expect(result.tripFatigue).toBeNull();
  });
});

describe('trend', () => {
  const rise = (n: number): Partial<TrendMinute> => (n >= 50 ? { fatigue: 60 } : { fatigue: 10 });

  it('is rising, steady or falling against 30 minutes earlier', () => {
    expect(compareFatigue(trip(60, rise)).trend).toBe('rising');
    expect(compareFatigue(trip(60, (n) => ({ fatigue: n >= 50 ? 10 : n >= 20 ? 40 : 10 }))).trend).toBe('falling');
    expect(compareFatigue(trip(60, () => ({ fatigue: 30 }))).trend).toBe('steady');
  });

  it('falls back to the start, then to the minutes just before, and is unknown without a reference', () => {
    expect(compareFatigue(trip(35, (n) => ({ fatigue: n >= 25 ? 60 : 10 }))).trend).toBe('rising');
    expect(compareFatigue(trip(12, (n) => ({ fatigue: n >= 5 ? 50 : 5 }))).trend).toBe('unknown');
    expect(compareFatigue(trip(22, (n) => ({ fatigue: n >= 12 ? 10 : 70 }))).trend).toBe('falling');
  });

  it('has words for each trend', () => {
    expect(['rising', 'steady', 'falling', 'unknown'].map((t) => trendLabel(t as 'rising'))).toEqual(['Rising', 'Steady', 'Falling', 'Unknown']);
  });
});

describe('sentence', () => {
  it('says calm now but tired earlier when the latest minutes are calm and trip fatigue is still elevated', () => {
    const minutes = trip(30, (n) => ({
      yawns: n >= 2 && n < 6 ? 1 : 0,
      fatigue: n < 8 ? 35 : 12,
      tripFatigue: n < 6 ? 20 + n * 4 : 32,
    }));
    const result = compareFatigue(minutes);
    expect(result.now && isCalm(result.now)).toBe(true);
    expect(result.tripFatigue).toBe(32);
    expect(result.sentence).toBe('Calm now, but showed signs of fatigue 24 min ago.');
  });

  it('does not call a calm driver with elevated trip fatigue fresh or recovered, whatever the history', () => {
    for (const trip32 of [25, 40, 60, 90]) {
      const result = compareFatigue(trip(40, (n) => ({ tripFatigue: trip32, fatigue: n < 10 ? 50 : 8 })));
      expect(result.sentence).toMatch(/^Calm now, but/);
      expect(result.sentence).not.toMatch(/fresh|recovered|rested|alert/i);
    }
  });

  it('still says so when the elevated trip fatigue was carried over from an earlier trip', () => {
    const result = compareFatigue(trip(25, () => ({ tripFatigue: 45 })));
    expect(result.sentence).toBe('Calm now, but fatigue from earlier has not worn off.');
  });

  it('is plainly calm when trip fatigue is low too', () => {
    const result = compareFatigue(trip(40));
    expect(result.sentence).toBe('Calm, with no recent signs of fatigue.');
  });

  it('mentions a sign inside the latest window even when trip fatigue is low', () => {
    const at = (when: number) => compareFatigue(trip(40, (n) => (n === when ? { drowsyEvents: 1, tripFatigue: 22 } : {}))).sentence;
    expect(at(36)).toBe('Calm now, but showed signs of fatigue 3 min ago.');
    expect(at(39)).toBe('Mostly calm, but showed signs of fatigue in the last minute.');
    expect(at(20)).toBe('Calm, with no recent signs of fatigue.');
  });

  it('describes rising and falling fatigue, and a high trip level', () => {
    expect(compareFatigue(trip(60, (n) => ({ fatigue: n >= 50 ? 60 : 10 }))).sentence).toBe('More tired than 30 minutes ago.');
    expect(compareFatigue(trip(60, (n) => ({ fatigue: n >= 50 ? 55 : 10, tripFatigue: 70 }))).sentence).toBe('More tired than 30 minutes ago. Trip fatigue is high.');
    expect(compareFatigue(trip(60, (n) => ({ fatigue: n >= 50 ? 40 : n >= 20 ? 70 : 10 }))).sentence).toBe('Less tired than 30 minutes ago, but still showing signs of fatigue.');
    expect(compareFatigue(trip(60, () => ({ fatigue: 40 }))).sentence).toBe('Showing signs of fatigue, much as 30 minutes ago.');
    expect(compareFatigue(trip(35, (n) => ({ fatigue: n >= 25 ? 60 : 10 }))).sentence).toBe('More tired than at the start.');
  });

  it('explains an empty trip', () => {
    expect(compareFatigue([]).sentence).toMatch(/no minute history/i);
  });

  it('uses documented thresholds', () => {
    expect(TREND.windowMinutes).toBe(10);
    expect(TREND.earlierOffsetMinutes).toBe(30);
  });
});
