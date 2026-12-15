import type { DbEvent, DbTrip, DbTripMinute } from '../../../src/shared/dbTypes';
import { isUsable, type TrendMinute } from '../../../src/shared/fatigueTrend';

/** Alerts that mark drowsiness on the chart. Only confirmed ones: a flagged false alarm is left out. */
const DROWSY_TYPES: ReadonlySet<string> = new Set(['EYES_CLOSED', 'MICROSLEEP', 'HEAD_NOD', 'FATIGUE']);

export interface SeriesPoint {
  minute: number;
  value: number;
}

export interface ChartMarker {
  /** Position in minutes since the trip started. */
  minute: number;
  type: DbEvent['type'];
  kind: 'yawn' | 'alert';
}

export interface FatigueSeries {
  /** Right end of the axis, in minutes. */
  maxMinute: number;
  /** Runs of consecutive minutes: a missing minute, or one with too little of the face, ends a run. */
  current: SeriesPoint[][];
  /** Runs of consecutive minute rows. A missing minute ends a run. */
  trip: SeriesPoint[][];
  markers: ChartMarker[];
}

/** The fields the comparison reads, from minute rows. */
export function toTrendMinutes(rows: readonly DbTripMinute[]): TrendMinute[] {
  return rows.map((row) => ({
    minute: row.minute,
    fatigue: row.fatigue,
    tripFatigue: row.trip_fatigue,
    perclos: row.perclos,
    blinkRate: row.blink_rate,
    yawns: row.yawns,
    drowsyEvents: row.drowsy_events,
    faceShare: row.face_share,
  }));
}

/** Splits points into runs of consecutive minutes, so a gap in the data stays a gap in the line. */
export function runsOf(points: readonly SeriesPoint[]): SeriesPoint[][] {
  const runs: SeriesPoint[][] = [];
  let run: SeriesPoint[] = [];
  for (const point of points) {
    const last = run.at(-1);
    if (last && point.minute - last.minute > 1) {
      runs.push(run);
      run = [];
    }
    run.push(point);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

export function buildFatigueSeries(trip: DbTrip, rows: readonly DbTripMinute[], events: readonly DbEvent[]): FatigueSeries {
  const minutes = toTrendMinutes(rows).sort((a, b) => a.minute - b.minute);
  const origin = Date.parse(trip.started_at);
  const markers: ChartMarker[] = [];
  for (const event of events) {
    const kind = event.type === 'YAWN' ? 'yawn' : DROWSY_TYPES.has(event.type) && event.level >= 1 && !event.false_alarm ? 'alert' : null;
    const at = Date.parse(event.started_at);
    if (!kind || !Number.isFinite(at) || !Number.isFinite(origin)) continue;
    markers.push({ minute: Math.max(0, (at - origin) / 60_000), type: event.type, kind });
  }
  const end = trip.ended_at ? Date.parse(trip.ended_at) : Number.NaN;
  const tripMinutes = Number.isFinite(end) && Number.isFinite(origin) ? (end - origin) / 60_000 : 0;
  const last = minutes.at(-1)?.minute ?? 0;
  const furthest = Math.max(last + 1, tripMinutes, ...markers.map((m) => m.minute));
  return {
    maxMinute: Math.max(1, Math.ceil(furthest)),
    current: runsOf(minutes.filter(isUsable).map((m) => ({ minute: m.minute, value: m.fatigue }))),
    trip: runsOf(minutes.map((m) => ({ minute: m.minute, value: m.tripFatigue }))),
    markers: markers.sort((a, b) => a.minute - b.minute),
  };
}
