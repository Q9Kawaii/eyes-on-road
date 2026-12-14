import { ObjectDetector, type Detection } from '@mediapipe/tasks-vision';
import type { PhoneBox } from '../detection/debug';
import { getVisionFileset, type VisionFileset } from './landmarker';

export const OBJECT_MODEL_PATH = `${import.meta.env.BASE_URL}models/efficientdet_lite0.tflite`;

/** Minimum score for a cell phone detection to count. */
export const PHONE_MIN_SCORE = 0.5;

export async function createPhoneDetector(
  fileset: VisionFileset | Promise<VisionFileset> = getVisionFileset(),
  modelPath: string = OBJECT_MODEL_PATH,
): Promise<ObjectDetector> {
  const resolved = await fileset;
  const create = (delegate: 'GPU' | 'CPU') =>
    ObjectDetector.createFromOptions(resolved, {
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: 'VIDEO',
      categoryAllowlist: ['cell phone'],
      scoreThreshold: PHONE_MIN_SCORE,
      maxResults: 2,
    });
  try {
    return await create('GPU');
  } catch {
    return create('CPU');
  }
}

/** True when any detection is a confident cell phone. */
export function hasPhone(detections: readonly Detection[]): boolean {
  return detections.some((d) => d.categories.some((c) => c.categoryName === 'cell phone' && c.score >= PHONE_MIN_SCORE));
}

/**
 * Collects confident cell phone detections as pixel boxes with their score.
 * Boxes are appended to `into`, which the caller clears first.
 */
export function collectPhoneBoxes(detections: readonly Detection[], into: PhoneBox[]): void {
  for (const detection of detections) {
    const box = detection.boundingBox;
    if (!box) continue;
    let best = 0;
    for (const category of detection.categories) {
      if (category.categoryName === 'cell phone' && category.score >= PHONE_MIN_SCORE) best = Math.max(best, category.score);
    }
    if (best > 0) into.push({ x: box.originX, y: box.originY, width: box.width, height: box.height, score: best });
  }
}
