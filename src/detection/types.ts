export type AlertLevel = 1 | 2 | 3;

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
  | 'TAMPER_APP_HIDDEN';

export interface DetectionEvent {
  id: string;
  tripId: string;
  type: DetectionEventType;
  level: AlertLevel;
  /** ISO 8601 timestamp. */
  startedAt: string;
  durationMs: number;
  metrics: Record<string, number>;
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
  /** 0 (looking ahead) to 1 (eyes fully off-axis). */
  gazeOff: number;
  interOcularPx: number;
}

export interface FrameMetrics {
  /** Monotonic milliseconds. */
  timestamp: number;
  face: FaceMetrics | null;
  phoneDetected: boolean;
  lowLight: boolean;
  blocked: boolean;
}

/** Driver-specific neutral values captured during calibration. */
export interface Baseline {
  earOpen: number;
  marRest: number;
  pitch: number;
  yaw: number;
}
