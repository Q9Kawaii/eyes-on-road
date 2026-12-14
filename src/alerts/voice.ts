import type { DetectionEventType } from '../detection/types';

export const VOICE_MESSAGES: Partial<Record<DetectionEventType, string>> = {
  EYES_CLOSED: 'Eyes on the road',
  MICROSLEEP: 'Take a break soon',
  FATIGUE: 'You appear tired. Consider taking a break',
  HEAD_NOD: 'Stay alert',
  LOOK_AWAY: 'Eyes on the road',
  PHONE_USE: 'Put the phone down',
  LOOKING_AT_PHONE: 'Eyes on the road',
  NO_FACE: 'Face not visible. Check the camera position',
  CAMERA_BLOCKED: 'The camera is covered',
  LOW_LIGHT: 'Low light. Detection may be less accurate',
  CAMERA_LOST: 'Camera connection lost',
  DEVICE_REMOVED: 'Put the phone back in the stand',
  TAMPER_APP_HIDDEN: 'Return to the app to resume monitoring',
};

export const MIN_VOICE_GAP_MS = 4000;

/** Short spoken warnings, rate limited so messages do not stack up. */
export class Voice {
  private enabled = true;
  private lastSpokenAt = Number.NEGATIVE_INFINITY;
  private volume = 1;

  get supported(): boolean {
    return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancel();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
  }

  /** Speaks the message for an event type. Returns true if speech was started. */
  speak(type: DetectionEventType, now: number = performance.now()): boolean {
    const text = VOICE_MESSAGES[type];
    if (!this.enabled || !this.supported || !text) return false;
    if (now - this.lastSpokenAt < MIN_VOICE_GAP_MS) return false;
    this.lastSpokenAt = now;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 1.05;
    utterance.volume = this.volume;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    return true;
  }

  cancel(): void {
    if (this.supported) speechSynthesis.cancel();
  }
}
