import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DetectionEvent } from '../detection/types';
import { BASELINE_VERSION, closeDb, getDb, type StoredBaseline, type TripRecord } from './db';
import { deleteAllLocalData, exportFileName, exportLocalData } from './dataExport';
import {
  CONSENT_VERSION,
  clearBaseline,
  DEFAULT_SETTINGS,
  hasValidConsent,
  loadBaseline,
  lookupBaseline,
  loadProfile,
  loadSettings,
  recordConsent,
  saveBaseline,
  saveProfile,
  saveSettings,
} from './settings';
import { closeOpenTrips, countByType, listEventsForTrip, listOpenTrips, listTrips, saveEvent, saveTrip, setFalseAlarm } from './trips';

function trip(id: string, startedAt: string, endedAt: string | null = null): TripRecord {
  return {
    id,
    startedAt,
    endedAt,
    source: 'phone',
    device: 'test',
    durationMs: 1000,
    fatigueMax: 10,
    fatigueAvg: 5,
    alertCount: 0,
    alertsByType: {},
  };
}

function event(id: string, tripId: string, startedAt: string, type: DetectionEvent['type'] = 'YAWN'): DetectionEvent {
  return { id, tripId, type, level: 1, startedAt, durationMs: 100, metrics: {} };
}

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('settings', () => {
  it('returns defaults and merges saved values', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    await saveSettings({ sensitivity: 'high' });
    await saveSettings({ volume: 0.3 });
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, sensitivity: 'high', volume: 0.3 });
  });

  it('stores the calibration baseline', async () => {
    expect(await loadBaseline()).toBeNull();
    const baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 2, yaw: 1, gazeH: 0, gazeV: 0 };
    await saveBaseline(baseline, new Date('2026-01-01T00:00:00Z'));
    expect(await loadBaseline()).toEqual({ baseline, version: BASELINE_VERSION, calibratedAt: '2026-01-01T00:00:00.000Z' });
  });

  it('treats a baseline without a version as outdated and asks for a new calibration', async () => {
    const legacy: StoredBaseline = { baseline: { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 2, yaw: 1, gazeH: 0, gazeV: 0 }, calibratedAt: '2025-12-01T00:00:00.000Z' };
    await (await getDb()).put('settings', legacy, 'baseline');
    expect(await loadBaseline()).toBeNull();
    expect(await lookupBaseline()).toEqual({ baseline: null, outdated: true });
  });

  it('treats a baseline from an older version as outdated and accepts the current one', async () => {
    const baseline = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 2, yaw: 1, gazeH: 0, gazeV: 0 };
    await (await getDb()).put('settings', { baseline, version: BASELINE_VERSION - 1, calibratedAt: '2026-01-01T00:00:00.000Z' }, 'baseline');
    expect((await lookupBaseline()).outdated).toBe(true);
    await saveBaseline(baseline);
    expect(await lookupBaseline()).toMatchObject({ outdated: false, baseline: { version: BASELINE_VERSION } });
  });
});

describe('recalibration', () => {
  const first = { earOpen: 0.3, blinkOpen: 0.05, marRest: 0.1, pitch: 2, yaw: 1, gazeH: 0, gazeV: 0 };
  const second = { earOpen: 0.28, blinkOpen: 0.05, marRest: 0.12, pitch: -3, yaw: 4, gazeH: 0, gazeV: 0 };

  it('replaces the stored baseline and its timestamp', async () => {
    await saveBaseline(first, new Date('2026-01-01T00:00:00Z'));
    await saveBaseline(second, new Date('2026-02-01T00:00:00Z'));
    expect(await loadBaseline()).toEqual({ baseline: second, version: BASELINE_VERSION, calibratedAt: '2026-02-01T00:00:00.000Z' });
  });

  it('clears the baseline so the next trip calibrates fresh', async () => {
    await saveBaseline(first);
    await clearBaseline();
    expect(await lookupBaseline()).toEqual({ baseline: null, outdated: false });
    await clearBaseline();
    expect(await loadBaseline()).toBeNull();
  });

  it('keeps a current baseline that has no timestamp', async () => {
    await (await getDb()).put('settings', { baseline: first, version: BASELINE_VERSION }, 'baseline');
    const stored = await loadBaseline();
    expect(stored?.baseline).toEqual(first);
    expect(stored?.calibratedAt).toBeUndefined();
  });
});

describe('consent', () => {
  it('is absent until recorded and then carries a timestamp', async () => {
    expect(hasValidConsent(await loadProfile())).toBe(false);
    const profile = await recordConsent(new Date('2026-02-03T04:05:06Z'));
    expect(profile.consentAt).toBe('2026-02-03T04:05:06.000Z');
    expect(profile.consentVersion).toBe(CONSENT_VERSION);
    expect(hasValidConsent(await loadProfile())).toBe(true);
  });

  it('keeps the driver name when consent is recorded', async () => {
    await saveProfile({ driverName: 'A. Driver' });
    await recordConsent();
    expect((await loadProfile()).driverName).toBe('A. Driver');
  });
});

describe('trips and events', () => {
  it('lists trips newest first and respects the limit', async () => {
    await saveTrip(trip('a', '2026-01-01T00:00:00Z'));
    await saveTrip(trip('c', '2026-03-01T00:00:00Z'));
    await saveTrip(trip('b', '2026-02-01T00:00:00Z'));
    expect((await listTrips()).map((t) => t.id)).toEqual(['c', 'b', 'a']);
    expect((await listTrips(2)).map((t) => t.id)).toEqual(['c', 'b']);
  });

  it('returns only the events of one trip in time order', async () => {
    await saveEvent(event('e2', 't1', '2026-01-01T00:00:10Z'));
    await saveEvent(event('e1', 't1', '2026-01-01T00:00:05Z'));
    await saveEvent(event('e3', 't2', '2026-01-01T00:00:01Z'));
    expect((await listEventsForTrip('t1')).map((e) => e.id)).toEqual(['e1', 'e2']);
  });

  it('finds trips that never ended', async () => {
    await saveTrip(trip('open', '2026-01-01T00:00:00Z'));
    await saveTrip(trip('done', '2026-01-02T00:00:00Z', '2026-01-02T01:00:00Z'));
    expect((await listOpenTrips()).map((t) => t.id)).toEqual(['open']);
  });

  it('closes abandoned trips using their last recorded duration', async () => {
    await saveTrip({ ...trip('stale', '2026-01-01T00:00:00.000Z'), durationMs: 90_000 });
    await saveTrip(trip('current', '2026-01-02T00:00:00.000Z'));
    const closed = await closeOpenTrips('current');
    expect(closed.map((t) => [t.id, t.endedAt])).toEqual([['stale', '2026-01-01T00:01:30.000Z']]);
    expect((await listOpenTrips()).map((t) => t.id)).toEqual(['current']);
  });

  it('counts alerts by type and ignores informational events', () => {
    const info: DetectionEvent = { ...event('i', 't', '2026-01-01T00:00:00Z', 'LOW_LIGHT'), level: 0 };
    const counts = countByType([event('a', 't', 'x'), event('b', 't', 'x'), event('c', 't', 'x', 'HEAD_NOD'), info]);
    expect(counts).toEqual({ YAWN: 2, HEAD_NOD: 1 });
  });
});

describe('export and delete', () => {
  it('exports all local records', async () => {
    await saveTrip(trip('a', '2026-01-01T00:00:00Z'));
    await saveEvent(event('e', 'a', '2026-01-01T00:00:01Z'));
    const bundle = await exportLocalData(new Date('2026-05-06T00:00:00Z'));
    expect(bundle.trips).toHaveLength(1);
    expect(bundle.events).toHaveLength(1);
    expect(bundle.exportedAt).toBe('2026-05-06T00:00:00.000Z');
    expect(exportFileName(new Date('2026-05-06T00:00:00Z'))).toBe('eyes-on-road-export-2026-05-06.json');
  });

  it('deletes everything including consent', async () => {
    await saveTrip(trip('a', '2026-01-01T00:00:00Z'));
    await recordConsent();
    await deleteAllLocalData();
    expect(await listTrips()).toEqual([]);
    expect(hasValidConsent(await loadProfile())).toBe(false);
  });
});

describe('false alarm feedback', () => {
  it('marks a stored event and keeps its other fields', async () => {
    await saveEvent(event('e1', 't1', '2026-01-01T00:00:00.000Z'));
    const updated = await setFalseAlarm('e1');
    expect(updated).toMatchObject({ id: 'e1', type: 'YAWN', falseAlarm: true });
    expect((await listEventsForTrip('t1'))[0]?.falseAlarm).toBe(true);
  });

  it('returns undefined for an unknown event', async () => {
    expect(await setFalseAlarm('missing')).toBeUndefined();
  });
});
