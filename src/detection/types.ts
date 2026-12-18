/** 0 is informational (no alarm), 3 is the most severe. */
export type AlertLevel = 0 | 1 | 2 | 3;

export type DetectionEventType =
  | 'EYES_CLOSED'
  | 'MICROSLEEP'
  | 'FATIGUE'
  | 'YAWN'
  | 'HEAD_NOD'
  | 'LOOK_AWAY'
  | 'PHONE_USE'
  | 'NO_FACE'
  | 'CAMERA_BLOCKED'
  | 'LOW_LIGHT'
  | 'TAMPER_APP_HIDDEN'
  | 'CAMERA_LOST'
  | 'DEVICE_REMOVED'
  | 'LOOKING_AT_PHONE'
  | 'OFFLINE'
  | 'PHONE_CALL'
  | 'APP_CLOSED'
  | 'MONITORING_PAUSED'
  | 'APP_UNFOCUSED';

export interface DetectionEvent {
  id: string;
  tripId: string;
  type: DetectionEventType;
  level: AlertLevel;
  /** ISO 8601 timestamp. */
  startedAt: string;
  durationMs: number;
  /** Numbers measured for the event. A few events also carry a short text such as a reason. */
  metrics: Record<string, number | string>;
  /** Set by the driver when the alert was unwarranted. */
  falseAlarm?: boolean;
}

/** Per-face measurements for a single frame. Angles are in degrees. */
export interface FaceMetrics {
  ear: number;
  earLeft: number;
  earRight: number;
  mar: number;
  jawOpen: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 (eyes on the camera axis) to 1 (fully off-axis): the larger of |gazeH| and |gazeV|. Absolute, not relative to a baseline. */
  gazeOff: number;
  /** Signed horizontal eye direction from the blendshapes, -1 to 1. */
  gazeH: number;
  /** Signed vertical eye direction from the blendshapes, -1 to 1. */
  gazeV: number;
  interOcularPx: number;
  /** eyeBlinkLeft and eyeBlinkRight blendshapes, 0 (open) to 1 (closed). Zero when the model gives no blendshapes. */
  blinkLeft: number;
  blinkRight: number;
  /** Mean of blinkLeft and blinkRight. Lowered lids from looking down raise EAR-based closure far more than this. */
  blink: number;
}

/** Frame luminance summary used for low-light and blocked-camera checks. */
export interface FrameLight {
  mean: number;
  stdDev: number;
}

/** One engine input. */
export interface FrameSample {
  /** Monotonic milliseconds. */
  t: number;
  face: FaceMetrics | null;
  /** Phone detector result for this frame, or null when the detector did not run. */
  phoneDetected: boolean | null;
  /** Latest luminance stats, or null when not sampled this frame. */
  light: FrameLight | null;
}

export type Sensitivity = 'low' | 'medium' | 'high';

export type DriverState = 'ok' | 'caution' | 'danger';

export interface EngineStatus {
  state: DriverState;
  /** 0 (alert) to 100 (severely fatigued). */
  fatigueScore: number;
  /** 0 to 100: evidence of tiredness over the whole trip, fading slowly. */
  tripFatigue: number;
  /** Fraction of the last 60 s with eyes closed, 0 to 1. */
  perclos: number;
  /** Blinks per minute over the last 60 s. */
  blinkRate: number;
  lastEvent: DetectionEvent | null;
}

/** Driver-specific neutral values captured during calibration. */
export interface Baseline {
  earOpen: number;
  /** Median blink blendshape score with the eyes open. */
  blinkOpen: number;
  marRest: number;
  pitch: number;
  yaw: number;
  /** Typical eye direction while looking at the road. Gaze is measured relative to it, so an off-axis mount works. */
  gazeH: number;
  gazeV: number;
}
