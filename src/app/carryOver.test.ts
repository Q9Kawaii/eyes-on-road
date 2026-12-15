import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../storage/db';
import { loadCarriedEvidence, storeCarriedEvidence } from './carryOver';

const NOW = Date.UTC(2026, 0, 1, 12);

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('carried trip fatigue', () => {
  it('continues for the same driver after a stop and restart, decayed for the time off', async () => {
    await storeCarriedEvidence('d1', 40, NOW - 15 * 60_000);
    expect(await loadCarriedEvidence('d1', NOW)).toBeCloseTo(20, 6);
  });

  it('is never carried to another driver, nor to nobody', async () => {
    await storeCarriedEvidence('d1', 40, NOW);
    expect(await loadCarriedEvidence('d2', NOW)).toBe(0);
    expect(await loadCarriedEvidence(null, NOW)).toBe(0);
  });

  it('is not stored without a driver', async () => {
    await storeCarriedEvidence(null, 40, NOW);
    expect(await (await getDb()).get('settings', 'tripFatigue')).toBeUndefined();
  });

  it('treats a future timestamp and malformed data as none', async () => {
    await storeCarriedEvidence('d1', 40, NOW + 60_000);
    expect(await loadCarriedEvidence('d1', NOW)).toBe(0);
    await (await getDb()).put('settings', { driverId: 'd1', evidence: 'lots', at: NOW }, 'tripFatigue');
    expect(await loadCarriedEvidence('d1', NOW)).toBe(0);
  });

  it('is replaced by the next heartbeat, so a crash keeps the latest value', async () => {
    await storeCarriedEvidence('d1', 10, NOW - 60_000);
    await storeCarriedEvidence('d1', 30, NOW);
    expect(await loadCarriedEvidence('d1', NOW)).toBe(30);
  });
});
