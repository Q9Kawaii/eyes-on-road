import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const BASE = import.meta.env.BASE_URL;
export const WASM_PATH = `${BASE}mediapipe-wasm`;
export const FACE_MODEL_PATH = `${BASE}models/face_landmarker.task`;

export type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

export type VisionDelegate = 'GPU' | 'CPU';

let faceDelegate: VisionDelegate | null = null;

/** The delegate the face landmarker is running on, or null before it was created. */
export function getFaceDelegate(): VisionDelegate | null {
  return faceDelegate;
}

let filesetPromise: Promise<VisionFileset> | null = null;

/** Shared, lazily resolved WASM fileset (used by the face landmarker and object detector). */
export function getVisionFileset(): Promise<VisionFileset> {
  filesetPromise ??= FilesetResolver.forVisionTasks(WASM_PATH);
  return filesetPromise;
}

export async function createFaceLandmarker(): Promise<FaceLandmarker> {
  const fileset = await getVisionFileset();
  const create = async (delegate: VisionDelegate) => {
    const landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL_PATH, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    faceDelegate = delegate;
    return landmarker;
  };
  try {
    return await create('GPU');
  } catch {
    return create('CPU');
  }
}
