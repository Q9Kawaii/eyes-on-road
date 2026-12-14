import type { DbLiveStatus } from '../../../src/shared/liveStatus';

export type LiveChange = { kind: 'upsert'; row: DbLiveStatus } | { kind: 'delete'; driverId: string };

export type RealtimeState = 'connecting' | 'live' | 'unavailable';

/** Where live status rows come from: a one-off read and a stream of changes. */
export interface LiveSource {
  fetch(): Promise<DbLiveStatus[]>;
  /** Starts listening. Returns a function that stops it and releases the channel. */
  subscribe(onChange: (change: LiveChange) => void, onState: (state: RealtimeState) => void): () => void;
}

export const LIVE_POLL_MS = 5000;

function time(row: Pick<DbLiveStatus, 'updated_at'>): number {
  const at = Date.parse(row.updated_at);
  return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
}

/** Stores a row unless a newer one for the same driver is already there. Returns true when the map changed. */
export function mergeRow(rows: Map<string, DbLiveStatus>, row: DbLiveStatus): boolean {
  const known = rows.get(row.driver_id);
  if (known && time(known) > time(row)) return false;
  rows.set(row.driver_id, row);
  return true;
}

/**
 * Keeps the status rows of a company current. Changes arrive over Realtime; a poll every five seconds is the
 * fallback, and also fills in anything a dropped connection missed. A row never goes back to an older state.
 */
export class LiveFeed {
  private readonly map = new Map<string, DbLiveStatus>();
  private readonly listeners = new Set<() => void>();
  private stopStream: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private loaded = false;
  private failure: string | null = null;
  private realtime: RealtimeState = 'connecting';

  constructor(
    private readonly source: LiveSource,
    private readonly pollMs: number = LIVE_POLL_MS,
  ) {}

  get rows(): DbLiveStatus[] {
    return [...this.map.values()];
  }

  get(driverId: string): DbLiveStatus | undefined {
    return this.map.get(driverId);
  }

  /** True once the first read finished, successfully or not. */
  get ready(): boolean {
    return this.loaded;
  }

  /** Message of the last failed read, or null. */
  get error(): string | null {
    return this.failure;
  }

  get realtimeState(): RealtimeState {
    return this.realtime;
  }

  /** Runs when rows or the connection state change. Returns a function that removes the listener. */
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
        this.notify();
      },
    );
    void this.poll();
    this.pollTimer = setInterval(() => void this.poll(), this.pollMs);
  }

  dispose(): void {
    this.disposed = true;
    this.stopStream?.();
    this.stopStream = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.listeners.clear();
  }

  private apply(change: LiveChange): void {
    if (this.disposed) return;
    const changed = change.kind === 'upsert' ? mergeRow(this.map, change.row) : this.map.delete(change.driverId);
    if (changed) this.notify();
  }

  private async poll(): Promise<void> {
    try {
      const fetched = await this.source.fetch();
      if (this.disposed) return;
      let changed = this.failure !== null || !this.loaded;
      this.failure = null;
      for (const row of fetched) changed = mergeRow(this.map, row) || changed;
      this.loaded = true;
      if (changed) this.notify();
    } catch (error) {
      if (this.disposed) return;
      this.failure = error instanceof Error ? error.message : 'The live status could not be loaded.';
      this.loaded = true;
      this.notify();
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
