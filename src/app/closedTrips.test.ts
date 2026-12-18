import { describe, expect, it } from 'vitest';
import type { TripRecord } from '../storage/db';
import { appClosedEvent, countAppClosed } from './closedTrips';

const trip: TripRecord = {
  id: 't1',
  startedAt: '2026-01-01T10:00:00.000Z',
  endedAt: '2026-01-01T10:07:00.000Z',
  source: 'phone',
  device: 'Camera',
  durationMs: 420_000,
  fatigueMax: 10,
  fatigueAvg: 5,
  alertCount: 2,
  alertsByType: { YAWN: 2 },
};

describe('appClosedEvent', () => {
  it('sits at the last heartbeat with an unknown duration', () => {
    expect(appClosedEvent(trip, 'e1')).toEqual({
      id: 'e1',
      tripId: 't1',
      type: 'APP_CLOSED',
      level: 1,
      startedAt: '2026-01-01T10:07:00.000Z',
      durationMs: 0,
      metrics: {},
    });
  });

  it('falls back to the start when the trip has no end', () => {
    expect(appClosedEvent({ ...trip, endedAt: null }, 'e').startedAt).toBe(trip.startedAt);
  });
});

describe('countAppClosed', () => {
  it('adds the event to the trip counts without changing the input', () => {
    const next = countAppClosed(trip);
    expect(next.alertCount).toBe(3);
    expect(next.alertsByType).toEqual({ YAWN: 2, APP_CLOSED: 1 });
    expect(trip.alertCount).toBe(2);
  });
});
