import { LIVE_INTERVAL_MS, type LiveEventBrief, type LiveReadings, type LiveState } from '../shared/liveStatus';
import type { LiveStatusRow, LiveStatusSink } from '../sync/liveStatusSink';
import { LIVE_EVENT_COUNT } from './liveSnapshot';

export interface LiveIdentity {
  driverId: string;
  companyId: string;
}

/** What a session needs to publish its live status: where to write and who is signed in. */
export interface LivePushConfig {
  sink: LiveStatusSink;
  identity: () => LiveIdentity | null;
}

export interface LivePublisherOptions extends LivePushConfig {
  tripId: string | null;
  /** ISO time the trip or monitoring session began. */
  startedAt: string;
  readings: () => Partial<LiveReadings>;
  state: () => LiveState;
  isOnline: () => boolean;
  /** Called with the outcome of every write that was attempted. Not called when nothing was sent. */
  onResult?: (ok: boolean) => void;
  now?: () => number;
  intervalMs?: number;
  /** A write that takes longer than this counts as failed. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Writes a compact live status every two seconds while a trip runs. It never blocks detection: a write that is
 * still in flight makes the next tick skip, and a failed write is simply dropped. The next tick carries fresh values.
 */
export class LivePublisher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  private stopped = false;
  private recent: LiveEventBrief[] = [];
  private readonly now: () => number;

  constructor(private readonly options: LivePublisherOptions) {
    this.now = options.now ?? Date.now;
  }

  /** The newest events, newest first, for the snapshot. */
  get events(): readonly LiveEventBrief[] {
    return this.recent;
  }

  start(): void {
    if (this.timer || this.stopped) return;
    void this.push(this.options.state());
    this.timer = setInterval(() => void this.push(this.options.state()), this.options.intervalMs ?? LIVE_INTERVAL_MS);
  }

  noteEvent(event: LiveEventBrief): void {
    this.recent = [event, ...this.recent.filter((e) => e.type !== event.type || e.at !== event.at)].slice(0, LIVE_EVENT_COUNT);
  }

  /** Stops the timer and tries once to mark the session as ended. Resolves when that attempt is over. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.inFlight = false;
    await this.push('ended', true);
  }

  /**
   * Writes the status right now, outside the timer. With `keepalive` the write may finish after the page is hidden
   * or closed, which timers and promises cannot promise. Without that ability it falls back to a normal write.
   */
  async sendNow(state: LiveState, keepalive = false): Promise<void> {
    if (this.stopped) return;
    if (keepalive && this.options.sink.keepalive) {
      const row = this.row(state);
      if (row && this.options.isOnline() && this.options.sink.keepalive(row)) return;
    }
    await this.push(state, false, true);
  }

  private row(state: LiveState): LiveStatusRow | null {
    const identity = this.options.identity();
    if (!identity) return null;
    return {
      driver_id: identity.driverId,
      company_id: identity.companyId,
      trip_id: this.options.tripId,
      state,
      readings: this.options.readings(),
      started_at: this.options.startedAt,
      updated_at: new Date(this.now()).toISOString(),
    };
  }

  private async push(state: LiveState, final = false, bypass = false): Promise<void> {
    if (this.inFlight && !final && !bypass) return;
    const row = this.row(state);
    if (!row || !this.options.isOnline()) return;
    this.inFlight = true;
    let ok = false;
    try {
      ok = await withTimeout(this.options.sink.upsert(row), this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    } catch {
      ok = false;
    }
    if (!final) this.inFlight = false;
    this.options.onResult?.(ok);
  }
}

function withTimeout(promise: Promise<boolean>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
}
