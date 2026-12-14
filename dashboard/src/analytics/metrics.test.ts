import { describe, expect, it } from 'vitest';
import type { DbEvent, DbProfile, DbTrip } from '../../../src/shared/dbTypes';
import {
  computeKpis,
  dailySeries,
  driverTable,
  isAlert,
  riskLevel,
  riskScore,
  statsFor,
  tripHours,
  typeBreakdown,
} from './metrics';

function trip(id: string, driver: string, start: string, end: string | null, extra: Partial<DbTrip> = {}): DbTrip {
  return {
    id,
    company_id: 'c1',
    driver_id: driver,
    started_at: start,
    ended_at: end,
    source: 'phone',
    device: null,
    distance_km: null,
    fatigue_score_max: 40,
    fatigue_score_avg: 20,
    alert_count: 0,
    offline_ms: 0,
    offline_periods: 0,
    started_offline: false,
    created_at: start,
    ...extra,
  };
}

function event(id: string, tripId: string, driver: string, type: DbEvent['type'], extra: Partial<DbEvent> = {}): DbEvent {
  return {
    id,
    trip_id: tripId,
    company_id: 'c1',
    driver_id: driver,
    type,
    level: 2,
    started_at: '2026-03-10T12:30:00.000Z',
    duration_ms: 1000,
    metrics: {},
    false_alarm: false,
    created_at: '2026-03-10T12:30:00.000Z',
    ...extra,
  };
}

const T1 = trip('t1', 'd1', '2026-03-10T12:00:00.000Z', '2026-03-10T14:00:00.000Z');
const T2 = trip('t2', 'd2', '2026-03-11T12:00:00.000Z', '2026-03-11T13:00:00.000Z', { fatigue_score_avg: 60, fatigue_score_max: 90 });

describe('tripHours', () => {
  it('measures finished trips and ignores open or invalid ones', () => {
    expect(tripHours(T1)).toBe(2);
    expect(tripHours(trip('x', 'd1', '2026-03-10T12:00:00.000Z', null))).toBe(0);
    expect(tripHours(trip('x', 'd1', '2026-03-10T12:00:00.000Z', '2026-03-10T11:00:00.000Z'))).toBe(0);
  });

  it('caps a trip at one day', () => {
    expect(tripHours(trip('x', 'd1', '2026-03-01T00:00:00.000Z', '2026-03-09T00:00:00.000Z'))).toBe(24);
  });
});

describe('isAlert', () => {
  it('excludes informational events and false alarms', () => {
    expect(isAlert(event('e', 't1', 'd1', 'YAWN'))).toBe(true);
    expect(isAlert(event('e', 't1', 'd1', 'YAWN', { level: 0 }))).toBe(false);
    expect(isAlert(event('e', 't1', 'd1', 'YAWN', { false_alarm: true }))).toBe(false);
  });
});

describe('computeKpis', () => {
  const events = [
    event('e1', 't1', 'd1', 'MICROSLEEP'),
    event('e2', 't1', 'd1', 'PHONE_USE'),
    event('e3', 't1', 'd1', 'YAWN', { false_alarm: true }),
    event('e4', 't2', 'd2', 'LOW_LIGHT', { level: 0 }),
    event('e5', 't2', 'd2', 'PHONE_USE'),
  ];

  it('summarises the fleet', () => {
    const kpis = computeKpis([T1, T2], events);
    expect(kpis).toMatchObject({ activeDrivers: 2, trips: 2, hours: 3, alerts: 3, microsleeps: 1, phoneUse: 2 });
    expect(kpis.alertsPerHour).toBe(1);
    expect(kpis.falseAlarmRate).toBeCloseTo(1 / 4);
  });

  it('handles an empty range', () => {
    expect(computeKpis([], [])).toEqual({
      activeDrivers: 0,
      trips: 0,
      hours: 0,
      alerts: 0,
      alertsPerHour: 0,
      microsleeps: 0,
      phoneUse: 0,
      deviceRemoved: 0,
      lookingAtPhone: 0,
      falseAlarmRate: null,
    });
  });
});

describe('typeBreakdown', () => {
  it('counts alerts per type, largest first', () => {
    const events = [
      event('1', 't1', 'd1', 'YAWN'),
      event('2', 't1', 'd1', 'PHONE_USE'),
      event('3', 't1', 'd1', 'PHONE_USE'),
      event('4', 't1', 'd1', 'YAWN', { false_alarm: true }),
    ];
    expect(typeBreakdown(events)).toEqual([
      { type: 'PHONE_USE', count: 2 },
      { type: 'YAWN', count: 1 },
    ]);
  });
});

describe('dailySeries', () => {
  it('returns one point per day with rates where there was driving', () => {
    const end = new Date(2026, 2, 12, 12);
    const trips = [trip('a', 'd1', new Date(2026, 2, 10, 12).toISOString(), new Date(2026, 2, 10, 14).toISOString())];
    const events = [
      event('1', 'a', 'd1', 'YAWN', { started_at: new Date(2026, 2, 10, 12, 30).toISOString() }),
      event('2', 'a', 'd1', 'YAWN', { started_at: new Date(2026, 2, 10, 13, 0).toISOString() }),
    ];
    const series = dailySeries(trips, events, end, 3);
    expect(series.map((p) => p.day)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
    expect(series.map((p) => p.rate)).toEqual([1, null, null]);
  });
});

describe('risk', () => {
  it('is zero without driving and grows with incidents', () => {
    expect(riskScore({ hours: 0, alerts: 5, microsleeps: 1, phoneUse: 1, fatigueAvg: 50, fatigueMax: 90 })).toBe(0);
    const calm = riskScore({ hours: 10, alerts: 2, microsleeps: 0, phoneUse: 0, fatigueAvg: 10, fatigueMax: 30 });
    const worse = riskScore({ hours: 10, alerts: 60, microsleeps: 3, phoneUse: 10, fatigueAvg: 50, fatigueMax: 90 });
    expect(calm).toBeLessThan(25);
    expect(worse).toBeGreaterThanOrEqual(50);
  });

  it('never exceeds 100', () => {
    expect(riskScore({ hours: 1, alerts: 999, microsleeps: 999, phoneUse: 999, fatigueAvg: 100, fatigueMax: 100 })).toBe(100);
  });

  it('maps scores to levels at 25 and 50', () => {
    expect([24, 25, 49, 50].map(riskLevel)).toEqual(['low', 'medium', 'medium', 'high']);
  });
});

describe('driverTable', () => {
  const members: DbProfile[] = [
    { id: 'd1', company_id: 'c1', role: 'driver', full_name: 'Asha Rao', driver_code: 'D1', active: true, email: null, created_at: '' },
    { id: 'd3', company_id: 'c1', role: 'driver', full_name: null, driver_code: null, active: true, email: null, created_at: '' },
    { id: 'm1', company_id: 'c1', role: 'manager', full_name: 'Boss', driver_code: null, active: true, email: null, created_at: '' },
  ];

  it('includes members without trips and weights average fatigue by duration', () => {
    const rows = driverTable(members, [T1, T2], []);
    expect(rows.map((r) => r.name)).toEqual(['Asha Rao', 'Unnamed driver', 'Former member']);
    expect(rows[0]).toMatchObject({ trips: 1, hours: 2, fatigueAvg: 20, fatigueMax: 40, lastTrip: T1.started_at });
    expect(rows[1]).toMatchObject({ trips: 0, risk: 0, level: 'low', lastTrip: null });
  });
});

describe('phone removed from stand', () => {
  it('is counted per driver and in the fleet figures', () => {
    const events = [
      event('e1', 't1', 'd1', 'DEVICE_REMOVED', { level: 2 }),
      event('e2', 't1', 'd1', 'DEVICE_REMOVED', { level: 2 }),
      event('e3', 't2', 'd2', 'DEVICE_REMOVED', { level: 2 }),
    ];
    expect(computeKpis([T1, T2], events).deviceRemoved).toBe(3);
    expect(statsFor('d1', 'Driver one', [T1, T2], events).deviceRemoved).toBe(2);
  });
});

describe('looking at the phone and offline events', () => {
  const t1 = trip('t1', 'd1', '2026-01-01T08:00:00Z', '2026-01-01T09:00:00Z');

  it('counts looking at the phone as an alert and in its own figure', () => {
    const events = [event('e1', 't1', 'd1', 'LOOKING_AT_PHONE'), event('e2', 't1', 'd1', 'PHONE_USE')];
    const kpis = computeKpis([t1], events);
    expect(kpis.lookingAtPhone).toBe(1);
    expect(kpis.alerts).toBe(2);
    expect(typeBreakdown(events).map((t) => t.type).sort()).toEqual(['LOOKING_AT_PHONE', 'PHONE_USE']);
    expect(statsFor('d1', 'A', [t1], events).lookingAtPhone).toBe(1);
  });

  it('leaves offline events out of every alert count', () => {
    const offline = event('e3', 't1', 'd1', 'OFFLINE', { level: 0 });
    const odd = event('e4', 't1', 'd1', 'OFFLINE', { level: 1 });
    expect(isAlert(offline)).toBe(false);
    expect(isAlert(odd)).toBe(false);
    const kpis = computeKpis([t1], [offline, odd]);
    expect(kpis.alerts).toBe(0);
    expect(kpis.falseAlarmRate).toBeNull();
    expect(typeBreakdown([offline, odd])).toEqual([]);
    expect(dailySeries([t1], [offline, odd], new Date('2026-01-01T12:00:00Z'), 1)[0]?.alerts).toBe(0);
  });
});
