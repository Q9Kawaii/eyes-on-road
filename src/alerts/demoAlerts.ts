import type { AlertLevel } from '../detection/types';
import type { Alarm } from './alarm';
import type { Flash } from './flash';

export interface DemoAlertSinks {
  alarm: Pick<Alarm, 'play' | 'stop'>;
  flash: Pick<Flash, 'show' | 'hide'>;
}

interface Open {
  level: AlertLevel;
  ended: boolean;
  /** The alert stays on at least until this time, so a brief event is still noticed. */
  minUntil: number;
}

/** Shortest time an alert is shown, by level. */
export const DEMO_MIN_MS: Record<AlertLevel, number> = { 0: 0, 1: 900, 2: 1500, 3: 1500 };

/**
 * Simple alert output for the live monitor. A subtle flash shows for level 1 and
 * above and the alarm sounds for level 2 and above, when sound is on. Unlike
 * trip alerts nothing escalates or latches, so repeated demonstrations never
 * need to be acknowledged.
 */
export class DemoAlerts {
  private readonly open = new Map<string, Open>();
  private output: AlertLevel = 0;
  private sound = true;
  private soundPlaying = false;

  constructor(
    private readonly sinks: DemoAlertSinks,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get soundEnabled(): boolean {
    return this.sound;
  }

  get level(): AlertLevel {
    return this.output;
  }

  setSound(enabled: boolean): void {
    this.sound = enabled;
    this.apply();
  }

  handleStart(id: string, level: AlertLevel): void {
    if (level === 0) return;
    this.open.set(id, { level, ended: false, minUntil: this.now() + DEMO_MIN_MS[level] });
    this.tick();
  }

  handleEnd(id: string): void {
    const entry = this.open.get(id);
    if (!entry) return;
    entry.ended = true;
    this.tick();
  }

  /** Expires finished alerts and updates the output. Call about ten times a second. */
  tick(): void {
    const now = this.now();
    let highest: AlertLevel = 0;
    for (const [id, entry] of this.open) {
      if (entry.ended && now >= entry.minUntil) {
        this.open.delete(id);
        continue;
      }
      if (entry.level > highest) highest = entry.level;
    }
    if (highest !== this.output) {
      this.output = highest;
      if (highest === 0) this.sinks.flash.hide();
      else this.sinks.flash.show(highest);
    }
    this.apply();
  }

  reset(): void {
    this.open.clear();
    this.output = 0;
    this.sinks.flash.hide();
    this.apply();
  }

  private apply(): void {
    const wanted = this.sound && this.output >= 2;
    if (wanted) {
      this.sinks.alarm.play(this.output);
      this.soundPlaying = true;
    } else if (this.soundPlaying) {
      this.sinks.alarm.stop();
      this.soundPlaying = false;
    }
  }
}
