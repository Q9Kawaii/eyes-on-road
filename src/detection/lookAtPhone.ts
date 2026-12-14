import { LOOK_PHONE } from './config';
import type { Baseline, FaceMetrics } from './types';

/** Where the driver is looking when the eyes are on the phone: its screen on the windscreen, or a phone below the dashboard. */
export type LookAtPhoneState = 'no' | 'screen' | 'lap';

export interface LookAtPhoneInput {
  face: FaceMetrics | null;
  baseline: Baseline;
  /** Eyes are closed in this frame: closed eyes stay with the drowsiness events. */
  eyesClosed: boolean;
  /** The phone object detector has the phone in view. */
  phoneActive: boolean;
}

export interface LookAtPhoneReading {
  state: LookAtPhoneState;
  /**
   * False when the road view is almost on the camera axis. The phone screen then lies in the line of sight
   * and looking at it cannot be told apart from looking at the road.
   */
  screenAvailable: boolean;
  /** Vertical eye direction relative to the road baseline. Negative is down. Zero without a face. */
  gazeDownDelta: number;
  /** The phone is detected and the eyes point down: the driver is probably looking at it. */
  phoneGazeDown: boolean;
}

/** True when the calibrated road view is far enough off the camera axis to separate it from the screen. */
export function screenCaseAvailable(baseline: Baseline): boolean {
  const gazeOffset = Math.max(Math.abs(baseline.gazeH), Math.abs(baseline.gazeV));
  return Math.abs(baseline.yaw) >= LOOK_PHONE.baselineYawDeg || gazeOffset >= LOOK_PHONE.baselineGaze;
}

/**
 * Classifies one frame. "Down" comes from the eyeLookDown blendshapes (gazeV is positive upwards, so looking
 * down is negative), and the head pitch only supports it: a head tipped down has a negative pitch from the
 * baseline. Staring at a phone with lowered lids is "eyes open" here; the caller passes the shared
 * eyes-closed decision, which does not fire on lowered lids alone.
 */
export function readLookAtPhone({ face, baseline, eyesClosed, phoneActive }: LookAtPhoneInput): LookAtPhoneReading {
  const screenAvailable = screenCaseAvailable(baseline);
  if (!face) return { state: 'no', screenAvailable, gazeDownDelta: 0, phoneGazeDown: false };

  const gazeDownDelta = face.gazeV - baseline.gazeV;
  const phoneGazeDown = phoneActive && gazeDownDelta <= -LOOK_PHONE.supportGazeDown;
  if (eyesClosed) return { state: 'no', screenAvailable, gazeDownDelta, phoneGazeDown };

  const headDown = face.pitch - baseline.pitch < -LOOK_PHONE.pitchDeg;
  const lap =
    gazeDownDelta <= -LOOK_PHONE.gazeDown ||
    (headDown && gazeDownDelta <= -LOOK_PHONE.supportGazeDown) ||
    phoneGazeDown;
  if (lap) return { state: 'lap', screenAvailable, gazeDownDelta, phoneGazeDown };

  const frontal = Math.abs(face.yaw) < LOOK_PHONE.frontalYawDeg && Math.abs(face.pitch) < LOOK_PHONE.frontalPitchDeg;
  const centred = Math.abs(face.gazeH) < LOOK_PHONE.centredGaze && Math.abs(face.gazeV) < LOOK_PHONE.centredGaze;
  if (screenAvailable && frontal && centred) return { state: 'screen', screenAvailable, gazeDownDelta, phoneGazeDown };

  return { state: 'no', screenAvailable, gazeDownDelta, phoneGazeDown };
}
