import type { AlertLevel, DetectionEvent, DetectionEventType } from '../detection/types';
import type { Alarm } from './alarm';
import type { Flash } from './flash';
import type { Haptics } from './haptics';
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
  /** Level currently being presented, 0 when silent. */
  level: AlertLevel;
  /** True while a level 3 alarm is latched until the driver acknowledges. */
  needsAcknowledge: boolean;
}

export interface EscalationOptions {
  settings?: Partial<AlertSettings>;
  now?: () => number;
  onChange?: (state: EscalationState) => void;
}

export const TIMING = {
  /** Repeats of the same event type inside this window raise the level. */
  repeatWindowMs: 2 * 60_000,
  /** The same type is not re-announced inside this window unless its level rises. */
  cooldownMs: 6000,
  /** An unresolved alert rises one level after this long at level 1 or 2. */
  persistMs: { 1: 6000, 2: 10_000 },
  /** A level 1 or 2 alert that stays unresolved stops sounding after this long. */
  maxPlayMs: { 1: 10_000, 2: 20_000 },
  /** Alerts sound at least this long even for brief events. */
  minPlayMs: { 1: 2500, 2: 3000 },
  vibrateRepeatMs: 4000,
  tickMs: 250,
} as const;

interface Alert {
  id: string;
  type: DetectionEventType;
  baseLevel: AlertLevel;
  level: AlertLevel;
  levelSince: number;
  minUntil: number;
  ended: boolean;
}

/**
 * Maps detection events to alarm, voice, vibration and flash output.
 *
 * Levels rise when a condition persists or when the same event type repeats
 * within two minutes. A level 3 alarm is latched and only stops when the driver
 * acknowledges it.
 */
export class EscalationController {
  private readonly alerts = new Map<string, Alert>();
  private readonly history = new Map<DetectionEventType, number[]>();
  private readonly lastAnnounced = new Map<DetectionEventType, { at: number; level: AlertLevel }>();
  private readonly now: () => number;
  private settings: AlertSettings;
  private timer: ReturnType<typeof setInterval> | null = null;
  private latched = false;
  private output: AlertLevel = 0;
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
    return { level: this.output, needsAcknowledge: this.latched };
  }

  updateSettings(partial: Partial<AlertSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.applySettings();
  }

  /** Handles an event that has just started. */
  handleStart(event: DetectionEvent): void {
    const now = this.now();
    const level = this.levelFor(event, now);
    const previous = this.lastAnnounced.get(event.type);
    if (previous && now - previous.at < TIMING.cooldownMs && level <= previous.level) return;
    this.lastAnnounced.set(event.type, { at: now, level });

    if (level === 0) {
      this.sinks.voice.speak(event.type, now);
      return;
    }
    this.alerts.set(event.id, {
      id: event.id,
      type: event.type,
      baseLevel: event.level,
      level,
      levelSince: now,
      minUntil: now + (level === 3 ? 0 : TIMING.minPlayMs[level]),
      ended: false,
    });
    if (level === 3) this.latched = true;
    this.sinks.voice.speak(event.type, now);
    this.startTimer();
    this.refresh();
  }

  /** Handles an event that has finished. */
  handleEnd(event: DetectionEvent): void {
    const alert = this.alerts.get(event.id);
    if (!alert) return;
    alert.ended = true;
    this.refresh();
  }

  /** The driver confirmed they are awake: clears the latched alarm and de-escalates. */
  acknowledge(): void {
    const now = this.now();
    this.latched = false;
    for (const alert of [...this.alerts.values()]) {
      if (alert.ended) {
        this.alerts.delete(alert.id);
      } else {
        alert.level = alert.baseLevel;
        alert.levelSince = now;
      }
    }
    this.refresh();
  }

  /** Silences everything, for example when the trip ends. */
  reset(): void {
    this.alerts.clear();
    this.latched = false;
    this.history.clear();
    this.lastAnnounced.clear();
    this.refresh();
  }

  private levelFor(event: DetectionEvent, now: number): AlertLevel {
    if (event.level === 0) return 0;
    const recent = (this.history.get(event.type) ?? []).filter((t) => now - t < TIMING.repeatWindowMs);
    recent.push(now);
    this.history.set(event.type, recent);
    const repeats = recent.length - 1;
    return Math.min(3, event.level + Math.min(2, repeats)) as AlertLevel;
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

  /** Advances persistence, expiry and output state. */
  private refresh(): void {
    const now = this.now();
    let highest: AlertLevel = 0;
    for (const alert of [...this.alerts.values()]) {
      if (alert.ended) {
        if (now >= alert.minUntil) this.alerts.delete(alert.id);
        else highest = Math.max(highest, alert.level) as AlertLevel;
        continue;
      }
      if (alert.level < 3 && now - alert.levelSince >= TIMING.persistMs[alert.level as 1 | 2]) {
        alert.level = (alert.level + 1) as AlertLevel;
        alert.levelSince = now;
        if (alert.level === 3) this.latched = true;
      }
      if (alert.level < 3 && now - alert.levelSince >= TIMING.maxPlayMs[alert.level as 1 | 2]) continue;
      highest = Math.max(highest, alert.level) as AlertLevel;
    }
    const desired: AlertLevel = this.latched ? 3 : highest;
    this.present(desired, now);
    if (this.alerts.size === 0 && !this.latched) this.stopTimer();
  }

  private present(desired: AlertLevel, now: number): void {
    if (desired !== this.output) {
      this.output = desired;
      if (desired === 0) {
        this.sinks.alarm.stop();
        this.sinks.flash.hide();
        this.sinks.haptics.cancel();
      } else {
        this.sinks.alarm.play(desired);
        this.sinks.flash.show(desired);
        this.sinks.haptics.vibrate(desired);
        this.lastVibrateAt = now;
      }
      this.options.onChange?.(this.state);
    } else if (desired > 0 && now - this.lastVibrateAt >= TIMING.vibrateRepeatMs) {
      this.sinks.haptics.vibrate(desired);
      this.lastVibrateAt = now;
    }
  }
}
