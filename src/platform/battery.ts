export interface BatteryInfo {
  /** 0 to 1. */
  level: number;
  charging: boolean;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

type NavigatorWithBattery = Navigator & { getBattery?: () => Promise<BatteryManagerLike> };

export const LOW_BATTERY_LEVEL = 0.2;

/** True when the battery is low and not charging. */
export function isBatteryLow(info: BatteryInfo | null): boolean {
  return info !== null && !info.charging && info.level < LOW_BATTERY_LEVEL;
}

/** Battery Status API wrapper. Unsupported on Safari and Firefox, so it reports null there. */
export class BatteryMonitor {
  private manager: BatteryManagerLike | null = null;
  private listener: (() => void) | null = null;

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && typeof (navigator as NavigatorWithBattery).getBattery === 'function';
  }

  /** Starts watching. The callback receives the current state immediately and on every change. */
  async start(onChange: (info: BatteryInfo | null) => void): Promise<void> {
    const nav = navigator as NavigatorWithBattery;
    if (!nav.getBattery) {
      onChange(null);
      return;
    }
    try {
      const manager = await nav.getBattery();
      this.manager = manager;
      this.listener = () => onChange({ level: manager.level, charging: manager.charging });
      manager.addEventListener('levelchange', this.listener);
      manager.addEventListener('chargingchange', this.listener);
      this.listener();
    } catch {
      onChange(null);
    }
  }

  stop(): void {
    if (this.manager && this.listener) {
      this.manager.removeEventListener('levelchange', this.listener);
      this.manager.removeEventListener('chargingchange', this.listener);
    }
    this.manager = null;
    this.listener = null;
  }
}
