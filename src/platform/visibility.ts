export interface VisibilityCallbacks {
  /** The page was hidden. Analysis cannot run while hidden, so the alarm is unavailable. */
  onHidden: (at: number) => void;
  /** The page is visible again after being hidden for hiddenMs. */
  onVisible: (at: number, hiddenMs: number) => void;
}

/**
 * Reports page visibility changes during a trip. Times come from the same
 * monotonic clock the detection pipeline uses, so hidden periods can be
 * recorded as TAMPER_APP_HIDDEN events.
 */
export class VisibilityMonitor {
  private hiddenAt: number | null = null;
  private running = false;

  constructor(
    private readonly callbacks: VisibilityCallbacks,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.hiddenAt = document.visibilityState === 'hidden' ? this.clock() : null;
    document.addEventListener('visibilitychange', this.onChange);
  }

  stop(): void {
    this.running = false;
    this.hiddenAt = null;
    document.removeEventListener('visibilitychange', this.onChange);
  }

  private readonly onChange = (): void => {
    const now = this.clock();
    if (document.visibilityState === 'hidden') {
      if (this.hiddenAt !== null) return;
      this.hiddenAt = now;
      this.callbacks.onHidden(now);
    } else if (this.hiddenAt !== null) {
      const hiddenMs = now - this.hiddenAt;
      this.hiddenAt = null;
      this.callbacks.onVisible(now, hiddenMs);
    }
  };
}
