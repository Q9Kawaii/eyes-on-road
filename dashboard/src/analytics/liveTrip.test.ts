import { describe, expect, it } from 'vitest';
import { liveTrip, tripSummary } from './liveTrip';

describe('liveTrip', () => {
  it('reads the trip fatigue, the trend and the sentence', () => {
    expect(liveTrip({ trip: 31.4, trend: 'falling', note: ' Calm now, but showed signs of fatigue 20 min ago. ' })).toEqual({
      trip: 31,
      trend: 'Falling',
      note: 'Calm now, but showed signs of fatigue 20 min ago.',
    });
  });

  it('copes with rows from older app versions that lack the fields', () => {
    expect(liveTrip({})).toEqual({ trip: null, trend: null, note: '' });
    expect(liveTrip({ fatigue: 40 })).toEqual({ trip: null, trend: null, note: '' });
    expect(tripSummary({ fatigue: 40 })).toBe('');
  });

  it('ignores values of the wrong kind and clamps the number', () => {
    expect(liveTrip({ trip: 'high' as unknown as number, trend: 'sideways' as never, note: 5 as unknown as string })).toEqual({ trip: null, trend: null, note: '' });
    expect(liveTrip({ trip: Number.NaN }).trip).toBeNull();
    expect(liveTrip({ trip: 400 }).trip).toBe(100);
    expect(liveTrip({ trip: -5 }).trip).toBe(0);
    expect(liveTrip({ trip: 20, trend: 'unknown' }).trend).toBeNull();
  });

  it('summarises in words', () => {
    expect(tripSummary({ trip: 31, trend: 'falling' })).toBe('Trip fatigue 31, falling');
    expect(tripSummary({ trip: 31 })).toBe('Trip fatigue 31');
  });
});
