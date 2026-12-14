export interface FatigueInputs {
  /** Eyes-closed fraction over the last 60 s, 0 to 1. */
  perclos: number;
  /** Yawns in the last 10 minutes. */
  yawns: number;
  /** Weighted count of drowsiness events in the last 10 minutes. */
  eventWeight: number;
  /** Blinks per minute, or null while there is too little data. */
  blinkRate: number | null;
}

export const NORMAL_BLINK_MIN = 12;
export const NORMAL_BLINK_MAX = 25;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Normalised deviation of the blink rate from the typical 12 to 25 per minute range. */
export function blinkDeviation(rate: number | null): number {
  if (rate === null) return 0;
  if (rate < NORMAL_BLINK_MIN) return clamp01((NORMAL_BLINK_MIN - rate) / NORMAL_BLINK_MIN);
  if (rate > NORMAL_BLINK_MAX) return clamp01((rate - NORMAL_BLINK_MAX) / 15);
  return 0;
}

/**
 * Instantaneous fatigue target, 0 to 100:
 *
 *   100 * (0.40 * clamp(perclos / 0.30)
 *        + 0.20 * clamp(yawns / 4)
 *        + 0.20 * clamp(eventWeight / 6)
 *        + 0.20 * blinkDeviation(blinkRate))
 *
 * PERCLOS dominates because it is the best validated drowsiness measure. A
 * PERCLOS of 0.30 alone gives 40, and all four terms saturating gives 100.
 * The engine smooths this value over time before exposing it.
 */
export function fatigueTarget(inputs: FatigueInputs): number {
  const score =
    0.4 * clamp01(inputs.perclos / 0.3) +
    0.2 * clamp01(inputs.yawns / 4) +
    0.2 * clamp01(inputs.eventWeight / 6) +
    0.2 * blinkDeviation(inputs.blinkRate);
  return Math.round(score * 1000) / 10;
}
