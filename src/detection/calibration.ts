import type { Baseline, FaceMetrics } from './types';

export const CALIBRATION_DURATION_MS = 10_000;
export const MAX_MISSING_FACE_RATIO = 0.3;
export const MIN_SAMPLES = 30;
/** An open-eye baseline below this indicates the eyes were closed or the landmarks were poor. */
export const MIN_OPEN_EAR = 0.15;
/** Median head yaw beyond this means the phone is mounted too far to the side to see both eyes reliably. */
export const MAX_CALIBRATION_YAW_DEG = 45;

export type CalibrationFailure = 'TOO_FEW_SAMPLES' | 'FACE_MISSING' | 'EYES_NOT_OPEN' | 'ANGLE_TOO_WIDE';

export type CalibrationResult =
  | { ok: true; baseline: Baseline }
  | { ok: false; reason: CalibrationFailure };

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? 0) + upper) / 2;
}

/** Collects face samples for a fixed window and derives a robust baseline. */
export class Calibrator {
  private readonly faces: FaceMetrics[] = [];
  private total = 0;
  private startedAt: number | null = null;

  constructor(private readonly durationMs: number = CALIBRATION_DURATION_MS) {}

  /** Records one frame. Pass null when no face was detected. */
  add(timestamp: number, face: FaceMetrics | null): void {
    this.startedAt ??= timestamp;
    this.total += 1;
    if (face) this.faces.push(face);
  }

  /** Progress from 0 to 1 at the given time. */
  progress(now: number): number {
    if (this.startedAt === null) return 0;
    return Math.min(1, Math.max(0, (now - this.startedAt) / this.durationMs));
  }

  isComplete(now: number): boolean {
    return this.progress(now) >= 1;
  }

  result(): CalibrationResult {
    return computeBaseline(this.faces, this.total);
  }
}

/** Pure baseline computation: median of each metric across faces seen. */
export function computeBaseline(faces: readonly FaceMetrics[], totalSamples: number): CalibrationResult {
  if (totalSamples < MIN_SAMPLES) return { ok: false, reason: 'TOO_FEW_SAMPLES' };
  const missing = (totalSamples - faces.length) / totalSamples;
  if (missing > MAX_MISSING_FACE_RATIO) return { ok: false, reason: 'FACE_MISSING' };
  const earOpen = median(faces.map((f) => f.ear));
  if (earOpen < MIN_OPEN_EAR) return { ok: false, reason: 'EYES_NOT_OPEN' };
  const yaw = median(faces.map((f) => f.yaw));
  if (Math.abs(yaw) > MAX_CALIBRATION_YAW_DEG) return { ok: false, reason: 'ANGLE_TOO_WIDE' };
  return {
    ok: true,
    baseline: {
      earOpen,
      blinkOpen: median(faces.map((f) => f.blink)),
      marRest: median(faces.map((f) => f.mar)),
      pitch: median(faces.map((f) => f.pitch)),
      yaw,
      gazeH: median(faces.map((f) => f.gazeH)),
      gazeV: median(faces.map((f) => f.gazeV)),
    },
  };
}
