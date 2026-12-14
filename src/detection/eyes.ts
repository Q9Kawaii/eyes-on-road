import { RULES } from './config';
import type { Baseline, FaceMetrics } from './types';

export type ClosedBy = 'blink' | 'ear' | null;

export interface EyeReading {
  closed: boolean;
  /** Which branch decided: the blink blendshape with a lowered EAR, or a very low EAR alone. */
  by: ClosedBy;
  /** Eye direction relative to the road baseline. Negative is down. */
  gazeDownDelta: number;
}

/** Blink score at or above which the blendshape counts as closed. */
export function blinkLimit(baseline: Baseline): number {
  return Math.max(RULES.eyeBlinkMin, baseline.blinkOpen + RULES.eyeBlinkAboveOpen);
}

/** EAR below this closes the eyes when the blink score agrees. */
export function earSoftLimit(baseline: Baseline): number {
  return baseline.earOpen * RULES.earSoftRatio;
}

/** EAR below this closes the eyes on its own. */
export function earHardLimit(baseline: Baseline): number {
  return baseline.earOpen * RULES.earHardRatio;
}

/**
 * The single eyes-closed decision used by EYES_CLOSED, MICROSLEEP, PERCLOS and blink counting.
 * Without blendshapes blink is 0 and gaze delta is 0, so only the hard EAR floor applies.
 */
export function readEyes(face: FaceMetrics | null, baseline: Baseline): EyeReading {
  if (!face) return { closed: false, by: null, gazeDownDelta: 0 };
  const gazeDownDelta = face.gazeV - baseline.gazeV;
  if (face.blink >= blinkLimit(baseline) && face.ear < earSoftLimit(baseline)) {
    return { closed: true, by: 'blink', gazeDownDelta };
  }
  const gazeDown = gazeDownDelta <= -RULES.eyeGazeDownGuard;
  if (!gazeDown && face.ear < earHardLimit(baseline)) return { closed: true, by: 'ear', gazeDownDelta };
  return { closed: false, by: null, gazeDownDelta };
}
