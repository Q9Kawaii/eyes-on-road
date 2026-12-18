import type { DbLivePicture } from '../../../src/shared/dbTypes';
import type { RealtimeState } from './liveFeed';

export type PictureChange = { kind: 'upsert'; row: DbLivePicture } | { kind: 'delete'; driverId: string };

/** Where live pictures come from: a one-off read and a stream of changes. */
export interface PictureSource {
  fetch(): Promise<DbLivePicture[]>;
  subscribe(onChange: (change: PictureChange) => void, onState: (state: RealtimeState) => void): () => void;
}

/** A picture older than this is dimmed and marked stale. The app sends one about every 5 seconds. */
export const PICTURE_STALE_MS = 15_000;
/** The fallback poll runs only while Realtime is not delivering. Pictures are larger than status rows. */
export const PICTURE_POLL_MS = 10_000;

/** Milliseconds since the picture was taken, never negative, or null for an unreadable time. */
export function pictureAgeMs(takenAt: string, now: number): number | null {
  const at = Date.parse(takenAt);
  return Number.isFinite(at) ? Math.max(0, now - at) : null;
}

export function isPictureStale(takenAt: string, now: number): boolean {
  const age = pictureAgeMs(takenAt, now);
  return age === null || age > PICTURE_STALE_MS;
}

/** "taken 7 s ago", "taken 2 min ago" or "taken 1 h ago". */
export function pictureCaption(takenAt: string, now: number): string {
  const age = pictureAgeMs(takenAt, now);
  if (age === null) return 'taken at an unknown time';
  const seconds = Math.floor(age / 1000);
  if (seconds < 60) return `taken ${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `taken ${minutes} min ago` : `taken ${Math.floor(minutes / 60)} h ago`;
}

/** A data URL for a JPEG or PNG image. Anything else is not shown. */
export function isImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function time(row: Pick<DbLivePicture, 'taken_at'>): number {
  const at = Date.parse(row.taken_at);
  return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
}

/** Stores a picture unless a newer one for the same driver is already there. Only the latest is kept. */
export function mergePicture(rows: Map<string, DbLivePicture>, row: DbLivePicture): boolean {
  if (!isImageDataUrl(row.image)) return false;
  const known = rows.get(row.driver_id);
  if (known && time(known) >= time(row)) return false;
  rows.set(row.driver_id, row);
  return true;
}

/**
 * Keeps the latest picture of each driver in a company. Realtime delivers changes; a slower poll runs only
 * while Realtime is down. A picture never goes back to an older one.
 */
export class PictureFeed {
  private readonly map = new Map<string, DbLivePicture>();
  private readonly listeners = new Set<() => void>();
  private stopStream: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private realtime: RealtimeState = 'connecting';

  constructor(
    private readonly source: PictureSource,
    private readonly pollMs: number = PICTURE_POLL_MS,
  ) {}

  get(driverId: string): DbLivePicture | undefined {
    return this.map.get(driverId);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.stopStream || this.disposed) return;
    this.stopStream = this.source.subscribe(
      (change) => this.apply(change),
      (state) => {
        this.realtime = state;
      },
    );
    void this.poll();
    this.pollTimer = setInterval(() => {
      if (this.realtime !== 'live') void this.poll();
    }, this.pollMs);
  }

  dispose(): void {
    this.disposed = true;
    this.stopStream?.();
    this.stopStream = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.listeners.clear();
  }

  private apply(change: PictureChange): void {
    if (this.disposed) return;
    const changed = change.kind === 'upsert' ? mergePicture(this.map, change.row) : this.map.delete(change.driverId);
    if (changed) this.notify();
  }

  private async poll(): Promise<void> {
    try {
      const rows = await this.source.fetch();
      if (this.disposed) return;
      let changed = false;
      for (const row of rows) changed = mergePicture(this.map, row) || changed;
      if (changed) this.notify();
    } catch {
      // Pictures are optional. A failed read leaves the page as it was.
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
