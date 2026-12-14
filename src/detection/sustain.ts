/**
 * Tracks how long a boolean condition has held continuously. A false reading
 * shorter than the release hold does not reset the timer, which absorbs
 * single-frame landmark noise.
 */
export class Sustain {
  private since: number | null = null;
  private lastTrue = 0;
  /** Duration of the episode that ended during the latest update, else 0. */
  endedDurationMs = 0;

  constructor(private releaseHoldMs: number) {}

  /** Changes how long a false reading is tolerated. Zero makes every false reading end the episode. */
  setReleaseHold(ms: number): void {
    this.releaseHoldMs = ms;
  }

  /** Returns how long the condition has held, in ms (0 when inactive). */
  update(t: number, condition: boolean): number {
    this.endedDurationMs = 0;
    if (condition) {
      this.since ??= t;
      this.lastTrue = t;
      return t - this.since;
    }
    if (this.since === null) return 0;
    if (t - this.lastTrue > this.releaseHoldMs) {
      this.endedDurationMs = this.lastTrue - this.since;
      this.since = null;
      return 0;
    }
    return t - this.since;
  }

  /** Time the condition first became true in the current episode. */
  get onset(): number | null {
    return this.since;
  }

  /** Last time the condition was observed true. */
  get lastTrueAt(): number {
    return this.lastTrue;
  }

  reset(): void {
    this.since = null;
    this.endedDurationMs = 0;
  }
}
