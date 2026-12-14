import type { LandmarkPoint } from '../../detection/debug';

/** Closed contour of the eye whose corners are landmarks 33 and 133 (the metrics' left eye). */
export const EYE_A_CONTOUR = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7] as const;
/** Closed contour of the eye whose corners are landmarks 362 and 263 (the metrics' right eye). */
export const EYE_B_CONTOUR = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382] as const;
/** Inner lip loop, which opens and closes with the mouth. */
export const MOUTH_CONTOUR = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95] as const;

export const NOSE_TIP = 1;
export const EYE_CORNER_OUTER_A = 33;
export const EYE_CORNER_OUTER_B = 263;

/** Typical distance from the eye line to the nose tip, in inter-ocular distances, when facing forward. */
const NOSE_DROP_FACING_FORWARD = 0.62;

/** Where the video sits inside a canvas that shows it with object-fit: cover. */
export interface Viewport {
  /** Canvas pixels per video pixel. */
  scale: number;
  offsetX: number;
  offsetY: number;
  canvasWidth: number;
  mirrored: boolean;
  videoWidth: number;
  videoHeight: number;
}

export function computeViewport(
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  mirrored: boolean,
): Viewport {
  const scale = videoWidth > 0 && videoHeight > 0 ? Math.max(canvasWidth / videoWidth, canvasHeight / videoHeight) : 1;
  return {
    scale,
    offsetX: (canvasWidth - videoWidth * scale) / 2,
    offsetY: (canvasHeight - videoHeight * scale) / 2,
    canvasWidth,
    mirrored,
    videoWidth,
    videoHeight,
  };
}

/** Canvas x for a position in video pixels, accounting for mirroring. */
export function toCanvasX(vp: Viewport, videoX: number): number {
  const x = videoX * vp.scale + vp.offsetX;
  return vp.mirrored ? vp.canvasWidth - x : x;
}

export function toCanvasY(vp: Viewport, videoY: number): number {
  return videoY * vp.scale + vp.offsetY;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of all landmarks, normalised. Returns false when there are none. */
export function landmarkBounds(landmarks: readonly LandmarkPoint[], into: Bounds): boolean {
  if (landmarks.length === 0) return false;
  into.minX = Infinity;
  into.minY = Infinity;
  into.maxX = -Infinity;
  into.maxY = -Infinity;
  for (let i = 0; i < landmarks.length; i += 1) {
    const p = landmarks[i];
    if (!p) continue;
    if (p.x < into.minX) into.minX = p.x;
    if (p.x > into.maxX) into.maxX = p.x;
    if (p.y < into.minY) into.minY = p.y;
    if (p.y > into.maxY) into.maxY = p.y;
  }
  return Number.isFinite(into.minX);
}

export interface Direction {
  /** Horizontal lean in video space, in inter-ocular distances. Positive is toward larger x. */
  dx: number;
  /** Vertical lean, positive is downward. */
  dy: number;
}

/**
 * Where the face points, from the nose tip relative to the eye line. It comes
 * from landmark geometry, so it is right whatever the sign convention of the
 * pose matrix. Returns false when the landmarks are unusable.
 */
export function headDirection(landmarks: readonly LandmarkPoint[], videoWidth: number, videoHeight: number, into: Direction): boolean {
  const nose = landmarks[NOSE_TIP];
  const a = landmarks[EYE_CORNER_OUTER_A];
  const b = landmarks[EYE_CORNER_OUTER_B];
  if (!nose || !a || !b) return false;
  const iod = Math.hypot((a.x - b.x) * videoWidth, (a.y - b.y) * videoHeight);
  if (iod < 1) return false;
  const midX = ((a.x + b.x) / 2) * videoWidth;
  const midY = ((a.y + b.y) / 2) * videoHeight;
  into.dx = (nose.x * videoWidth - midX) / iod;
  into.dy = (nose.y * videoHeight - midY) / iod - NOSE_DROP_FACING_FORWARD;
  return true;
}
