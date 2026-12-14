import type { AlertLevel } from '../detection/types';

/** Vibration patterns in milliseconds (vibrate, pause, vibrate, ...). */
export const VIBRATION_PATTERNS: Record<AlertLevel, number[]> = {
  0: [],
  1: [200, 150, 200],
  2: [400, 150, 400, 150, 400],
  3: [800, 200, 800, 200, 800, 200, 800],
};

/** Vibration feedback. Unsupported on iOS, so every call is guarded. */
export class Haptics {
  private enabled = true;

  get supported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancel();
  }

  vibrate(level: AlertLevel): boolean {
    const pattern = VIBRATION_PATTERNS[level];
    if (!this.enabled || !this.supported || pattern.length === 0) return false;
    return navigator.vibrate(pattern);
  }

  cancel(): void {
    if (this.supported) navigator.vibrate(0);
  }
}
