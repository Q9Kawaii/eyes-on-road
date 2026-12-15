import type { DetectionEvent } from '../detection/types';
import { getDb, type TripRecord } from './db';

export async function saveTrip(trip: TripRecord): Promise<void> {
  await (await getDb()).put('trips', trip);
}

export async function getTrip(id: string): Promise<TripRecord | undefined> {
  return (await getDb()).get('trips', id);
}

/** Newest trips first. */
export async function listTrips(limit = 100): Promise<TripRecord[]> {
  const db = await getDb();
  const out: TripRecord[] = [];
  let cursor = await db.transaction('trips').store.index('by-startedAt').openCursor(null, 'prev');
  while (cursor && out.length < limit) {
    out.push(cursor.value);
    cursor = await cursor.continue();
  }
  return out;
}

export async function saveEvent(event: DetectionEvent): Promise<void> {
  await (await getDb()).put('events', event);
}

export async function getEvent(id: string): Promise<DetectionEvent | undefined> {
  return (await getDb()).get('events', id);
}

/** Events of one trip in chronological order. */
export async function listEventsForTrip(tripId: string): Promise<DetectionEvent[]> {
  const events = await (await getDb()).getAllFromIndex('events', 'by-tripId', tripId);
  return events.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** Marks a stored event as a false alarm. Returns the updated event, or undefined when it is not stored. */
export async function setFalseAlarm(id: string, value = true): Promise<DetectionEvent | undefined> {
  const db = await getDb();
  const tx = db.transaction('events', 'readwrite');
  const event = await tx.store.get(id);
  if (!event) {
    await tx.done;
    return undefined;
  }
  const next = { ...event, falseAlarm: value };
  await tx.store.put(next);
  await tx.done;
  return next;
}

export function countByType(events: readonly DetectionEvent[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    if (event.level === 0) continue;
    counts[event.type] = (counts[event.type] ?? 0) + 1;
  }
  return counts;
}

/** Trips that never received an end time, for example after the app was killed. */
export async function listOpenTrips(): Promise<TripRecord[]> {
  return (await (await getDb()).getAll('trips')).filter((trip) => trip.endedAt === null);
}

/**
 * Closes trips left open by an earlier session (for example the app was killed
 * mid-trip). The end time is the start plus the last recorded duration.
 */
export async function closeOpenTrips(exceptId?: string): Promise<TripRecord[]> {
  const closed: TripRecord[] = [];
  for (const trip of await listOpenTrips()) {
    if (trip.id === exceptId) continue;
    const endedAt = new Date(new Date(trip.startedAt).getTime() + trip.durationMs).toISOString();
    const next = { ...trip, endedAt };
    await saveTrip(next);
    closed.push(next);
  }
  return closed;
}

/** Removes a trip with its events, its minute history and anything still queued for it. */
export async function deleteTrip(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['trips', 'events', 'minutes', 'outbox'], 'readwrite');
  await tx.objectStore('trips').delete(id);
  for (const key of await tx.objectStore('events').index('by-tripId').getAllKeys(id)) await tx.objectStore('events').delete(key);
  for (const key of await tx.objectStore('minutes').index('by-tripId').getAllKeys(id)) await tx.objectStore('minutes').delete(key);
  for (const item of await tx.objectStore('outbox').getAll()) if (item.tripId === id) await tx.objectStore('outbox').delete(item.key);
  await tx.done;
}
