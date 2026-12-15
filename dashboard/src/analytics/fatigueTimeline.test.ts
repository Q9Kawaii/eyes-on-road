import { describe, expect, it } from 'vitest';
import type { DbEvent, DbTrip, DbTripMinute } from '../../../src/shared/dbTypes';
import { buildFatigueSeries, runsOf, toTrendMinutes } from './fatigueTimeline';

const TRIP = { id: 't', started_at: '2026-03-10T12:00:00.000Z', ended_at: '2026-03-10T12:30:00.000Z' } as DbTrip;

function row(minute: number, over: Partial<DbTripMinute> = {}): DbTripMinute {
  return { trip_id: 't', minute, at: '', fatigue: 10, trip_fatigue: 20, perclos: 0.05, blink_rate: 15, yawns: 0, drowsy_events: 0, face_share: 1, ...over };
}

function event(type: DbEvent['type'], at: string, over: Partial<DbEvent> = {}): DbEvent {
  return { id: `${type}${at}`, type, started_at: at, duration_ms: 1000, level: 2, false_alarm: false, ...over } as DbEvent;
}

describe('runsOf', () => {
  it('keeps consecutive minutes together and starts a new run at a gap', () => {
    const runs = runsOf([0, 1, 2, 5, 6, 9].map((minute) => ({ minute, value: minute })));
    expect(runs.map((r) => r.map((p) => p.minute))).toEqual([[0, 1, 2], [5, 6], [9]]);
    expect(runsOf([])).toEqual([]);
  });
});

describe('buildFatigueSeries', () => {
  it('shows missing minutes as gaps in both lines', () => {
    const series = buildFatigueSeries(TRIP, [row(0), row(1), row(4), row(5)], []);
    expect(series.current.map((r) => r.map((p) => p.minute))).toEqual([[0, 1], [4, 5]]);
    expect(series.trip.map((r) => r.map((p) => p.minute))).toEqual([[0, 1], [4, 5]]);
  });

  it('shows a minute with little of the face as a gap in the current line, not as calm', () => {
    const series = buildFatigueSeries(TRIP, [row(0), row(1, { face_share: 0.1, fatigue: 0 }), row(2)], []);
    expect(series.current.map((r) => r.map((p) => p.minute))).toEqual([[0], [2]]);
    expect(series.trip.map((r) => r.map((p) => p.minute))).toEqual([[0, 1, 2]]);
  });

  it('marks yawns and confirmed drowsiness alerts at their time in minutes', () => {
    const series = buildFatigueSeries(TRIP, [row(0)], [
      event('YAWN', '2026-03-10T12:03:00.000Z', { level: 0 }),
      event('EYES_CLOSED', '2026-03-10T12:05:30.000Z'),
      event('MICROSLEEP', '2026-03-10T12:06:00.000Z', { false_alarm: true }),
      event('LOOK_AWAY', '2026-03-10T12:07:00.000Z'),
      event('FATIGUE', '2026-03-10T12:08:00.000Z', { level: 1 }),
    ]);
    expect(series.markers).toEqual([
      { minute: 3, type: 'YAWN', kind: 'yawn' },
      { minute: 5.5, type: 'EYES_CLOSED', kind: 'alert' },
      { minute: 8, type: 'FATIGUE', kind: 'alert' },
    ]);
  });

  it('runs the axis to the end of an ended trip, and to the last data otherwise', () => {
    expect(buildFatigueSeries(TRIP, [row(0), row(3)], []).maxMinute).toBe(30);
    expect(buildFatigueSeries({ ...TRIP, ended_at: null }, [row(0), row(3)], []).maxMinute).toBe(4);
    expect(buildFatigueSeries({ ...TRIP, ended_at: null }, [], []).maxMinute).toBe(1);
  });

  it('maps rows for the comparison', () => {
    expect(toTrendMinutes([row(2, { trip_fatigue: 33, blink_rate: null })])[0]).toMatchObject({ minute: 2, tripFatigue: 33, blinkRate: null, faceShare: 1 });
  });
});
