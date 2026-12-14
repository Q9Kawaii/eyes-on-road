import type { AlertLevel, DetectionEventType } from '../detection/types';

/** Timing rules that keep alerts rare enough to be taken seriously. */
export const POLICY = {
  /** After an alert of a type ends, the same type stays quiet for this long. */
  cooldownMs: 30_000,
  /** At most one audible alert in this window, except for a microsleep. */
  audibleGapMs: 10_000,
  /** The same type is spoken at most this often. */
  voiceGapMs: 60_000,
  /** Two level 2 drowsiness alerts inside this window raise the second to level 3. */
  repeatWindowMs: 5 * 60_000,
  /** A tap on the level 3 banner silences the siren for this long. */
  silenceMs: 30_000,
  /** Level 3 stops once eyes are open and the face is forward for this long. */
  recoverMs: 1500,
} as const;

/** Event types that point to drowsiness rather than distraction. */
export const DROWSY_TYPES: ReadonlySet<DetectionEventType> = new Set<DetectionEventType>([
  'EYES_CLOSED',
  'MICROSLEEP',
  'HEAD_NOD',
  'FATIGUE',
]);

export interface AlertDecision {
  /** Level to present. Level 1 is a silent banner. */
  level: AlertLevel;
  /** True when the alarm may sound. */
  audible: boolean;
  /** True when the spoken message may be played. */
  speak: boolean;
}

/**
 * Decides how an event is presented: silently, audibly or not at all. It holds
 * the cooldowns and rate limits, so the controllers only play what it allows.
 * Time is passed in, so the rules are easy to test.
 */
export class AlertPolicy {
  private readonly endedAt = new Map<DetectionEventType, number>();
  private readonly spokenAt = new Map<DetectionEventType, number>();
  private readonly drowsy: number[] = [];
  private lastAudibleAt = Number.NEGATIVE_INFINITY;

  /**
   * Returns how to present a starting event, or null when the type is cooling
   * down. Level 0 events are never presented.
   */
  decide(type: DetectionEventType, eventLevel: AlertLevel, now: number): AlertDecision | null {
    if (eventLevel === 0) return null;
    if (type === 'MICROSLEEP' || eventLevel === 3) {
      this.lastAudibleAt = now;
      return { level: 3, audible: true, speak: this.claimVoice(type, now) };
    }
    if (this.coolingDown(type, now)) return null;

    let level: AlertLevel = eventLevel;
    if (level === 2 && DROWSY_TYPES.has(type)) {
      const recent = this.drowsy.filter((t) => now - t < POLICY.repeatWindowMs);
      if (recent.length > 0) {
        level = 3;
        this.drowsy.length = 0;
      } else {
        this.drowsy.length = 0;
        this.drowsy.push(now);
      }
    }
    if (level === 1) return { level: 1, audible: false, speak: false };

    const audible = now - this.lastAudibleAt >= POLICY.audibleGapMs;
    if (!audible) return { level: 1, audible: false, speak: false };
    this.lastAudibleAt = now;
    return { level, audible: true, speak: this.claimVoice(type, now) };
  }

  /** Records that an alert of this type finished, which starts its cooldown. */
  ended(type: DetectionEventType, now: number): void {
    this.endedAt.set(type, now);
  }

  reset(): void {
    this.endedAt.clear();
    this.spokenAt.clear();
    this.drowsy.length = 0;
    this.lastAudibleAt = Number.NEGATIVE_INFINITY;
  }

  private coolingDown(type: DetectionEventType, now: number): boolean {
    const end = this.endedAt.get(type);
    return end !== undefined && now - end < POLICY.cooldownMs;
  }

  private claimVoice(type: DetectionEventType, now: number): boolean {
    const last = this.spokenAt.get(type);
    if (last !== undefined && now - last < POLICY.voiceGapMs) return false;
    this.spokenAt.set(type, now);
    return true;
  }
}
