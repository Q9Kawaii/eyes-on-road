import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Baseline, DetectionEvent, Sensitivity } from '../detection/types';

export const DB_NAME = 'eyes-on-road';
export const DB_VERSION = 1;

/** Appearance of the drive screen: follow the system, always light, or always dim. */
export type DriveTheme = 'auto' | 'light' | 'dim';

export interface AppSettings {
  sensitivity: Sensitivity;
  voiceEnabled: boolean;
  /** Alarm and voice volume, 0 to 1. */
  volume: number;
  vibrationEnabled: boolean;
  /** Chosen camera, or null for the default front camera. */
  cameraDeviceId: string | null;
  /** Theme of the drive screen. Every other screen stays light. */
  driveTheme: DriveTheme;
}

/**
 * Version of the calibration baseline. Raise it when the measurements change in a way that
 * makes older baselines inaccurate. Version 2 followed the move to 320 px analysis frames. Version 3 adds the gaze baseline, so gaze is measured relative to the mount. Version 4 adds the open-eye blink score (blinkOpen).
 */
export const BASELINE_VERSION = 4;

export interface StoredBaseline {
  baseline: Baseline;
  /** Baseline schema version. Records written before versioning have none and count as version 1. */
  version?: number;
  /** ISO 8601 timestamp of the calibration. Missing in records written before it was stored. */
  calibratedAt?: string;
}

export interface LocalProfile {
  driverName: string;
  /** ISO 8601 timestamp of the consent, or null when not yet given. */
  consentAt: string | null;
  consentVersion: number;
}

export type TripSource = 'phone' | 'webcam';

export interface TripRecord {
  id: string;
  startedAt: string;
  /** Null while the trip is in progress. */
  endedAt: string | null;
  source: TripSource;
  device: string;
  durationMs: number;
  fatigueMax: number;
  fatigueAvg: number;
  alertCount: number;
  alertsByType: Record<string, number>;
  /**
   * Whether the phone-in-stand detection ran: 'active', or 'unavailable' when the motion sensors were denied or missing.
   * Absent for webcams, where it does not apply. Kept on this device only.
   */
  mountDetection?: 'active' | 'unavailable';
  /** Time without an internet connection during the trip, in stretches of at least 10 s. Absent on older trips. */
  offlineMs?: number;
  /** Number of those stretches. */
  offlinePeriods?: number;
  /** The trip began without a connection. */
  startedOffline?: boolean;
}

export type OutboxKind = 'trip' | 'event' | 'feedback';

export interface OutboxItem {
  /** Unique per record, for example "trip:<uuid>". Re-enqueueing replaces the item. */
  key: string;
  kind: OutboxKind;
  recordId: string;
  tripId: string;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
}

export interface EorDB extends DBSchema {
  /** Out-of-line keys: "app" holds AppSettings, "baseline" holds StoredBaseline. */
  settings: { key: string; value: unknown };
  /** Out-of-line key "local" holds LocalProfile. */
  profile: { key: string; value: LocalProfile };
  trips: { key: string; value: TripRecord; indexes: { 'by-startedAt': string } };
  events: { key: string; value: DetectionEvent; indexes: { 'by-tripId': string } };
  outbox: { key: string; value: OutboxItem; indexes: { 'by-createdAt': number } };
}

export type Db = IDBPDatabase<EorDB>;

let pending: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  pending ??= openDB<EorDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore('settings');
      db.createObjectStore('profile');
      db.createObjectStore('trips', { keyPath: 'id' }).createIndex('by-startedAt', 'startedAt');
      db.createObjectStore('events', { keyPath: 'id' }).createIndex('by-tripId', 'tripId');
      db.createObjectStore('outbox', { keyPath: 'key' }).createIndex('by-createdAt', 'createdAt');
    },
  });
  return pending;
}

/** Closes the cached connection so the next call reopens the database. */
export async function closeDb(): Promise<void> {
  const open = pending;
  pending = null;
  if (open) (await open).close();
}
