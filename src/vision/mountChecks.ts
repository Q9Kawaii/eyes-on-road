import type { FaceMetrics } from '../detection/types';
import { LOW_LIGHT_MEAN } from './frameQuality';

export type CheckId = 'face' | 'centered' | 'distance' | 'lighting' | 'straight';

export interface MountCheck {
  id: CheckId;
  ok: boolean;
  label: string;
  /** What to change when the check fails. */
  hint: string;
}

export interface MountInput {
  face: FaceMetrics | null;
  /** Midpoint between the eyes in normalised image coordinates (0 to 1), or null without a face. */
  center: { x: number; y: number } | null;
  /** Mean frame luminance (0 to 255), or null before the first sample. */
  luminance: number | null;
  /** Width of the video frame in pixels. */
  frameWidth: number;
}

/** Acceptable eye distance as a fraction of the frame width. At 640 px this is about 58 to 192 px. */
export const INTER_OCULAR_MIN_RATIO = 0.09;
export const INTER_OCULAR_MAX_RATIO = 0.3;
export const CENTER_X_RANGE: readonly [number, number] = [0.3, 0.7];
export const CENTER_Y_RANGE: readonly [number, number] = [0.2, 0.65];
export const MAX_SETUP_YAW_DEG = 15;
export const MAX_SETUP_PITCH_DEG = 20;
export const OVEREXPOSED_MEAN = 215;

function within(value: number, [low, high]: readonly [number, number]): boolean {
  return value >= low && value <= high;
}

/** Live checks shown while the driver positions the phone or webcam. */
export function evaluateMount(input: MountInput): MountCheck[] {
  const { face, center, luminance, frameWidth } = input;
  const found = face !== null;
  const centered = found && center !== null && within(center.x, CENTER_X_RANGE) && within(center.y, CENTER_Y_RANGE);
  const ratio = found && frameWidth > 0 ? face.interOcularPx / frameWidth : 0;
  const lightingKnown = luminance !== null;
  const lightingOk = lightingKnown && luminance >= LOW_LIGHT_MEAN && luminance <= OVEREXPOSED_MEAN;
  const straight = found && Math.abs(face.yaw) <= MAX_SETUP_YAW_DEG && Math.abs(face.pitch) <= MAX_SETUP_PITCH_DEG;

  let distanceHint = 'Move the camera so your face fills a moderate part of the picture.';
  if (found && ratio < INTER_OCULAR_MIN_RATIO) distanceHint = 'Too far from the camera. Move the camera closer to you.';
  else if (found && ratio > INTER_OCULAR_MAX_RATIO) distanceHint = 'Too close to the camera. Move the camera further away.';

  let lightingHint = 'Waiting for a camera image.';
  if (lightingKnown && luminance < LOW_LIGHT_MEAN) lightingHint = 'Too dark. Face a light source or use an infrared webcam.';
  else if (lightingKnown && luminance > OVEREXPOSED_MEAN) lightingHint = 'Too bright. Avoid direct sunlight on the lens.';

  return [
    {
      id: 'face',
      ok: found,
      label: 'Face detected',
      hint: 'No face found. Point the camera at your face and keep the lens uncovered.',
    },
    {
      id: 'centered',
      ok: centered,
      label: 'Face centered',
      hint: 'Aim the camera so your face is in the middle of the picture.',
    },
    {
      id: 'distance',
      ok: found && ratio >= INTER_OCULAR_MIN_RATIO && ratio <= INTER_OCULAR_MAX_RATIO,
      label: 'Distance',
      hint: distanceHint,
    },
    { id: 'lighting', ok: lightingOk, label: 'Lighting', hint: lightingHint },
    {
      id: 'straight',
      ok: straight,
      label: 'Head straight',
      hint: 'Look at the road and keep the camera in front of you, not far to one side.',
    },
  ];
}

export function allChecksPass(checks: readonly MountCheck[]): boolean {
  return checks.every((check) => check.ok);
}
