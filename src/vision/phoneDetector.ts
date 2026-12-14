import { ObjectDetector, type Detection } from '@mediapipe/tasks-vision';
import { getVisionFileset } from './landmarker';

export const OBJECT_MODEL_PATH = `${import.meta.env.BASE_URL}models/efficientdet_lite0.tflite`;

export async function createPhoneDetector(): Promise<ObjectDetector> {
  const fileset = await getVisionFileset();
  const create = (delegate: 'GPU' | 'CPU') =>
    ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: OBJECT_MODEL_PATH, delegate },
      runningMode: 'VIDEO',
      categoryAllowlist: ['cell phone'],
      scoreThreshold: 0.5,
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
  return detections.some((d) => d.categories.some((c) => c.categoryName === 'cell phone' && c.score >= 0.5));
}
