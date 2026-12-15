import { describe, expect, it } from 'vitest';
import type { DetectionEvent } from '../detection/types';
import type { TripRecord } from '../storage/db';
import { toEventRow, toMinuteRow, toTripRow } from './rows';

const CONTEXT = { userId: 'driver-1', companyId: 'company-1' };

const TRIP: TripRecord = {
  id: 'trip-1',
  startedAt: '2026-01-01T08:00:00.000Z',
  endedAt: '2026-01-01T09:00:00.000Z',
  source: 'phone',
  device: 'Phone',
  durationMs: 3_600_000,
  fatigueMax: 40,
  fatigueAvg: 20,
  alertCount: 2,
  alertsByType: {},
};

describe('toTripRow', () => {
  it('carries the offline summary', () => {
    const row = toTripRow({ ...TRIP, offlineMs: 61_234.6, offlinePeriods: 2, startedOffline: true }, CONTEXT);
    expect(row).toMatchObject({ offline_ms: 61_235, offline_periods: 2, started_offline: true });
  });

  it('defaults the offline summary for trips recorded before it existed', () => {
    expect(toTripRow(TRIP, CONTEXT)).toMatchObject({ offline_ms: 0, offline_periods: 0, started_offline: false });
  });

  it('never sends negative offline values', () => {
    expect(toTripRow({ ...TRIP, offlineMs: -5, offlinePeriods: -1 }, CONTEXT)).toMatchObject({ offline_ms: 0, offline_periods: 0 });
  });

  it('contains summary figures only', () => {
    expect(Object.keys(toTripRow(TRIP, CONTEXT)).sort()).toEqual(
      ['alert_count', 'company_id', 'device', 'driver_id', 'ended_at', 'fatigue_score_avg', 'fatigue_score_max', 'id', 'offline_ms', 'offline_periods', 'source', 'started_at', 'started_offline'],
    );
  });
});

describe('toEventRow', () => {
  it('keeps the reason of an offline event', () => {
    const event: DetectionEvent = {
      id: 'event-1',
      tripId: 'trip-1',
      type: 'OFFLINE',
      level: 0,
      startedAt: '2026-01-01T08:10:00.000Z',
      durationMs: 42_000.4,
      metrics: { reason: 'unreachable' },
    };
    expect(toEventRow(event, CONTEXT)).toMatchObject({ type: 'OFFLINE', level: 0, duration_ms: 42_000, metrics: { reason: 'unreachable' } });
  });
});

describe('toMinuteRow', () => {
  const stored = { tripId: 't1', minute: 3, driverId: 'old', at: '2026-01-01T00:03:00.000Z', fatigue: 40.6, tripFatigue: 55, perclos: 0.2, blinkRate: 14.5, yawns: 2, drowsyEvents: 1, faceShare: 0.9 };

  it('uses the account of the session and keeps the numbers', () => {
    expect(toMinuteRow(stored, { userId: 'u', companyId: 'c' })).toEqual({
      trip_id: 't1', minute: 3, company_id: 'c', driver_id: 'u', at: '2026-01-01T00:03:00.000Z',
      fatigue: 41, trip_fatigue: 55, perclos: 0.2, blink_rate: 14.5, yawns: 2, drowsy_events: 1, face_share: 0.9,
    });
  });

  it('clamps values to the table checks and never sends NaN', () => {
    const row = toMinuteRow({ ...stored, minute: 9999, fatigue: 140, tripFatigue: -3, perclos: 4, blinkRate: 900, yawns: 99999, drowsyEvents: Number.NaN, faceShare: -1 }, { userId: 'u', companyId: 'c' });
    expect(row).toMatchObject({ minute: 2880, fatigue: 100, trip_fatigue: 0, perclos: 1, blink_rate: 200, yawns: 32767, drowsy_events: 0, face_share: 0 });
  });
});
