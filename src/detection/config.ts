import type { Sensitivity } from './types';

/** Duration multipliers applied to every sustain requirement. */
export const SENSITIVITY_FACTOR: Record<Sensitivity, number> = {
  low: 1.4,
  medium: 1,
  high: 0.7,
};

export const RULES = {
  /**
   * Eyes are closed when the blink blendshape agrees with a lowered EAR, or when EAR alone is very low:
   *   (blink >= max(eyeBlinkMin, blinkOpen + eyeBlinkAboveOpen) AND ear < earOpen * earSoftRatio)
   *   OR ear < earOpen * earHardRatio.
   * Lowered lids from looking down at a phone reduce EAR without raising the blink score, which is why EAR
   * alone is held to the hard ratio.
   */
  earSoftRatio: 0.85,
  earHardRatio: 0.55,
  eyeBlinkMin: 0.5,
  eyeBlinkAboveOpen: 0.3,
  /** While the eyes point at least this far below the road baseline the EAR-only branch is ignored unless blink agrees. */
  eyeGazeDownGuard: 0.25,
  /** Below this frame rate a single open frame ends a closure; above it the release hold bridges noise. */
  lowFps: 10,
  /** Closures shorter than this are blinks. */
  blinkMaxMs: 400,
  /** Closures shorter than this are noise, not blinks. */
  blinkMinMs: 40,
  /** A blink or eye closure stays flagged in live views for at least this long. */
  blinkLatchMs: 400,
  eyesClosedMs: 1800,
  microsleepMs: 2500,

  perclosLevel1: 0.2,
  perclosLevel2: 0.3,
  /** An active fatigue event is held until PERCLOS drops below this. */
  perclosRelease: 0.16,
  /** PERCLOS is ignored until a full window of data exists. */
  perclosWarmupMs: 60_000,

  yawnMar: 0.6,
  yawnJaw: 0.6,
  /** The mouth threshold rises when the resting mouth is already open. */
  yawnMarAboveRest: 0.3,
  yawnMs: 1500,
  yawnsForFatigue: 3,
  yawnWindowMs: 10 * 60_000,

  /** A nod is the head dropping this far below the baseline pitch (negative pitch is head down). */
  nodPitchDeg: 20,
  nodMs: 1500,
  /** A drowsy nod needs eyes closing, or a blink score at least this high, for part of the episode... */
  nodBlink: 0.4,
  nodEyesMinMs: 400,
  /** ...or a quick drop and recovery: this many drops of this duration inside the window. */
  nodBobMinMs: 200,
  nodBobMaxMs: 1200,
  nodBobs: 2,
  nodBobWindowMs: 8000,
  /** A drop counts as recovered once the pitch is back within this many degrees of the baseline. */
  nodRecoverDeg: 8,

  lookAwayYawDeg: 35,
  lookAwayGaze: 0.5,
  lookAwayMs: 3500,
  lookAwayLevel2Ms: 6000,

  /** Phone seen for at least this long inside the window counts as phone use. */
  phoneMs: 2500,
  phoneWindowMs: 4000,

  noFaceMs: 5000,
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

/**
 * Looking at the phone. The baseline is the driver looking at the road, and the phone sits on the windscreen,
 * usually off to one side. Angles are in degrees. Head angles for the screen case are in camera terms (absolute).
 */
export const LOOK_PHONE = {
  /** Must be held this long (scaled by sensitivity) before the event starts. Brief glances do not count. */
  ms: 2500,
  /** Screen case: the face points almost straight into the camera... */
  frontalYawDeg: 12,
  frontalPitchDeg: 15,
  /** ...and the eyes are centred on it. */
  centredGaze: 0.2,
  /** Screen case works only when the road view is clearly off the camera axis: baseline yaw or baseline gaze offset. */
  baselineYawDeg: 15,
  baselineGaze: 0.25,
  /** Lap case: gaze below the road baseline by this much, or ... */
  gazeDown: 0.35,
  /** ... head pitched DOWN (negative pitch) beyond baseline by this much together with a smaller gaze drop. */
  pitchDeg: 20,
  supportGazeDown: 0.15,
} as const;

/** Detection of the phone being taken out of its windscreen stand, from the motion sensors. Gravity angles are in degrees. */
export const MOUNT = {
  /** The reference orientation is the median of the samples in this window after calibration. */
  referenceMs: 1000,
  referenceMinSamples: 10,
  /** Time constant of the low-pass filter that isolates gravity. Vibration, braking and turns are shorter than this or too weak to move it far. */
  gravityTauMs: 500,
  /** Removed when the gravity angle from the reference stays above this angle for this long. */
  removedAngleDeg: 30,
  removedHoldMs: 2000,
  /** Removed also when the phone is being handled: strong movement beyond gravity for this long together with a tilt. */
  handlingAccel: 4,
  handlingHoldMs: 700,
  /** Handling counts as continuous across gaps shorter than this, so brief spikes are tolerated. */
  handlingGapMs: 150,
  handlingAngleDeg: 15,
  /** Back in the stand when the angle stays within this for this long. */
  restoredAngleDeg: 12,
  restoredHoldMs: 3000,
  /** After a return, a new removal is ignored for this long. */
  cooldownMs: 30_000,
  /** Without a usable sensor sample for this long, the feature counts as unavailable. */
  noSignalMs: 3000,
  /** A longer gap between samples restarts the filter. */
  gapResetMs: 2000,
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
  LOOKING_AT_PHONE: 8000,
  NO_FACE: 10_000,
  CAMERA_BLOCKED: 30_000,
  DEVICE_REMOVED: 30_000,
};

/** How often the slower checks run. The face landmarker runs on every processed frame. */
export const CADENCE = {
  /** Highest rate at which frames are analysed. Adaptive quality may lower it. */
  targetFps: 15,
  /** Phone detection runs at most this often. */
  phoneEveryMs: 700,
  /** Brightness and blocked-lens sampling runs at most this often. */
  qualityEveryMs: 1000,
} as const;
