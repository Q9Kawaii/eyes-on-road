import type { DbTrip } from '../../../src/shared/dbTypes';
import { tripHours } from './metrics';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** A driver is often offline above this share of trip time in the window... */
export const OFFLINE_SHARE_LIMIT = 0.3;
/** ...or with at least this many trips that started without a connection. */
export const OFFLINE_START_LIMIT = 3;
/** The window for the "Often offline" badge, whatever range is selected. */
export const OFFLINE_WINDOW_DAYS = 30;

export interface OfflineStats {
  /** Driving time of the finished trips, in milliseconds. */
  tripMs: number;
  offlineMs: number;
  /** Offline time as a share of trip time, 0 to 1, or null without finished trips. */
  share: number | null;
  tripsStartedOffline: number;
  /** Offline stretches of at least 10 s. */
  stretches: number;
  /** Trips with at least one offline stretch. */
  tripsAffected: number;
}

/**
 * Offline figures for the given trips. Only finished trips count for the share, since an unfinished trip has no
 * duration yet, and each trip's offline time is capped at its own length.
 */
export function offlineStats(trips: readonly DbTrip[]): OfflineStats {
  let tripMs = 0;
  let offlineMs = 0;
  let started = 0;
  let stretches = 0;
  let affected = 0;
  for (const trip of trips) {
    const length = tripHours(trip) * HOUR_MS;
    if (length > 0) {
      tripMs += length;
      offlineMs += Math.min(Math.max(0, trip.offline_ms), length);
    }
    if (trip.started_offline) started += 1;
    stretches += Math.max(0, trip.offline_periods);
    if (trip.offline_periods > 0) affected += 1;
  }
  return { tripMs, offlineMs, share: tripMs > 0 ? offlineMs / tripMs : null, tripsStartedOffline: started, stretches, tripsAffected: affected };
}

/** True when the trips of the last 30 days show a pattern of driving without a connection. */
export function isOftenOffline(trips: readonly DbTrip[], now: number): boolean {
  const from = now - OFFLINE_WINDOW_DAYS * DAY_MS;
  const recent = trips.filter((trip) => Date.parse(trip.started_at) >= from);
  const stats = offlineStats(recent);
  return (stats.share !== null && stats.share > OFFLINE_SHARE_LIMIT) || stats.tripsStartedOffline >= OFFLINE_START_LIMIT;
}

/** Drivers that are often offline, from trips of any drivers. */
export function oftenOfflineDrivers(trips: readonly DbTrip[], now: number): Set<string> {
  const byDriver = new Map<string, DbTrip[]>();
  for (const trip of trips) {
    const list = byDriver.get(trip.driver_id);
    if (list) list.push(trip);
    else byDriver.set(trip.driver_id, [trip]);
  }
  const out = new Set<string>();
  for (const [driver, list] of byDriver) if (isOftenOffline(list, now)) out.add(driver);
  return out;
}
