import { KeepAwakeVideo, type KeepAwake } from './keepAwakeVideo';

/** The part of WakeLockSentinel the manager relies on. */
export interface SentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

/** Everything the manager needs from the browser, so the retry logic can be tested with fakes. */
export interface WakeLockEnv {
  /** Requests a screen wake lock, or null where the API does not exist. */
  request: (() => Promise<SentinelLike>) | null;
  visible(): boolean;
  now(): number;
  onVisibilityChange(listener: () => void): () => void;
  /** First pointer or key press, which some browsers need as user activation. */
  onGesture(listener: () => void): () => void;
  every(ms: number, task: () => void): () => void;
  /** Muted looping video, used when the API is missing or keeps failing. */
  fallback: KeepAwake | null;
}

/** How often a lock that is wanted but not held is requested again. */
export const WAKE_RETRY_MS = 4000;
/** Failed requests in a row before the video backup starts. */
export const FALLBACK_AFTER_FAILURES = 2;
/** Failed requests in a row before the driver is told to fix the phone settings. */
export const WARN_AFTER_FAILURES = 3;
/** A lock released this shortly before the page was hidden still counts as held at that moment. */
export const HIDE_GRACE_MS = 1500;

export function browserWakeLockEnv(): WakeLockEnv {
  const api = typeof navigator !== 'undefined' && 'wakeLock' in navigator ? navigator.wakeLock : null;
  return {
    request: api ? () => api.request('screen') : null,
    visible: () => document.visibilityState === 'visible',
    now: () => performance.now(),
    onVisibilityChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    onGesture: (listener) => {
      document.addEventListener('pointerdown', listener, true);
      document.addEventListener('keydown', listener, true);
      return () => {
        document.removeEventListener('pointerdown', listener, true);
        document.removeEventListener('keydown', listener, true);
      };
    },
    every: (ms, task) => {
      const timer = setInterval(task, ms);
      return () => clearInterval(timer);
    },
    fallback: new KeepAwakeVideo(),
  };
}

/**
 * Keeps the screen awake while it is wanted. The lock is requested again whenever the system releases it,
 * every few seconds while it is not held, and on the next touch or key press (some browsers need a gesture).
 * When the API is missing or keeps failing, a muted looping video does the same job.
 */
export class WakeLockManager {
  private sentinel: SentinelLike | null = null;
  private wanted = false;
  private failures = 0;
  private acquiring: Promise<boolean> | null = null;
  /** When the lock was last lost, on the env clock, or null while it is held or was never held. */
  private lostAt: number | null = null;
  private stops: (() => void)[] = [];

  constructor(
    private readonly onChange?: (held: boolean) => void,
    private readonly env: WakeLockEnv = browserWakeLockEnv(),
  ) {}

  /** The API or the video backup can be tried. */
  get supported(): boolean {
    return this.env.request !== null || this.env.fallback !== null;
  }

  get held(): boolean {
    return this.apiHeld || (this.env.fallback?.playing ?? false);
  }

  /** Which mechanism holds the screen right now. */
  get via(): 'api' | 'video' | null {
    if (this.apiHeld) return 'api';
    return this.env.fallback?.playing ? 'video' : null;
  }

  /** Wanted and still not held after several attempts: the driver should change phone settings. */
  get atRisk(): boolean {
    return this.wanted && !this.held && (this.failures >= WARN_AFTER_FAILURES || !this.supported);
  }

  /**
   * Whether the screen was held when the page went hidden. The system releases the lock as the page hides, and the
   * release event can come just before the visibility event, so a loss within a short grace period still counts.
   * This is a best guess.
   */
  heldAtHide(): boolean {
    if (this.held) return true;
    return this.lostAt !== null && this.env.now() - this.lostAt <= HIDE_GRACE_MS;
  }

  /** Starts holding the screen. Returns whether it is held after the first attempt. */
  async request(): Promise<boolean> {
    if (!this.wanted) {
      this.wanted = true;
      this.stops.push(
        this.env.onVisibilityChange(() => {
          if (this.env.visible()) void this.acquire();
        }),
        this.env.onGesture(() => {
          if (!this.apiHeld) void this.acquire();
        }),
        this.env.every(WAKE_RETRY_MS, () => {
          if (!this.apiHeld && this.env.visible()) void this.acquire();
        }),
      );
    }
    return this.acquire();
  }

  async release(): Promise<void> {
    this.wanted = false;
    for (const stop of this.stops.splice(0)) stop();
    const sentinel = this.sentinel;
    this.sentinel = null;
    this.lostAt = null;
    this.failures = 0;
    this.env.fallback?.stop();
    await sentinel?.release().catch(() => undefined);
    this.onChange?.(false);
  }

  dispose(): void {
    void this.release();
  }

  private get apiHeld(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  private acquire(): Promise<boolean> {
    this.acquiring ??= this.tryAcquire().finally(() => {
      this.acquiring = null;
    });
    return this.acquiring;
  }

  private async tryAcquire(): Promise<boolean> {
    if (!this.wanted) return false;
    if (this.apiHeld) return true;
    if (this.env.request && this.env.visible()) {
      try {
        const sentinel = await this.env.request();
        if (!this.wanted) {
          void sentinel.release().catch(() => undefined);
          return false;
        }
        sentinel.addEventListener('release', () => this.handleReleased(sentinel));
        this.sentinel = sentinel;
        this.failures = 0;
        this.lostAt = null;
        // The real lock replaces the backup.
        this.env.fallback?.stop();
        this.onChange?.(true);
        return true;
      } catch {
        this.failures += 1;
      }
    } else if (!this.env.request) {
      this.failures += 1;
    }
    if (this.wanted && this.env.visible() && (!this.env.request || this.failures >= FALLBACK_AFTER_FAILURES) && this.env.fallback) {
      if (await this.env.fallback.start()) this.onChange?.(true);
    }
    if (!this.held) this.onChange?.(false);
    return this.held;
  }

  /** The system took the lock away. While the page is visible and the lock is wanted, ask again at once. */
  private handleReleased(sentinel: SentinelLike): void {
    if (this.sentinel !== sentinel) return;
    this.sentinel = null;
    this.lostAt = this.env.now();
    this.onChange?.(this.held);
    if (this.wanted && this.env.visible()) void this.acquire();
  }
}

/** Holds the screen awake until the returned function is called. For screens that run the camera outside a trip. */
export function holdScreenAwake(): () => void {
  const manager = new WakeLockManager();
  void manager.request().catch(() => undefined);
  return () => manager.dispose();
}
