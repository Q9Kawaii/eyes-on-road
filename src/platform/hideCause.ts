/** Best guess of why the page was hidden. */
export type HideCause = 'screen_off' | 'other_app' | 'unknown';

/** A window blur this shortly before the page hid points to another app or the notification shade. */
export const BLUR_BEFORE_HIDE_MS = 1500;

export interface HideEvidence {
  /** Whether the screen wake lock was held at the moment of hiding. */
  wakeLockHeld: boolean;
  /** Milliseconds from the last window blur to the hide, or null when there was no recent blur. */
  blurAgoMs: number | null;
}

/**
 * A guess, not a measurement: browsers do not say why a page was hidden.
 *  - A blur just before the hide, with the screen lock still held: another app or the notification shade.
 *  - No blur and no screen lock: the screen timed out or the power button was pressed.
 *  - Anything else cannot be told apart.
 */
export function classifyHide(evidence: HideEvidence): HideCause {
  const blurred = evidence.blurAgoMs !== null && evidence.blurAgoMs >= 0 && evidence.blurAgoMs <= BLUR_BEFORE_HIDE_MS;
  if (blurred && evidence.wakeLockHeld) return 'other_app';
  if (!blurred && !evidence.wakeLockHeld) return 'screen_off';
  return 'unknown';
}
