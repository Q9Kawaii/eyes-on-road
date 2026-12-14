import type { TripSummary } from '../detection/engine';
import type { DetectionEvent } from '../detection/types';
import type { TripRecord, TripSource } from '../storage/db';
import { countByType } from '../storage/trips';

export interface TripRecordInput {
  id: string;
  startedAt: string;
  endedAt: string | null;
  source: TripSource;
  device: string;
  durationMs: number;
  summary: TripSummary;
  events: readonly DetectionEvent[];
}

export function buildTripRecord(input: TripRecordInput): TripRecord {
  return {
    id: input.id,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    source: input.source,
    device: input.device,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    fatigueMax: input.summary.fatigueMax,
    fatigueAvg: input.summary.fatigueAvg,
    alertCount: input.summary.alertCount,
    alertsByType: countByType(input.events),
  };
}

/** Fatigue score at or above which a break is recommended. */
export const BREAK_MAX_SCORE = 60;
export const BREAK_AVG_SCORE = 40;
/** A trip longer than this without a pause also warrants a rest reminder. */
export const LONG_TRIP_MS = 2 * 60 * 60_000;

/** Advice shown after a trip, or null when nothing stands out. */
export function breakSuggestion(trip: Pick<TripRecord, 'fatigueMax' | 'fatigueAvg' | 'durationMs' | 'alertsByType'>): string | null {
  if ((trip.alertsByType.MICROSLEEP ?? 0) > 0) {
    return 'A microsleep was detected. Do not continue driving until you have rested. Take a break of at least 20 minutes.';
  }
  if (trip.fatigueMax >= BREAK_MAX_SCORE || trip.fatigueAvg >= BREAK_AVG_SCORE) {
    return 'Your fatigue score was high. Take a break before your next drive, and rest if you feel tired.';
  }
  if (trip.durationMs >= LONG_TRIP_MS) {
    return 'This was a long drive. Take a break of at least 15 minutes before driving again.';
  }
  return null;
}
