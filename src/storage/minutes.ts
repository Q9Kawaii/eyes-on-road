import { getDb, type StoredMinute } from './db';

/** Stores finished minutes. A minute already stored is left as it is: rows are written once. */
export async function saveMinutes(minutes: readonly StoredMinute[]): Promise<void> {
  if (minutes.length === 0) return;
  const tx = (await getDb()).transaction('minutes', 'readwrite');
  for (const minute of minutes) {
    if (!(await tx.store.get([minute.tripId, minute.minute]))) await tx.store.put(minute);
  }
  await tx.done;
}

/** Minutes of one trip in order. */
export async function listMinutes(tripId: string): Promise<StoredMinute[]> {
  const minutes = await (await getDb()).getAllFromIndex('minutes', 'by-tripId', tripId);
  return minutes.sort((a, b) => a.minute - b.minute);
}

/** Minutes of one trip that the server does not have yet, in order. */
export async function listUnsentMinutes(tripId: string): Promise<StoredMinute[]> {
  return (await listMinutes(tripId)).filter((minute) => !minute.sent);
}

/** Marks minutes as sent. Minutes added since the send began are not touched. */
export async function markMinutesSent(tripId: string, minutes: readonly number[]): Promise<void> {
  if (minutes.length === 0) return;
  const tx = (await getDb()).transaction('minutes', 'readwrite');
  for (const minute of minutes) {
    const stored = await tx.store.get([tripId, minute]);
    if (stored && !stored.sent) await tx.store.put({ ...stored, sent: true });
  }
  await tx.done;
}
