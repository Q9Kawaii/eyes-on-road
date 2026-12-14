import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const BASE = import.meta.env.BASE_URL;
export const WASM_PATH = `${BASE}mediapipe-wasm`;
export const FACE_MODEL_PATH = `${BASE}models/face_landmarker.task`;

export type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

let filesetPromise: Promise<VisionFileset> | null = null;

/** Shared, lazily resolved WASM fileset (used by the face landmarker and object detector). */
export function getVisionFileset(): Promise<VisionFileset> {
  filesetPromise ??= FilesetResolver.forVisionTasks(WASM_PATH);
  return filesetPromise;
}

export async function createFaceLandmarker(): Promise<FaceLandmarker> {
  const fileset = await getVisionFileset();
  const create = (delegate: 'GPU' | 'CPU') =>
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL_PATH, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  try {
    return await create('GPU');
  } catch {
    return create('CPU');
  }
}
