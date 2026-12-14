/** Why a stretch without connection happened: the browser said so, or it said online but the server was not reachable. */
export type OfflineReason = 'browser' | 'unreachable';

export interface OfflinePeriod {
  /** Start and end on the tracker's clock, in milliseconds. */
  startMs: number;
  endMs: number;
  durationMs: number;
  reason: OfflineReason;
}

export interface ConnectivitySummary {
  offlineMs: number;
  offlinePeriods: number;
  startedOffline: boolean;
}

/** Only stretches at least this long are recorded. */
export const MIN_OFFLINE_MS = 10_000;
/** This many failed live status writes in a row count as offline. */
export const FAILURES_FOR_OFFLINE = 3;

export interface ConnectivityOptions {
  /** What the browser reports at the start of the trip. */
  online: boolean;
  /** Time of the start, on the same clock as the later calls. */
  startMs: number;
  /** Called when a recorded stretch ends. */
  onPeriod?: (period: OfflinePeriod) => void;
}

/**
 * Follows connectivity during a trip from two signals: the browser's online and offline events, and whether the
 * live status writes get through (three failures in a row mean offline). A stretch of at least ten seconds is
 * reported as an offline period. Pure: every time is passed in.
 */
export class ConnectivityTracker {
  private browserOnline: boolean;
  private failures = 0;
  private failureSince: number | null = null;
  /** Start of the current stretch, or null while online. */
  private since: number | null = null;
  private sawBrowserOffline = false;
  private readonly periods: OfflinePeriod[] = [];
  readonly startedOffline: boolean;

  constructor(private readonly options: ConnectivityOptions) {
    this.browserOnline = options.online;
    this.startedOffline = !options.online;
    if (!options.online) {
      this.since = options.startMs;
      this.sawBrowserOffline = true;
    }
  }

  get offline(): boolean {
    return this.since !== null;
  }

  /** Reason for the current stretch, or null while online. */
  get reason(): OfflineReason | null {
    if (this.since === null) return null;
    return this.sawBrowserOffline ? 'browser' : 'unreachable';
  }

  get recorded(): readonly OfflinePeriod[] {
    return this.periods;
  }

  /** The browser's online or offline event. */
  setBrowserOnline(online: boolean, t: number): void {
    if (online === this.browserOnline) return;
    this.browserOnline = online;
    if (!online) {
      this.sawBrowserOffline = true;
      this.begin(t);
      return;
    }
    // A write has to succeed before a stretch that was already failing counts as over.
    this.failures = 0;
    this.failureSince = null;
    this.endIfOnline(t);
  }

  /** The result of a live status write. Writes are not attempted while the browser is offline. */
  reportPush(ok: boolean, t: number): void {
    if (ok) {
      this.failures = 0;
      this.failureSince = null;
      this.browserOnline = true;
      this.endIfOnline(t);
      return;
    }
    this.failures += 1;
    this.failureSince ??= t;
    if (this.failures >= FAILURES_FOR_OFFLINE) this.begin(this.failureSince);
  }

  /** Ends the open stretch, for the end of the trip. Returns what happened. */
  finish(t: number): ConnectivitySummary {
    this.close(t);
    return this.summary(t);
  }

  /** Totals so far. A stretch still open counts once it has lasted long enough. */
  summary(t: number): ConnectivitySummary {
    let offlineMs = this.periods.reduce((sum, p) => sum + p.durationMs, 0);
    let count = this.periods.length;
    if (this.since !== null && t - this.since >= MIN_OFFLINE_MS) {
      offlineMs += t - this.since;
      count += 1;
    }
    return { offlineMs: Math.round(offlineMs), offlinePeriods: count, startedOffline: this.startedOffline };
  }

  private begin(t: number): void {
    this.since ??= t;
  }

  private endIfOnline(t: number): void {
    if (this.since === null || !this.browserOnline || this.failures >= FAILURES_FOR_OFFLINE) return;
    this.close(t);
  }

  private close(t: number): void {
    const since = this.since;
    if (since === null) return;
    const reason = this.reason ?? 'unreachable';
    this.since = null;
    this.sawBrowserOffline = false;
    const durationMs = Math.max(0, t - since);
    if (durationMs < MIN_OFFLINE_MS) return;
    const period: OfflinePeriod = { startMs: since, endMs: t, durationMs, reason };
    this.periods.push(period);
    this.options.onPeriod?.(period);
  }
}
