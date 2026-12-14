import { describe, expect, it } from 'vitest';
import type { DbTrip } from '../../../src/shared/dbTypes';
import { isOftenOffline, offlineStats, oftenOfflineDrivers } from './offline';

const NOW = Date.UTC(2026, 5, 30, 12, 0, 0);
const DAY = 86_400_000;
const HOUR = 3_600_000;

function trip(daysAgo: number, hours: number, extra: Partial<DbTrip> = {}, driver = 'd1'): DbTrip {
  const start = NOW - daysAgo * DAY;
  return {
    id: `t-${daysAgo}-${hours}-${Math.random()}`,
    company_id: 'c1',
    driver_id: driver,
    started_at: new Date(start).toISOString(),
    ended_at: new Date(start + hours * HOUR).toISOString(),
    source: 'phone',
    device: null,
    distance_km: null,
    fatigue_score_max: 0,
    fatigue_score_avg: 0,
    alert_count: 0,
    offline_ms: 0,
    offline_periods: 0,
    started_offline: false,
    created_at: new Date(start).toISOString(),
    ...extra,
  };
}

describe('offlineStats', () => {
  it('is empty without trips', () => {
    expect(offlineStats([])).toEqual({ tripMs: 0, offlineMs: 0, share: null, tripsStartedOffline: 0, stretches: 0, tripsAffected: 0 });
  });

  it('computes the share of trip time, the stretches and the trips that started offline', () => {
    const stats = offlineStats([
      trip(1, 2, { offline_ms: 0.5 * HOUR, offline_periods: 2, started_offline: true }),
      trip(2, 2, { offline_ms: 0.1 * HOUR, offline_periods: 1 }),
      trip(3, 1),
    ]);
    expect(stats.tripMs).toBe(5 * HOUR);
    expect(stats.offlineMs).toBeCloseTo(0.6 * HOUR);
    expect(stats.share).toBeCloseTo(0.12);
    expect(stats.tripsStartedOffline).toBe(1);
    expect(stats.stretches).toBe(3);
    expect(stats.tripsAffected).toBe(2);
  });

  it('leaves unfinished trips out of the share and caps offline time at the trip length', () => {
    const open = trip(1, 1, { ended_at: null, offline_ms: 10 * HOUR });
    const long = trip(1, 1, { offline_ms: 10 * HOUR });
    const stats = offlineStats([open, long]);
    expect(stats.tripMs).toBe(HOUR);
    expect(stats.offlineMs).toBe(HOUR);
    expect(stats.share).toBe(1);
  });
});

describe('isOftenOffline', () => {
  it('flags more than 30% of trip time offline', () => {
    expect(isOftenOffline([trip(2, 10, { offline_ms: 3.1 * HOUR, offline_periods: 1 })], NOW)).toBe(true);
    expect(isOftenOffline([trip(2, 10, { offline_ms: 3 * HOUR, offline_periods: 1 })], NOW)).toBe(false);
  });

  it('flags three trips that started offline', () => {
    const started = (days: number) => trip(days, 1, { started_offline: true });
    expect(isOftenOffline([started(1), started(2)], NOW)).toBe(false);
    expect(isOftenOffline([started(1), started(2), started(3)], NOW)).toBe(true);
  });

  it('looks at the last 30 days only', () => {
    const old = [trip(31, 1, { started_offline: true }), trip(40, 1, { started_offline: true }), trip(50, 1, { started_offline: true })];
    expect(isOftenOffline(old, NOW)).toBe(false);
    expect(isOftenOffline([...old, trip(29, 1, { started_offline: true }), trip(5, 1, { started_offline: true })], NOW)).toBe(false);
    expect(isOftenOffline([...old, trip(29, 1, { started_offline: true }), trip(5, 1, { started_offline: true }), trip(1, 1, { started_offline: true })], NOW)).toBe(true);
  });

  it('is false without trips', () => {
    expect(isOftenOffline([], NOW)).toBe(false);
  });
});

describe('oftenOfflineDrivers', () => {
  it('judges every driver on their own trips', () => {
    const trips = [
      trip(1, 1, { started_offline: true }, 'a'),
      trip(2, 1, { started_offline: true }, 'a'),
      trip(3, 1, { started_offline: true }, 'a'),
      trip(1, 1, { started_offline: true }, 'b'),
      trip(2, 4, { offline_ms: 3 * HOUR }, 'c'),
    ];
    expect([...oftenOfflineDrivers(trips, NOW)]).toEqual(['a', 'c']);
  });
});
