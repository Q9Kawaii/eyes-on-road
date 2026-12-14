/** Keeps the screen awake during a trip and re-acquires the lock when the page returns. */
export class WakeLockManager {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;

  constructor(private readonly onChange?: (held: boolean) => void) {
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  get held(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  /** Requests the lock. Returns false when unsupported or refused, so the UI can warn. */
  async request(): Promise<boolean> {
    this.wanted = true;
    return this.acquire();
  }

  async release(): Promise<void> {
    this.wanted = false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    await sentinel?.release().catch(() => undefined);
    this.onChange?.(false);
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    void this.release();
  }

  private async acquire(): Promise<boolean> {
    if (!this.supported) return false;
    if (this.held) return true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
        this.onChange?.(false);
      });
      this.sentinel = sentinel;
      this.onChange?.(true);
      return true;
    } catch {
      return false;
    }
  }

  private readonly onVisibility = (): void => {
    if (this.wanted && document.visibilityState === 'visible' && !this.held) void this.acquire();
  };
}
