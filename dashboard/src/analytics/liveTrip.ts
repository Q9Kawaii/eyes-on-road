import type { LiveReadings } from '../../../src/shared/liveStatus';
import { trendLabel, type Trend } from '../../../src/shared/fatigueTrend';

export interface LiveTrip {
  /** Trip fatigue, or null when the driver app is an older version that does not send it. */
  trip: number | null;
  /** Trend in words, or null when unknown or missing. */
  trend: string | null;
  /** The sentence, or an empty string. */
  note: string;
}

const TRENDS: readonly Trend[] = ['rising', 'steady', 'falling'];

/** Reads the trip fatigue fields of a status row. Rows from older app versions lack them, so every field is checked. */
export function liveTrip(readings: Partial<LiveReadings>): LiveTrip {
  const trip = typeof readings.trip === 'number' && Number.isFinite(readings.trip) ? Math.min(100, Math.max(0, Math.round(readings.trip))) : null;
  const known = TRENDS.find((t) => t === readings.trend);
  return {
    trip,
    trend: known ? trendLabel(known) : null,
    note: typeof readings.note === 'string' ? readings.note.trim() : '',
  };
}

/** "Trip fatigue 31, falling", or an empty string when the app does not report it. */
export function tripSummary(readings: Partial<LiveReadings>): string {
  const { trip, trend } = liveTrip(readings);
  if (trip === null) return '';
  return `Trip fatigue ${trip}${trend ? `, ${trend.toLowerCase()}` : ''}`;
}
