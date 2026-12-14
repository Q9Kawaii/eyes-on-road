export type VisionDelegate = 'GPU' | 'CPU';

let faceDelegate: VisionDelegate | null = null;

/** The delegate the face landmarker is running on, or null before it was created. */
export function getFaceDelegate(): VisionDelegate | null {
  return faceDelegate;
}

export function setFaceDelegate(delegate: VisionDelegate | null): void {
  faceDelegate = delegate;
}
