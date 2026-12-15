import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeCarryOver, restoreCarryOver } from '../detection/tripFatigue';
import { loadCarryOver, saveCarryOver } from './carry';
import { closeDb, DB_NAME, DB_VERSION, getDb, onDbBlocked, type StoredMinute, type TripRecord } from './db';
import { deleteAllLocalData, exportLocalData } from './dataExport';
import { listMinutes, listUnsentMinutes, markMinutesSent, saveMinutes } from './minutes';
import { deleteTrip, saveEvent, saveTrip } from './trips';

function minute(tripId: string, n: number, over: Partial<StoredMinute> = {}): StoredMinute {
  return { tripId, minute: n, driverId: 'd1', at: '2026-01-01T00:00:00.000Z', fatigue: 10, tripFatigue: 20, perclos: 0.05, blinkRate: 14, yawns: 0, drowsyEvents: 0, faceShare: 1, ...over };
}

function trip(id: string): TripRecord {
  return { id, startedAt: '2026-01-01T00:00:00.000Z', endedAt: null, source: 'phone', device: 'test', durationMs: 1000, fatigueMax: 1, fatigueAvg: 1, alertCount: 0, alertsByType: {} };
}

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('upgrade from version 1', () => {
  it('keeps every existing record and adds the minutes store', async () => {
    // A database exactly as version 1 created it, with data in every store.
    const old = await openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore('settings');
        db.createObjectStore('profile');
        db.createObjectStore('trips', { keyPath: 'id' }).createIndex('by-startedAt', 'startedAt');
        db.createObjectStore('events', { keyPath: 'id' }).createIndex('by-tripId', 'tripId');
        db.createObjectStore('outbox', { keyPath: 'key' }).createIndex('by-createdAt', 'createdAt');
      },
    });
    await old.put('settings', { sensitivity: 'high' }, 'app');
    await old.put('settings', { baseline: { earOpen: 0.3 }, version: 4 }, 'baseline');
    await old.put('profile', { driverName: 'A', consentAt: '2026-01-01T00:00:00.000Z', consentVersion: 2 }, 'local');
    await old.put('trips', trip('t1'));
    await old.put('trips', trip('t2'));
    await old.put('events', { id: 'e1', tripId: 't1', type: 'YAWN', level: 0, startedAt: '2026-01-01T00:00:05.000Z', durationMs: 1, metrics: {} });
    await old.put('outbox', { key: 'trip:t1', kind: 'trip', recordId: 't1', tripId: 't1', createdAt: 5, attempts: 2, nextAttemptAt: 0 });
    old.close();

    const db = await getDb();
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(['events', 'minutes', 'outbox', 'profile', 'settings', 'trips']);
    expect(await db.get('settings', 'app')).toEqual({ sensitivity: 'high' });
    expect(await db.get('settings', 'baseline')).toEqual({ baseline: { earOpen: 0.3 }, version: 4 });
    expect(await db.get('profile', 'local')).toMatchObject({ driverName: 'A', consentVersion: 2 });
    expect((await db.getAll('trips')).map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect(await db.getAllFromIndex('trips', 'by-startedAt')).toHaveLength(2);
    expect(await db.getAllFromIndex('events', 'by-tripId', 't1')).toHaveLength(1);
    expect(await db.get('outbox', 'trip:t1')).toMatchObject({ attempts: 2 });
    expect(await db.getAll('minutes')).toEqual([]);

    await saveMinutes([minute('t1', 0)]);
    expect(await listMinutes('t1')).toHaveLength(1);
  });

  it('creates a fresh database at the current version with every store', async () => {
    const db = await getDb();
    expect([...db.objectStoreNames].sort()).toEqual(['events', 'minutes', 'outbox', 'profile', 'settings', 'trips']);
  });

  it('reports when an older tab holds the database open, and finishes once it lets go', async () => {
    const old = await openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore('settings');
        db.createObjectStore('profile');
        db.createObjectStore('trips', { keyPath: 'id' }).createIndex('by-startedAt', 'startedAt');
        db.createObjectStore('events', { keyPath: 'id' }).createIndex('by-tripId', 'tripId');
        db.createObjectStore('outbox', { keyPath: 'key' }).createIndex('by-createdAt', 'createdAt');
      },
    });
    await old.put('trips', trip('t1'));
    let blocked = 0;
    onDbBlocked(() => {
      blocked += 1;
    });
    const opening = getDb();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(blocked).toBe(1);
    old.close();
    const db = await opening;
    expect(db.version).toBe(DB_VERSION);
    expect(await db.get('trips', 't1')).toBeTruthy();
  });
});

describe('minute storage', () => {
  it('stores minutes in order and writes each only once', async () => {
    await saveMinutes([minute('t1', 1), minute('t1', 0), minute('t2', 0)]);
    await saveMinutes([minute('t1', 1, { fatigue: 99 })]);
    const stored = await listMinutes('t1');
    expect(stored.map((m) => m.minute)).toEqual([0, 1]);
    expect(stored[1]?.fatigue).toBe(10);
  });

  it('lists the unsent minutes and marks a sent batch without touching later ones', async () => {
    await saveMinutes([minute('t1', 0), minute('t1', 1)]);
    const batch = await listUnsentMinutes('t1');
    await saveMinutes([minute('t1', 2)]);
    await markMinutesSent('t1', batch.map((m) => m.minute));
    expect((await listUnsentMinutes('t1')).map((m) => m.minute)).toEqual([2]);
  });
});

describe('removal', () => {
  it('deleting a trip removes its minutes, events and queued items, and nothing else', async () => {
    await saveTrip(trip('t1'));
    await saveTrip(trip('t2'));
    await saveEvent({ id: 'e1', tripId: 't1', type: 'YAWN', level: 0, startedAt: '2026-01-01T00:00:05.000Z', durationMs: 1, metrics: {} });
    await saveMinutes([minute('t1', 0), minute('t1', 1), minute('t2', 0)]);
    const db = await getDb();
    await db.put('outbox', { key: 'minutes:t1', kind: 'minutes', recordId: 't1', tripId: 't1', createdAt: 1, attempts: 0, nextAttemptAt: 0 });
    await db.put('outbox', { key: 'minutes:t2', kind: 'minutes', recordId: 't2', tripId: 't2', createdAt: 1, attempts: 0, nextAttemptAt: 0 });
    await deleteTrip('t1');
    expect(await db.get('trips', 't1')).toBeUndefined();
    expect(await listMinutes('t1')).toEqual([]);
    expect(await db.getAllFromIndex('events', 'by-tripId', 't1')).toEqual([]);
    expect((await db.getAll('outbox')).map((i) => i.key)).toEqual(['minutes:t2']);
    expect((await listMinutes('t2')).length).toBe(1);
  });

  it('clearing local data removes the minutes and the carried trip fatigue', async () => {
    await saveMinutes([minute('t1', 0)]);
    await saveCarryOver(makeCarryOver('d1', 30, Date.now()));
    expect((await exportLocalData()).minutes).toHaveLength(1);
    await deleteAllLocalData();
    expect((await exportLocalData()).minutes).toEqual([]);
    expect(await loadCarryOver()).toBeUndefined();
  });
});

describe('carried trip fatigue', () => {
  it('survives a restart and is restored only for the same driver', async () => {
    const now = Date.now();
    await saveCarryOver(makeCarryOver('d1', 40, now - 15 * 60_000));
    await closeDb();
    const raw = await loadCarryOver();
    expect(restoreCarryOver(raw, 'd1', now)).toBeCloseTo(20, 1);
    expect(restoreCarryOver(raw, 'd2', now)).toBe(0);
  });
});
