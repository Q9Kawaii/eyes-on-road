import type { CarryOver } from '../detection/tripFatigue';
import { getDb } from './db';

const KEY = 'tripFatigue';

/** Keeps the trip fatigue of the latest trip so the next one of the same driver can continue from it. */
export async function saveCarryOver(carry: CarryOver): Promise<void> {
  await (await getDb()).put('settings', carry, KEY);
}

/** The stored value as it is. It may be missing or malformed; restoreCarryOver judges it. */
export async function loadCarryOver(): Promise<unknown> {
  return (await getDb()).get('settings', KEY);
}
