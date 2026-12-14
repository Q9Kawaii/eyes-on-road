export const PERCLOS_WINDOW_MS = 60_000;

interface Segment {
  /** Segment end time. */
  end: number;
  duration: number;
  closed: boolean;
}

/**
 * Rolling time-window ratio of eyes-closed time (PERCLOS).
 *
 * Each sample covers the interval since the previous sample, so the result is
 * weighted by elapsed time and does not depend on the frame rate. Segments are
 * kept in a queue with running totals, giving amortised O(1) updates.
 */
export class Perclos {
  private readonly segments: Segment[] = [];
  private head = 0;
  private closedMs = 0;
  private totalMs = 0;
  private lastT: number | null = null;

  constructor(private readonly windowMs: number = PERCLOS_WINDOW_MS) {}

  /** Adds the state observed at time t. The state applies to the interval ending at t. */
  add(t: number, closed: boolean): void {
    if (this.lastT !== null && t > this.lastT) {
      const duration = t - this.lastT;
      this.segments.push({ end: t, duration, closed });
      this.totalMs += duration;
      if (closed) this.closedMs += duration;
    }
    this.lastT = t;
    this.trim(t);
  }

  /** Closed fraction of the window, 0 to 1. Zero until time has elapsed. */
  value(): number {
    return this.totalMs > 0 ? Math.min(1, this.closedMs / this.totalMs) : 0;
  }

  /** Milliseconds of data currently held. */
  coverageMs(): number {
    return this.totalMs;
  }

  reset(): void {
    this.segments.length = 0;
    this.head = 0;
    this.closedMs = 0;
    this.totalMs = 0;
    this.lastT = null;
  }

  private trim(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.head < this.segments.length) {
      const seg = this.segments[this.head];
      if (!seg) break;
      const start = seg.end - seg.duration;
      if (seg.end <= cutoff) {
        this.totalMs -= seg.duration;
        if (seg.closed) this.closedMs -= seg.duration;
        this.head += 1;
      } else if (start < cutoff) {
        const cut = cutoff - start;
        seg.duration -= cut;
        this.totalMs -= cut;
        if (seg.closed) this.closedMs -= cut;
        break;
      } else {
        break;
      }
    }
    if (this.head > 512 && this.head * 2 > this.segments.length) {
      this.segments.splice(0, this.head);
      this.head = 0;
    }
  }
}
