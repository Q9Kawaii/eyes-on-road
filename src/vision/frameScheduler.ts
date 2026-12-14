/** Camera frames arrive with timing jitter, so a frame may start this much early. */
const EARLY_TOLERANCE_MS = 2;

/**
 * Decides which camera frames are analysed. At most one frame is in flight, so
 * when analysis is slower than the camera, frames are dropped instead of
 * queued and latency never builds up. A frame also waits for the minimum
 * interval, which caps the analysis rate.
 */
export class FrameScheduler {
  private busySince: number | null = null;
  private lastStartAt = Number.NEGATIVE_INFINITY;
  private startedCount = 0;
  private droppedCount = 0;

  /**
   * @param minIntervalMs Shortest time between two frame starts.
   * @param staleAfterMs A frame in flight for longer than this is given up on, so a stuck worker cannot stop analysis for good.
   */
  constructor(
    private minIntervalMs: number,
    private readonly staleAfterMs = 2000,
  ) {}

  /** True while a frame is being analysed. */
  get busy(): boolean {
    return this.busySince !== null;
  }

  get started(): number {
    return this.startedCount;
  }

  /** Frames that arrived in time to be analysed but found the previous one still running. */
  get dropped(): number {
    return this.droppedCount;
  }

  setMinInterval(ms: number): void {
    this.minIntervalMs = Math.max(0, ms);
  }

  /** Returns true when a frame arriving at `now` should be analysed. The caller must then call `finish`. */
  tryStart(now: number): boolean {
    // Frames that come in before the interval has passed are skipped on purpose, not dropped.
    if (now - this.lastStartAt < this.minIntervalMs - EARLY_TOLERANCE_MS) return false;
    if (this.busySince !== null) {
      if (now - this.busySince < this.staleAfterMs) {
        this.droppedCount += 1;
        return false;
      }
      this.busySince = null;
    }
    this.busySince = now;
    this.lastStartAt = now;
    this.startedCount += 1;
    return true;
  }

  /** Marks the frame in flight as done, successfully or not. */
  finish(): void {
    this.busySince = null;
  }

  reset(): void {
    this.busySince = null;
    this.lastStartAt = Number.NEGATIVE_INFINITY;
  }
}

/** Lets a slower task run at most once per interval, for example the phone check. */
export class IntervalGate {
  private lastAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly intervalMs: number) {}

  /** True, and the clock restarts, when the interval has passed since the last time. */
  due(now: number): boolean {
    if (now - this.lastAt < this.intervalMs) return false;
    this.lastAt = now;
    return true;
  }

  /** Makes the next call to `due` return true. */
  reset(): void {
    this.lastAt = Number.NEGATIVE_INFINITY;
  }
}
