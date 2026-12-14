/** Width of the frames sent to the vision models. The height keeps the camera's aspect ratio. */
export const DETECT_WIDTH = 320;

/**
 * Blendshape scores the detection needs, in the order they are sent. The
 * landmarker returns 52 scores; only these are copied across threads.
 */
export const BLENDSHAPE_NAMES = [
  'jawOpen',
  'eyeLookOutLeft',
  'eyeLookInRight',
  'eyeLookInLeft',
  'eyeLookOutRight',
  'eyeLookUpLeft',
  'eyeLookUpRight',
  'eyeLookDownLeft',
  'eyeLookDownRight',
] as const;

/** Floats per phone box: x, y, width, height and score. Coordinates are fractions of the frame. */
export const PHONE_STRIDE = 5;

/**
 * What one analysed frame produced. Arrays are typed so they can be moved
 * between threads without copying.
 */
export interface VisionFrame {
  /** Normalised x, y and z of each face landmark, interleaved. Null when no face was found. */
  landmarks: Float32Array | null;
  /** Column-major 4x4 facial transformation matrix. Null when no face was found. */
  matrix: Float32Array | null;
  /** Scores in BLENDSHAPE_NAMES order. */
  blendshapes: Float32Array | null;
  /** Phone boxes of the check, PHONE_STRIDE floats each. Null when the phone check did not run. */
  phone: Float32Array | null;
  /** Time spent in the models for this frame. */
  inferenceMs: number;
}

export interface VisionPaths {
  wasm: string;
  faceModel: string;
  objectModel: string;
}

export type ToWorker =
  | { type: 'init'; paths: VisionPaths; phone: boolean }
  | { type: 'frame'; id: number; t: number; bitmap: ImageBitmap; phone: boolean }
  | { type: 'close' };

export type FromWorker =
  | { type: 'ready'; delegate: 'GPU' | 'CPU'; phoneAvailable: boolean }
  | { type: 'initError'; message: string }
  | { type: 'result'; id: number; frame: VisionFrame }
  | { type: 'frameError'; id: number; message: string };

/** Where the models run. */
export type BackendKind = 'worker' | 'main';

/** Runs the face landmarker and the phone detector, in a worker when the browser can. */
export interface VisionBackend {
  readonly kind: BackendKind;
  /** True when the phone model loaded. */
  readonly phoneAvailable: boolean;
  /**
   * Analyses the current video frame. `t` must increase with every call.
   * Resolves with null when the video has no frame yet. Only one call may be
   * in flight at a time; the pipeline's scheduler makes sure of that.
   */
  analyze(video: HTMLVideoElement, t: number, phone: boolean): Promise<VisionFrame | null>;
  dispose(): void;
}
