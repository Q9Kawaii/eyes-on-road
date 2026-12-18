/**
 * Browsers cannot see phone calls. This module infers a possible call from side effects that a call often has.
 * Every result is a guess and is shown as "Possible phone call".
 */
export type CallSignal =
  /** The camera track reported mute while the page stayed visible (Android often takes the camera during a call). */
  | 'camera_muted'
  /** The camera track ended while the page stayed visible. */
  | 'camera_ended'
  /** An audio context became interrupted (iOS) or was suspended without the page being hidden. */
  | 'audio_interrupted'
  /** The page hid together with an audio interruption, as a full-screen call screen does. */
  | 'hidden_with_audio';

/** Signals shorter than this are treated as glitches. */
export const CALL_DEBOUNCE_MS = 2000;
/** The call is over once every signal has been clear this long, so a flicker does not split it in two. */
export const CALL_CLEAR_HOLD_MS = 1000;
/** A hide and an audio interruption this close together count as happening together. */
export const HIDDEN_AUDIO_WINDOW_MS = 1500;

export type CallTransition =
  | { kind: 'start'; at: number; signals: CallSignal[] }
  | { kind: 'end'; at: number; startedAt: number; durationMs: number; signals: CallSignal[] };

/** True when a hide and an audio interruption happened together, in either order. */
export function hiddenTogetherWithAudio(hiddenAt: number | null, interruptedAt: number | null): boolean {
  if (hiddenAt === null || interruptedAt === null) return false;
  return Math.abs(hiddenAt - interruptedAt) <= HIDDEN_AUDIO_WINDOW_MS;
}

/** Combines the signals into one possible call with a start and an end. Pure: every time is passed in. */
export class CallInference {
  private readonly active = new Map<CallSignal, number>();
  private readonly seen = new Set<CallSignal>();
  private candidateSince: number | null = null;
  private startedAt: number | null = null;
  private clearSince: number | null = null;

  /** A possible call is open (the debounce has passed). */
  get open(): boolean {
    return this.startedAt !== null;
  }

  /** At least one signal is on, even if it has not lasted long enough yet. */
  get suspected(): boolean {
    return this.active.size > 0 || this.open;
  }

  /** Switches a signal on or off. */
  set(signal: CallSignal, on: boolean, t: number): CallTransition | null {
    if (on) {
      if (!this.active.has(signal)) this.active.set(signal, t);
    } else {
      this.active.delete(signal);
    }
    return this.tick(t);
  }

  /** Clears every signal, for example when the page is hidden and none of them can be trusted. */
  clearAll(t: number): CallTransition | null {
    this.active.clear();
    return this.tick(t);
  }

  /** Advances the clock. May open or close the possible call. */
  tick(t: number): CallTransition | null {
    if (this.startedAt === null) return this.tickClosed(t);
    for (const signal of this.active.keys()) this.seen.add(signal);
    if (this.active.size > 0) {
      this.clearSince = null;
      return null;
    }
    this.clearSince ??= t;
    if (t - this.clearSince < CALL_CLEAR_HOLD_MS) return null;
    const transition: CallTransition = {
      kind: 'end',
      at: this.clearSince,
      startedAt: this.startedAt,
      durationMs: Math.max(0, this.clearSince - this.startedAt),
      signals: [...this.seen],
    };
    this.reset();
    return transition;
  }

  /** Closes an open call at `t`, for the end of the trip. */
  finish(t: number): CallTransition | null {
    if (this.startedAt === null) return null;
    for (const signal of this.active.keys()) this.seen.add(signal);
    const transition: CallTransition = {
      kind: 'end',
      at: t,
      startedAt: this.startedAt,
      durationMs: Math.max(0, t - this.startedAt),
      signals: [...this.seen],
    };
    this.reset();
    this.active.clear();
    return transition;
  }

  private tickClosed(t: number): CallTransition | null {
    if (this.active.size === 0) {
      this.candidateSince = null;
      this.seen.clear();
      return null;
    }
    this.candidateSince ??= Math.min(...this.active.values());
    for (const signal of this.active.keys()) this.seen.add(signal);
    if (t - this.candidateSince < CALL_DEBOUNCE_MS) return null;
    this.startedAt = this.candidateSince;
    this.clearSince = null;
    return { kind: 'start', at: this.startedAt, signals: [...this.seen] };
  }

  private reset(): void {
    this.startedAt = null;
    this.candidateSince = null;
    this.clearSince = null;
    this.seen.clear();
  }
}

/** Metrics for the event: which signals were seen, as a short comma separated text, and how many. */
export function callMetrics(signals: readonly CallSignal[]): Record<string, number | string> {
  return { signals: signals.join(','), signalCount: signals.length };
}
