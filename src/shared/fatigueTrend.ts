/**
 * Past versus present: compares the latest minutes of a trip with its start and with half an hour earlier.
 * Pure, and shared by the driver app and the dashboard.
 *
 * Thresholds are starting values to be tuned on real drives, like the fatigue weights themselves.
 */

/** The fields of a minute record that the comparison reads. */
export interface TrendMinute {
  /** Whole minutes since the trip started. */
  minute: number;
  /** Mean current fatigue score of the minute, 0 to 100. */
  fatigue: number;
  /** Trip fatigue at the end of the minute, 0 to 100. */
  tripFatigue: number;
  perclos: number | null;
  blinkRate: number | null;
  yawns: number;
  drowsyEvents?: number;
  /** Share of the minute with a visible face, 0 to 1. */
  faceShare: number;
}

export const TREND = {
  /** Length of each compared window, in minutes. */
  windowMinutes: 10,
  /** The earlier window ends this many minutes before the latest minute. */
  earlierOffsetMinutes: 30,
  /** A minute with less of the face than this is thin data, not a calm minute. */
  minFaceShare: 0.5,
  /** A window needs at least this many usable minutes. */
  minUsableMinutes: 5,
  /** Mean fatigue below this, with PERCLOS below `calmPerclos`, counts as calm. */
  calmFatigue: 25,
  calmPerclos: 0.12,
  /** Trip fatigue at or above this is still elevated. */
  elevatedTrip: 25,
  /** Trip fatigue at or above this is high. */
  highTrip: 50,
  /** A change in mean fatigue of at least this many points is a trend. */
  trendDelta: 8,
  /** A minute shows signs of fatigue with at least this fatigue or PERCLOS, or any yawn or drowsiness event. */
  signFatigue: 40,
  signPerclos: 0.15,
} as const;

/** The sentence for a calm driver whose trip fatigue is low too. */
export const CALM_SENTENCE = 'Calm, with no recent signs of fatigue.';

export interface WindowStats {
  /** First and last minute number of the window. */
  from: number;
  to: number;
  /** Mean fatigue score over the usable minutes. */
  fatigue: number;
  /** Mean PERCLOS, or null when no minute had one. */
  perclos: number | null;
  /** Mean blink rate, or null when no minute had one. */
  blinkRate: number | null;
  /** Yawns in the window. */
  yawns: number;
  /** Minutes with enough of the face to count. */
  usable: number;
}

export type Trend = 'rising' | 'steady' | 'falling' | 'unknown';

export interface FatigueComparison {
  /** The latest 10 minutes. */
  now: WindowStats | null;
  /** The first 10 minutes. */
  start: WindowStats | null;
  /** The 10 minutes ending 30 minutes before the latest. */
  earlier: WindowStats | null;
  trend: Trend;
  /** Trip fatigue of the latest minute, or null without minutes. */
  tripFatigue: number | null;
  sentence: string;
}

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Minutes with a visible face for long enough to say anything about the driver. */
export function isUsable(minute: TrendMinute): boolean {
  return finite(minute.faceShare) && minute.faceShare >= TREND.minFaceShare && finite(minute.fatigue);
}

function windowStats(minutes: readonly TrendMinute[], from: number, to: number): WindowStats | null {
  const inside = minutes.filter((m) => m.minute >= from && m.minute <= to);
  const usable = inside.filter(isUsable);
  if (usable.length < TREND.minUsableMinutes) return null;
  const perclos = usable.map((m) => m.perclos).filter(finite);
  const blink = usable.map((m) => m.blinkRate).filter(finite);
  return {
    from,
    to,
    fatigue: mean(usable.map((m) => m.fatigue)),
    perclos: perclos.length > 0 ? mean(perclos) : null,
    blinkRate: blink.length > 0 ? mean(blink) : null,
    yawns: inside.reduce((sum, m) => sum + (finite(m.yawns) ? m.yawns : 0), 0),
    usable: usable.length,
  };
}

/** Calm: low fatigue and low PERCLOS over the window. */
export function isCalm(stats: WindowStats): boolean {
  return stats.fatigue < TREND.calmFatigue && (stats.perclos ?? 0) < TREND.calmPerclos;
}

function showsSigns(minute: TrendMinute): boolean {
  return minute.yawns > 0 || (minute.drowsyEvents ?? 0) > 0 || minute.fatigue >= TREND.signFatigue || (minute.perclos ?? 0) >= TREND.signPerclos;
}

function trendOf(now: WindowStats, reference: WindowStats | null): Trend {
  if (!reference) return 'unknown';
  const delta = now.fatigue - reference.fatigue;
  if (delta >= TREND.trendDelta) return 'rising';
  if (delta <= -TREND.trendDelta) return 'falling';
  return 'steady';
}

/** Compares the latest minutes of a trip with its start and with 30 minutes earlier. */
export function compareFatigue(input: readonly TrendMinute[]): FatigueComparison {
  const minutes = input.filter((m) => Number.isInteger(m.minute) && m.minute >= 0).sort((a, b) => a.minute - b.minute);
  const last = minutes.at(-1);
  const first = minutes[0];
  if (!last || !first) return { now: null, start: null, earlier: null, trend: 'unknown', tripFatigue: null, sentence: 'No minute history was recorded for this trip.' };

  const w = TREND.windowMinutes;
  const nowFrom = last.minute - w + 1;
  const now = windowStats(minutes, nowFrom, last.minute);
  // Windows that would overlap the latest one are not compared with it.
  const start = first.minute + w - 1 < nowFrom ? windowStats(minutes, first.minute, first.minute + w - 1) : null;
  const earlierTo = last.minute - TREND.earlierOffsetMinutes;
  const earlier = earlierTo - w + 1 >= first.minute ? windowStats(minutes, earlierTo - w + 1, earlierTo) : null;

  // Without either, the ten minutes right before the latest window still show where the driver came from.
  const before = now && !start && !earlier ? windowStats(minutes, nowFrom - w, nowFrom - 1) : null;
  const reference = earlier ? { stats: earlier, label: '30 minutes ago' } : start ? { stats: start, label: 'at the start' } : before ? { stats: before, label: 'earlier in the trip' } : null;
  const trend = now ? trendOf(now, reference?.stats ?? null) : 'unknown';
  const tripFatigue = finite(last.tripFatigue) ? Math.round(last.tripFatigue) : null;

  return { now, start, earlier, trend, tripFatigue, sentence: describe(minutes, last, now, reference?.label ?? null, trend, tripFatigue) };
}

function describe(
  minutes: readonly TrendMinute[],
  last: TrendMinute,
  now: WindowStats | null,
  against: string | null,
  trend: Trend,
  tripFatigue: number | null,
): string {
  const elevated = tripFatigue !== null && tripFatigue >= TREND.elevatedTrip;
  if (!now) {
    // Thin data is never read as calm.
    return elevated
      ? 'Not enough recent data to compare. Trip fatigue is elevated.'
      : 'Not enough recent data to compare.';
  }
  if (isCalm(now)) {
    // A single sign inside the latest window can leave its averages calm, so the whole trip is searched.
    const sign = [...minutes].reverse().find(showsSigns);
    const ago = sign ? last.minute - sign.minute : null;
    if (ago !== null && (elevated || ago < TREND.windowMinutes)) {
      return ago < 1 ? 'Mostly calm, but showed signs of fatigue in the last minute.' : `Calm now, but showed signs of fatigue ${ago} min ago.`;
    }
    if (!elevated) return CALM_SENTENCE;
    return 'Calm now, but fatigue from earlier has not worn off.';
  }
  const high = tripFatigue !== null && tripFatigue >= TREND.highTrip;
  const tail = high ? ' Trip fatigue is high.' : '';
  if (!against || trend === 'unknown') return `Showing signs of fatigue.${tail}`;
  if (trend === 'rising') return `More tired than ${against}.${tail}`;
  if (trend === 'falling') return `Less tired than ${against}, but still showing signs of fatigue.${tail}`;
  return `Showing signs of fatigue, much as ${against}.${tail}`;
}

/** Plain words for a trend. */
export function trendLabel(trend: Trend): string {
  switch (trend) {
    case 'rising':
      return 'Rising';
    case 'falling':
      return 'Falling';
    case 'steady':
      return 'Steady';
    default:
      return 'Unknown';
  }
}
