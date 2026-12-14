import type { AlertLevel, DetectionEvent, DetectionEventType } from '../detection/types';
import type { Alarm } from './alarm';
import type { Flash } from './flash';
import type { Haptics } from './haptics';
import { AlertPolicy, POLICY } from './policy';
import type { Voice } from './voice';

export interface AlertSettings {
  voiceEnabled: boolean;
  /** 0 to 1. */
  volume: number;
  vibrationEnabled: boolean;
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = { voiceEnabled: true, volume: 0.8, vibrationEnabled: true };

export interface AlertSinks {
  alarm: Pick<Alarm, 'play' | 'stop' | 'setVolume'>;
  voice: Pick<Voice, 'speak' | 'cancel' | 'setEnabled' | 'setVolume'>;
  haptics: Pick<Haptics, 'vibrate' | 'cancel' | 'setEnabled'>;
  flash: Pick<Flash, 'show' | 'hide'>;
}

export interface EscalationState {
  /** Level currently being presented, 0 when nothing is shown. Level 1 is a silent banner. */
  level: AlertLevel;
  /** True while the driver has silenced a level 3 siren. */
  silenced: boolean;
}

export interface EscalationOptions {
  settings?: Partial<AlertSettings>;
  now?: () => number;
  onChange?: (state: EscalationState) => void;
}

export const TIMING = {
  /** A silent banner stays at least this long, even for a brief event. */
  minPlayMs: { 1: 2500, 2: 3000 },
  vibrateRepeatMs: 4000,
  tickMs: 250,
} as const;

interface Alert {
  id: string;
  type: DetectionEventType;
  level: AlertLevel;
  ended: boolean;
  /** Level 1 and 2 alerts stay at least until this time. */
  minUntil: number;
}

/**
 * Maps detection events to a banner, alarm, voice, vibration and flash.
 *
 * Level 1 is a silent banner. Level 2 sounds the alarm. Level 3 is a siren
 * for a microsleep or a repeated drowsiness alert; it does not block the
 * screen and stops by itself once the driver's eyes are open and the face is
 * forward for a moment. The cooldowns and rate limits live in AlertPolicy.
 */
export class EscalationController {
  private readonly alerts = new Map<string, Alert>();
  private readonly policy = new AlertPolicy();
  private readonly now: () => number;
  private settings: AlertSettings;
  private timer: ReturnType<typeof setInterval> | null = null;
  private output: AlertLevel = 0;
  private sounding: AlertLevel = 0;
  private silencedUntil = Number.NEGATIVE_INFINITY;
  private attentiveSince: number | null = null;
  private lastSilenced = false;
  private lastVibrateAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly sinks: AlertSinks,
    private readonly options: EscalationOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.settings = { ...DEFAULT_ALERT_SETTINGS, ...options.settings };
    this.applySettings();
  }

  get state(): EscalationState {
    return { level: this.output, silenced: this.lastSilenced };
  }

  updateSettings(partial: Partial<AlertSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.applySettings();
  }

  /** Handles an event that has just started. */
  handleStart(event: DetectionEvent): void {
    const now = this.now();
    // Low light is a one-time notice: a silent banner, whatever the event level.
    // A phone taken out of its stand is logged at level 2 but presented quietly: a banner and a short spoken
    // message, without the alarm, which would only add to the distraction.
    const quiet = event.type === 'LOW_LIGHT' || event.type === 'DEVICE_REMOVED';
    const base: AlertLevel = quiet ? 1 : event.level;
    const decision = this.policy.decide(event.type, base, now);
    if (!decision) return;
    this.alerts.set(event.id, {
      id: event.id,
      type: event.type,
      level: decision.level,
      ended: false,
      minUntil: now + (decision.level === 3 || decision.level === 0 ? 0 : TIMING.minPlayMs[decision.level]),
    });
    if (decision.speak || event.type === 'DEVICE_REMOVED') this.sinks.voice.speak(event.type, now);
    this.startTimer();
    this.refresh();
  }

  /** Handles an event that has finished. */
  handleEnd(event: DetectionEvent): void {
    const alert = this.alerts.get(event.id);
    if (!alert) return;
    alert.ended = true;
    this.policy.ended(alert.type, this.now());
    this.refresh();
  }

  /**
   * Reports whether the driver looks recovered: eyes open and face forward.
   * Call it for every frame. A level 3 alert stops after this holds for a moment.
   */
  observe(attentive: boolean): void {
    if (!attentive) this.attentiveSince = null;
    else this.attentiveSince ??= this.now();
    if (this.hasLevel3()) this.refresh();
  }

  /** The driver tapped the banner: the siren pauses for a short time. */
  silence(): void {
    if (!this.hasLevel3()) return;
    this.silencedUntil = this.now() + POLICY.silenceMs;
    this.refresh();
  }

  /** Silences everything, for example when the trip ends. */
  reset(): void {
    this.alerts.clear();
    this.policy.reset();
    this.silencedUntil = Number.NEGATIVE_INFINITY;
    this.attentiveSince = null;
    this.refresh();
  }

  private hasLevel3(): boolean {
    for (const alert of this.alerts.values()) if (alert.level === 3) return true;
    return false;
  }

  private applySettings(): void {
    this.sinks.alarm.setVolume(this.settings.volume);
    this.sinks.voice.setVolume(this.settings.volume);
    this.sinks.voice.setEnabled(this.settings.voiceEnabled);
    this.sinks.haptics.setEnabled(this.settings.vibrationEnabled);
  }

  private startTimer(): void {
    this.timer ??= setInterval(() => this.refresh(), TIMING.tickMs);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Expires finished alerts and updates the output. */
  private refresh(): void {
    const now = this.now();
    const recovered = this.attentiveSince !== null && now - this.attentiveSince >= POLICY.recoverMs;
    let highest: AlertLevel = 0;
    for (const alert of [...this.alerts.values()]) {
      if (alert.level === 3) {
        if (recovered) this.alerts.delete(alert.id);
        else highest = 3;
        continue;
      }
      if (alert.ended && now >= alert.minUntil) {
        this.alerts.delete(alert.id);
        continue;
      }
      highest = Math.max(highest, alert.level) as AlertLevel;
    }
    if (highest < 3) this.silencedUntil = Number.NEGATIVE_INFINITY;
    this.present(highest, now);
    if (this.alerts.size === 0) this.stopTimer();
  }

  private present(desired: AlertLevel, now: number): void {
    const silenced = desired === 3 && now < this.silencedUntil;
    const sound: AlertLevel = desired >= 2 && !silenced ? desired : 0;
    if (sound !== this.sounding) {
      this.sounding = sound;
      if (sound === 0) {
        this.sinks.alarm.stop();
        this.sinks.flash.hide();
        this.sinks.haptics.cancel();
      } else {
        this.sinks.alarm.play(sound);
        if (sound === 2) this.sinks.flash.show(2);
        else this.sinks.flash.hide();
        this.sinks.haptics.vibrate(sound);
        this.lastVibrateAt = now;
      }
    } else if (sound > 0 && now - this.lastVibrateAt >= TIMING.vibrateRepeatMs) {
      this.sinks.haptics.vibrate(sound);
      this.lastVibrateAt = now;
    }
    if (desired !== this.output || silenced !== this.lastSilenced) {
      this.output = desired;
      this.lastSilenced = silenced;
      this.options.onChange?.(this.state);
    }
  }
}
