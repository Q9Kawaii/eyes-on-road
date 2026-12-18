export interface VisibilityCallbacks {
  /**
   * The page was hidden. Analysis cannot run while hidden, so the alarm is unavailable.
   * `blurAgoMs` is the time since the window last lost focus, or null when it had not.
   */
  onHidden: (at: number, blurAgoMs: number | null) => void;
  /** The page is visible again after being hidden for hiddenMs. */
  onVisible: (at: number, hiddenMs: number) => void;
  /**
   * The window got its focus back after losing it while the page stayed visible, for example to a call banner, the
   * notification shade or split screen. Not called when the page was hidden in between: that is reported as a hide.
   */
  onUnfocused?: (at: number, durationMs: number) => void;
}

/**
 * Reports page visibility changes during a trip. Times come from the same
 * monotonic clock the detection pipeline uses, so hidden periods can be
 * recorded as TAMPER_APP_HIDDEN events.
 */
export class VisibilityMonitor {
  private hiddenAt: number | null = null;
  private running = false;
  /** When the window last lost focus and has not regained it, on the monitor's clock. */
  private blurredAt: number | null = null;

  constructor(
    private readonly callbacks: VisibilityCallbacks,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.hiddenAt = document.visibilityState === 'hidden' ? this.clock() : null;
    this.blurredAt = null;
    document.addEventListener('visibilitychange', this.onChange);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('focus', this.onFocus);
  }

  stop(): void {
    this.running = false;
    this.hiddenAt = null;
    document.removeEventListener('visibilitychange', this.onChange);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('focus', this.onFocus);
  }

  /** True while the page is hidden. */
  get hidden(): boolean {
    return this.hiddenAt !== null;
  }

  private readonly onBlur = (): void => {
    this.blurredAt = this.clock();
  };

  private readonly onFocus = (): void => {
    const blurredAt = this.blurredAt;
    this.blurredAt = null;
    if (blurredAt !== null && this.hiddenAt === null) {
      const now = this.clock();
      this.callbacks.onUnfocused?.(now, now - blurredAt);
    }
  };

  private readonly onChange = (): void => {
    const now = this.clock();
    if (document.visibilityState === 'hidden') {
      if (this.hiddenAt !== null) return;
      this.hiddenAt = now;
      const blurAgoMs = this.blurredAt === null ? null : now - this.blurredAt;
      // The lost focus led to the hide, so it is part of the hidden period and not reported on its own.
      this.blurredAt = null;
      this.callbacks.onHidden(now, blurAgoMs);
    } else if (this.hiddenAt !== null) {
      const hiddenMs = now - this.hiddenAt;
      this.hiddenAt = null;
      this.callbacks.onVisible(now, hiddenMs);
    }
  };
}
