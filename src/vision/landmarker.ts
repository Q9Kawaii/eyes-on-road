import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { setFaceDelegate, type VisionDelegate } from './delegate';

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

/**
 * Creates the face landmarker, on the GPU when possible. The fileset and model
 * path default to the self-hosted files; the worker passes absolute URLs.
 */
export async function createFaceLandmarker(
  fileset: VisionFileset | Promise<VisionFileset> = getVisionFileset(),
  modelPath: string = FACE_MODEL_PATH,
): Promise<FaceLandmarker> {
  const resolved = await fileset;
  const create = async (delegate: VisionDelegate) => {
    const landmarker = await FaceLandmarker.createFromOptions(resolved, {
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    setFaceDelegate(delegate);
    return landmarker;
  };
  try {
    return await create('GPU');
  } catch {
    return create('CPU');
  }
}
