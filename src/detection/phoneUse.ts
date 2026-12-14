import { CADENCE, RULES } from './config';

/** Length of the look-back window. */
export const PHONE_WINDOW_MS = RULES.phoneWindowMs;
/** Detected time required inside the window to declare phone use (medium sensitivity). */
export const PHONE_REQUIRED_MS = RULES.phoneMs;
/** Longest span a single detector result is assumed to remain valid: a little over one check interval. */
export const PHONE_MAX_HOLD_MS = Math.round(CADENCE.phoneEveryMs * 1.3);
/** Phone use is considered over once no phone has been seen for this long. */
export const PHONE_RELEASE_MS = 2000;

interface Entry {
  t: number;
  detected: boolean;
}

/**
 * Decides phone use from sparse detector results (the detector runs about
 * every 700 ms). Each result is held until the next one, capped at PHONE_MAX_HOLD_MS,
 * and positive time inside the sliding window is accumulated. Once active, the
 * state is held until the phone has been absent for PHONE_RELEASE_MS.
 */
export class PhoneUseDetector {
  private readonly history: Entry[] = [];
  private head = 0;
  private lastPositiveAt = Number.NEGATIVE_INFINITY;
  private active = false;

  constructor(
    private readonly requiredMs: number = PHONE_REQUIRED_MS,
    private readonly windowMs: number = PHONE_WINDOW_MS,
  ) {}

  /** Feeds a detector result (null = detector did not run) and returns whether phone use is active. */
  update(t: number, detected: boolean | null): boolean {
    if (detected !== null) {
      this.history.push({ t, detected });
      if (detected) this.lastPositiveAt = t;
    }
    this.trim(t);
    if (this.active) {
      if (t - this.lastPositiveAt > PHONE_RELEASE_MS) this.active = false;
    } else if (this.detectedMs(t) >= this.requiredMs) {
      this.active = true;
    }
    return this.active;
  }

  /** Positive-detection time inside the window ending at t. */
  detectedMs(t: number): number {
    const from = t - this.windowMs;
    let total = 0;
    for (let i = this.head; i < this.history.length; i += 1) {
      const entry = this.history[i];
      if (!entry?.detected) continue;
      const next = this.history[i + 1];
      const end = Math.min(next ? next.t : t, entry.t + PHONE_MAX_HOLD_MS);
      total += Math.max(0, end - Math.max(entry.t, from));
    }
    return total;
  }

  reset(): void {
    this.history.length = 0;
    this.head = 0;
    this.lastPositiveAt = Number.NEGATIVE_INFINITY;
    this.active = false;
  }

  private trim(t: number): void {
    const from = t - this.windowMs - PHONE_MAX_HOLD_MS;
    while (this.head < this.history.length && (this.history[this.head]?.t ?? t) < from) this.head += 1;
    if (this.head > 64 && this.head * 2 > this.history.length) {
      this.history.splice(0, this.head);
      this.head = 0;
    }
  }
}
