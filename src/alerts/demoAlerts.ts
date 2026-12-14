import type { AlertLevel, DetectionEventType } from '../detection/types';
import type { Alarm } from './alarm';
import type { Flash } from './flash';
import { AlertPolicy } from './policy';

export interface DemoAlertSinks {
  alarm: Pick<Alarm, 'play' | 'stop'>;
  flash: Pick<Flash, 'show' | 'hide'>;
}

interface Open {
  type: DetectionEventType;
  level: AlertLevel;
  ended: boolean;
  /** The alert stays on at least until this time, so a brief event is still noticed. */
  minUntil: number;
}

/** Shortest time an alert is shown, by level. */
export const DEMO_MIN_MS: Record<AlertLevel, number> = { 0: 0, 1: 900, 2: 1500, 3: 1500 };

/**
 * Alert output for the live monitor. It follows the same rules as a trip: level
 * 1 is a silent hint, level 2 and above sound the alarm when sound is on, and
 * the cooldowns and the audible limit apply. Nothing latches, so a siren ends
 * with its event and a repeated demonstration never needs a tap.
 */
export class DemoAlerts {
  private readonly open = new Map<string, Open>();
  private readonly policy = new AlertPolicy();
  private output: AlertLevel = 0;
  private sound = true;
  private soundPlaying = false;

  constructor(
    private readonly sinks: DemoAlertSinks,
    private readonly now: () => number = () => performance.now(),
    private readonly onLevel: (level: AlertLevel) => void = () => undefined,
  ) {}

  get soundEnabled(): boolean {
    return this.sound;
  }

  /** Highest level being shown: 1 is a hint, 2 and 3 sound the alarm. */
  get level(): AlertLevel {
    return this.output;
  }

  setSound(enabled: boolean): void {
    this.sound = enabled;
    this.apply();
  }

  handleStart(id: string, type: DetectionEventType, level: AlertLevel): void {
    const now = this.now();
    // Low light is a one-time notice, shown as a silent hint.
    const decision = this.policy.decide(type, type === 'LOW_LIGHT' ? 1 : level, now);
    if (!decision) return;
    this.open.set(id, { type, level: decision.level, ended: false, minUntil: now + DEMO_MIN_MS[decision.level] });
    this.tick();
  }

  handleEnd(id: string): void {
    const entry = this.open.get(id);
    if (!entry) return;
    entry.ended = true;
    this.policy.ended(entry.type, this.now());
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
      if (highest === 2) this.sinks.flash.show(2);
      else this.sinks.flash.hide();
      this.onLevel(highest);
    }
    this.apply();
  }

  reset(): void {
    this.open.clear();
    this.policy.reset();
    const changed = this.output !== 0;
    this.output = 0;
    this.sinks.flash.hide();
    this.apply();
    if (changed) this.onLevel(0);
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
