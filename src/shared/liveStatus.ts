import type { AlertLevel, DetectionEventType } from '../detection/types';
import type { LookAtPhoneState } from '../detection/lookAtPhone';
import type { Trend } from './fatigueTrend';

/** How often the driver app writes its live status. */
export const LIVE_INTERVAL_MS = 2000;
/** A status older than this is no longer live. */
export const LIVE_STALE_MS = 15_000;
/** The dashboard keeps showing stopped sessions for this long. */
export const LIVE_RECENT_MS = 12 * 3_600_000;
/** The status row must stay small: it is rewritten every couple of seconds. */
export const LIVE_READINGS_MAX_BYTES = 2048;

/** 'background': the app is hidden (screen off or another app). 'closed': the app was closed mid-trip. */
export type LiveState = 'driving' | 'calibrating' | 'paused' | 'background' | 'closed' | 'ended';
export type StandReading = 'mounted' | 'calibrating' | 'removed' | 'unavailable' | 'off';

export interface LiveEventBrief {
  /** Event type. */
  type: DetectionEventType;
  level: AlertLevel;
  /** ISO time the event began. */
  at: string;
}

/**
 * Detector readouts the driver app shows on its live monitor. Numbers only: no video, no images and no
 * location. Live pictures, when an employer enables them, are a separate table (live_pictures). Keys are short because the row is rewritten every two seconds.
 */
export interface LiveReadings {
  /** Fatigue score, 0 to 100. */
  fatigue: number;
  /** Trip fatigue, 0 to 100: evidence over the whole trip, fading slowly. Missing in rows from older app versions. */
  trip: number;
  /** Recent minutes against 30 minutes earlier. Missing in older rows. */
  trend: Trend;
  /** A plain sentence comparing past and present, empty until a few minutes of the trip exist. Missing in older rows. */
  note: string;
  /** Types of the events that are open right now. */
  alerts: DetectionEventType[];
  face: boolean;
  eyesClosed: boolean;
  /** Eye aspect ratio, or null without a face. */
  ear: number | null;
  /** EAR below which the eyes count as closed on their own. */
  earLimit: number;
  /** Mean eye-blink blendshape score, 0 to 1, or null without a face. */
  blink: number | null;
  /** Blink score at or above which the eyes count as closed (together with a lowered EAR). */
  blinkLimit: number;
  /** What closed the eyes: the blink score with a lowered EAR, or a very low EAR alone. Null when open. */
  closedBy: 'blink' | 'ear' | null;
  /** Blinks per minute, or null while there is too little data. */
  blinkRate: number | null;
  perclos: number;
  /** Head yaw and pitch relative to the calibrated baseline, in degrees. */
  yaw: number;
  pitch: number;
  /** Eye direction relative to the calibrated baseline, 0 to 2. */
  gaze: number;
  lookAway: boolean;
  lookPhone: LookAtPhoneState;
  /** False when the road view is near the camera axis, so looking at the mounted screen cannot be detected. */
  lookScreenOk: boolean;
  /** Eye direction below the road baseline; negative is down. */
  gazeDown: number;
  /** A phone is in view of the camera. */
  phone: boolean;
  stand: StandReading;
  /** Angle from the stand reference, in degrees, or null. */
  standAngle: number | null;
  /** Camera luminance, 0 to 255, or null. */
  light: number | null;
  lowLight: boolean;
  blocked: boolean;
  fps: number;
  /** Battery level in percent, or null where the browser does not report it. */
  battery: number | null;
  charging: boolean;
  /** Speed in km/h, when the app knows it. */
  speed: number | null;
  /** The driver app reports having no connection. */
  offline: boolean;
  /** The five most recent events, newest first. */
  events: LiveEventBrief[];
}

/** Row of public.live_status as the dashboard reads it. */
export interface DbLiveStatus {
  driver_id: string;
  company_id: string;
  trip_id: string | null;
  state: LiveState;
  readings: Partial<LiveReadings>;
  started_at: string | null;
  updated_at: string;
}

export type LiveClass = 'live' | 'stale' | 'ended';

/**
 * Whether a status row shows a driver who is live now. A row that is not ended but has not been updated for
 * LIVE_STALE_MS is stale: the app lost its connection, was closed, or the phone went to sleep.
 */
export function classifyLive(row: Pick<DbLiveStatus, 'state' | 'updated_at'>, now: number): LiveClass {
  if (row.state === 'ended') return 'ended';
  const age = ageMs(row.updated_at, now);
  return age !== null && age <= LIVE_STALE_MS ? 'live' : 'stale';
}

/** Milliseconds since the row was last updated, never negative, or null for an unreadable time. */
export function ageMs(updatedAt: string, now: number): number | null {
  const at = Date.parse(updatedAt);
  return Number.isFinite(at) ? Math.max(0, now - at) : null;
}

/** "3 s ago", "2 min ago" or "1 h ago". */
export function formatAge(age: number | null): string {
  if (age === null) return 'unknown';
  const seconds = Math.floor(age / 1000);
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

export interface LiveSplit<T extends Pick<DbLiveStatus, 'state' | 'updated_at'>> {
  live: T[];
  recent: T[];
}

/** Splits rows into drivers live now (newest first) and recent sessions that stopped within LIVE_RECENT_MS. */
export function splitLive<T extends Pick<DbLiveStatus, 'state' | 'updated_at'>>(rows: readonly T[], now: number): LiveSplit<T> {
  const live: T[] = [];
  const recent: T[] = [];
  for (const row of rows) {
    const kind = classifyLive(row, now);
    if (kind === 'live') live.push(row);
    else {
      const age = ageMs(row.updated_at, now);
      if (age !== null && age <= LIVE_RECENT_MS) recent.push(row);
    }
  }
  const newest = (a: T, b: T): number => Date.parse(b.updated_at) - Date.parse(a.updated_at);
  return { live: live.sort(newest), recent: recent.sort(newest) };
}
