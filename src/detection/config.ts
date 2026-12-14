import type { Sensitivity } from './types';

/** Duration multipliers applied to every sustain requirement. */
export const SENSITIVITY_FACTOR: Record<Sensitivity, number> = {
  low: 1.4,
  medium: 1,
  high: 0.7,
};

export const RULES = {
  /** Eyes count as closed below baseline EAR times this ratio. */
  earCloseRatio: 0.75,
  /** The closed-eye threshold never drops below this absolute EAR. */
  earFloor: 0.12,
  /** Closures shorter than this are blinks. */
  blinkMaxMs: 400,
  /** Closures shorter than this are noise, not blinks. */
  blinkMinMs: 40,
  /** A blink or eye closure stays flagged in live views for at least this long. */
  blinkLatchMs: 400,
  eyesClosedMs: 1200,
  microsleepMs: 2000,

  perclosLevel1: 0.15,
  perclosLevel2: 0.25,
  /** An active fatigue event is held until PERCLOS drops below this. */
  perclosRelease: 0.12,
  /** PERCLOS is ignored until this much data exists. */
  perclosWarmupMs: 20_000,

  yawnMar: 0.6,
  yawnJaw: 0.6,
  /** The mouth threshold rises when the resting mouth is already open. */
  yawnMarAboveRest: 0.3,
  yawnMs: 1500,
  yawnsForFatigue: 3,
  yawnWindowMs: 10 * 60_000,

  nodPitchDeg: 15,
  nodMs: 1000,

  lookAwayYawDeg: 30,
  lookAwayGaze: 0.5,
  lookAwayMs: 2500,
  lookAwayLevel2Ms: 4000,

  phoneMs: 1500,

  noFaceMs: 3000,
  blockedMs: 3000,
  lowLightMs: 5000,

  /** A false condition must persist this long before a sustained timer resets. */
  releaseHoldMs: 150,
  /** A gap between samples longer than this restarts all timers. */
  gapResetMs: 2000,

  blinkWindowMs: 60_000,
  blinkRateWarmupMs: 10_000,
  eventWindowMs: 10 * 60_000,
} as const;

/** Minimum time after an event of a type ends before another may start. */
export const COOLDOWN_MS: Partial<Record<string, number>> = {
  EYES_CLOSED: 5000,
  MICROSLEEP: 5000,
  FATIGUE: 30_000,
  YAWN: 3000,
  HEAD_NOD: 5000,
  LOOK_AWAY: 8000,
  PHONE_USE: 8000,
  NO_FACE: 10_000,
  CAMERA_BLOCKED: 30_000,
};
