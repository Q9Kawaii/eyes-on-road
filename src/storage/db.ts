import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Baseline, DetectionEvent, Sensitivity } from '../detection/types';

export const DB_NAME = 'eyes-on-road';
/** Version 2 adds the per-minute history of a trip. */
export const DB_VERSION = 2;

/** Appearance of the drive screen: follow the system, always light, or always dim. */
export type DriveTheme = 'auto' | 'light' | 'dim';

export interface AppSettings {
  sensitivity: Sensitivity;
  voiceEnabled: boolean;
  /** Alarm and voice volume, 0 to 1. */
  volume: number;
  vibrationEnabled: boolean;
  /** The employer lets low quality live pictures of the driver go to the dashboard during trips. Off until staff turn it on. */
  livePictures: boolean;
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

export type OutboxKind = 'trip' | 'event' | 'feedback' | 'minutes';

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

/** One minute of a trip, as kept on the device. Mirrors the trip_minutes table. */
export interface StoredMinute {
  tripId: string;
  /** Whole minutes since the trip started. */
  minute: number;
  /** The driver who drove it. Minutes are sent only under this account. */
  driverId: string;
  /** ISO time the minute began. */
  at: string;
  fatigue: number;
  tripFatigue: number;
  perclos: number | null;
  blinkRate: number | null;
  yawns: number;
  drowsyEvents: number;
  faceShare: number;
  /** Set once the server has the minute. */
  sent?: boolean;
}

export interface EorDB extends DBSchema {
  /** Out-of-line keys: "app" holds AppSettings, "baseline" holds StoredBaseline. */
  settings: { key: string; value: unknown };
  /** Out-of-line key "local" holds LocalProfile. */
  profile: { key: string; value: LocalProfile };
  trips: { key: string; value: TripRecord; indexes: { 'by-startedAt': string } };
  events: { key: string; value: DetectionEvent; indexes: { 'by-tripId': string } };
  outbox: { key: string; value: OutboxItem; indexes: { 'by-createdAt': number } };
  minutes: { key: [string, number]; value: StoredMinute; indexes: { 'by-tripId': string } };
}

export type Db = IDBPDatabase<EorDB>;

let pending: Promise<Db> | null = null;
const blockedListeners = new Set<() => void>();

/**
 * Called when an upgrade has to wait because another tab still has an older version of the database open.
 * The upgrade continues by itself once that tab is closed. Returns a function that removes the listener.
 */
export function onDbBlocked(listener: () => void): () => void {
  blockedListeners.add(listener);
  return () => blockedListeners.delete(listener);
}

/**
 * Creates the stores of each version in turn, so a database at version 1 keeps all its data and only gains
 * what is new. Never delete or recreate an existing store here.
 */
export function upgradeDb(db: IDBPDatabase<EorDB>, oldVersion: number): void {
  if (oldVersion < 1) {
    db.createObjectStore('settings');
    db.createObjectStore('profile');
    db.createObjectStore('trips', { keyPath: 'id' }).createIndex('by-startedAt', 'startedAt');
    db.createObjectStore('events', { keyPath: 'id' }).createIndex('by-tripId', 'tripId');
    db.createObjectStore('outbox', { keyPath: 'key' }).createIndex('by-createdAt', 'createdAt');
  }
  if (oldVersion < 2) {
    db.createObjectStore('minutes', { keyPath: ['tripId', 'minute'] }).createIndex('by-tripId', 'tripId');
  }
}

export function getDb(): Promise<Db> {
  pending ??= openDB<EorDB>(DB_NAME, DB_VERSION, {
    upgrade: (db, oldVersion) => upgradeDb(db, oldVersion),
    blocked: () => {
      for (const listener of blockedListeners) listener();
    },
    // A newer version of the app in another tab wants to upgrade: let go of the database so it can.
    blocking: () => void closeDb(),
    terminated: () => {
      pending = null;
    },
  }).catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
}

/** Closes the cached connection so the next call reopens the database. */
export async function closeDb(): Promise<void> {
  const open = pending;
  pending = null;
  try {
    if (open) (await open).close();
  } catch {
    // The open itself failed, so there is nothing to close.
  }
}
