import { makeCarryOver, restoreCarryOver } from '../detection/tripFatigue';
import { loadCarryOver, saveCarryOver } from '../storage/carry';

/**
 * Trip fatigue to start a trip with: the same driver's earlier evidence, decayed for the time since.
 * Another driver, no driver, an unreadable store or malformed data all give 0.
 */
export async function loadCarriedEvidence(driverId: string | null, nowEpochMs: number = Date.now()): Promise<number> {
  if (!driverId) return 0;
  try {
    return restoreCarryOver(await loadCarryOver(), driverId, nowEpochMs);
  } catch {
    return 0;
  }
}

/** Remembers the trip fatigue so a stopped and restarted trip, or one after a crash, continues from it. */
export async function storeCarriedEvidence(driverId: string | null, evidence: number, nowEpochMs: number = Date.now()): Promise<void> {
  if (!driverId) return;
  await saveCarryOver(makeCarryOver(driverId, evidence, nowEpochMs));
}
