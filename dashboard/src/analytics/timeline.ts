import type { DetectionEventType } from '../../../src/detection/types';
import { EVENT_TYPES, type DbEvent, type DbTrip } from '../../../src/shared/dbTypes';
import { TYPE_ORDER } from './eventCategories';

export interface TimelineItem {
  event: DbEvent;
  lane: number;
  /** Milliseconds from the start of the trip. */
  startMs: number;
  endMs: number;
}

export interface TimelineLayout {
  durationMs: number;
  lanes: DetectionEventType[];
  items: TimelineItem[];
}

const LANE_ORDER: readonly DetectionEventType[] = [...TYPE_ORDER, ...EVENT_TYPES.filter((type) => !TYPE_ORDER.includes(type))];

/**
 * Places events on a shared time axis, one lane per event type present, grouped by category. The axis spans the
 * trip and every event in `extent` (all events by default), so hiding some events with a filter does not rescale it.
 */
export function timelineLayout(trip: DbTrip, events: readonly DbEvent[], extent: readonly DbEvent[] = events): TimelineLayout {
  const origin = new Date(trip.started_at).getTime();
  const present = new Set(events.map((event) => event.type));
  const lanes = LANE_ORDER.filter((type) => present.has(type));
  const items = events.map((event) => {
    const startMs = Math.max(0, new Date(event.started_at).getTime() - origin);
    return { event, lane: lanes.indexOf(event.type), startMs, endMs: startMs + Math.max(0, event.duration_ms) };
  });
  const tripEnd = trip.ended_at ? new Date(trip.ended_at).getTime() - origin : 0;
  const extentEnd = extent.map((event) => Math.max(0, new Date(event.started_at).getTime() - origin) + Math.max(0, event.duration_ms));
  const durationMs = Math.max(tripEnd, ...items.map((item) => item.endMs), ...extentEnd, 1000);
  return { durationMs, lanes, items };
}

const STEPS_S = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14_400];

/** Tick positions in milliseconds, aiming for about six labels. */
export function timeTicks(durationMs: number): number[] {
  const wanted = durationMs / 1000 / 6;
  const step = (STEPS_S.find((s) => s >= wanted) ?? STEPS_S[STEPS_S.length - 1] ?? 14_400) * 1000;
  const out: number[] = [];
  for (let t = 0; t <= durationMs; t += step) out.push(t);
  return out;
}

/** Elapsed time label such as 0:45 or 1:02:30. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pair = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pair(m)}:${pair(s)}` : `${m}:${pair(s)}`;
}
