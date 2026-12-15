import { closeDb, DB_NAME, getDb } from './db';

export interface ExportBundle {
  exportedAt: string;
  profile: unknown;
  settings: unknown;
  trips: unknown[];
  events: unknown[];
  /** One summary row per minute of each trip. */
  minutes: unknown[];
}

/** Everything held locally, for the driver's own records. */
export async function exportLocalData(now: Date = new Date()): Promise<ExportBundle> {
  const db = await getDb();
  return {
    exportedAt: now.toISOString(),
    profile: (await db.get('profile', 'local')) ?? null,
    settings: (await db.get('settings', 'app')) ?? null,
    trips: await db.getAll('trips'),
    events: await db.getAll('events'),
    minutes: await db.getAll('minutes'),
  };
}

export function exportFileName(now: Date = new Date()): string {
  return `eyes-on-road-export-${now.toISOString().slice(0, 10)}.json`;
}

/** Triggers a browser download of the export as a JSON file. */
export async function downloadLocalData(): Promise<void> {
  const bundle = await exportLocalData();
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = exportFileName();
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Removes every local record, including consent, the minute history, the carried trip fatigue and the outbox. */
export async function deleteAllLocalData(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}
