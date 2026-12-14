import type { FaceMetrics } from '../detection/types';

export interface Point {
  x: number;
  y: number;
  z?: number;
}

export interface Dimensions {
  width: number;
  height: number;
}

export interface BlendshapeScore {
  categoryName: string;
  score: number;
}

/** Eye landmark order: outer corner, upper x2, inner corner, lower x2. */
export const LEFT_EYE = [33, 160, 158, 133, 153, 144] as const;
export const RIGHT_EYE = [362, 385, 387, 263, 373, 380] as const;

export const MOUTH = { upperInner: 13, lowerInner: 14, leftCorner: 78, rightCorner: 308 } as const;
export const OUTER_EYE_CORNERS = [33, 263] as const;

/** Gaze score above which the eyes are considered off the road. */
export const GAZE_OFF_THRESHOLD = 0.5;

const RAD_TO_DEG = 180 / Math.PI;

function at(landmarks: readonly Point[], index: number): Point {
  const point = landmarks[index];
  if (!point) throw new RangeError(`Missing landmark ${index}`);
  return point;
}

/** Euclidean distance in pixel space, so the image aspect ratio does not skew ratios. */
function distance(a: Point, b: Point, dims: Dimensions): number {
  return Math.hypot((a.x - b.x) * dims.width, (a.y - b.y) * dims.height);
}

/** Eye aspect ratio for one eye. */
export function eyeAspectRatio(
  landmarks: readonly Point[],
  indices: readonly [number, number, number, number, number, number],
  dims: Dimensions,
): number {
  const [p1, p2, p3, p4, p5, p6] = indices.map((i) => at(landmarks, i)) as [Point, Point, Point, Point, Point, Point];
  const horizontal = distance(p1, p4, dims);
  if (horizontal === 0) return 0;
  return (distance(p2, p6, dims) + distance(p3, p5, dims)) / (2 * horizontal);
}

/** Mouth aspect ratio from the inner lip landmarks. */
export function mouthAspectRatio(landmarks: readonly Point[], dims: Dimensions): number {
  const horizontal = distance(at(landmarks, MOUTH.leftCorner), at(landmarks, MOUTH.rightCorner), dims);
  if (horizontal === 0) return 0;
  return distance(at(landmarks, MOUTH.upperInner), at(landmarks, MOUTH.lowerInner), dims) / horizontal;
}

/** Distance between the outer eye corners in pixels. */
export function interOcularDistance(landmarks: readonly Point[], dims: Dimensions): number {
  return distance(at(landmarks, OUTER_EYE_CORNERS[0]), at(landmarks, OUTER_EYE_CORNERS[1]), dims);
}

export interface HeadPose {
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * Head pose in degrees from a column-major 4x4 transformation matrix.
 * Pitch convention, fixed by the rotation fixtures in metrics.test.ts and by field data: the head tipping
 * DOWN (nose toward the chest) gives a NEGATIVE pitch, and tilting back gives a positive one. Consumers use
 * the signed baseline-relative value (pitch minus baseline pitch; negative means head down). Yaw and roll
 * signs depend on the camera mirroring, so consumers use yaw magnitude.
 */
export function headPoseFromMatrix(matrix: ArrayLike<number>): HeadPose {
  if (matrix.length < 16) throw new RangeError('Expected a 4x4 matrix');
  const m = (i: number): number => matrix[i] ?? 0;
  const pitch = Math.asin(Math.max(-1, Math.min(1, m(9))));
  const yaw = Math.atan2(m(8), m(10));
  const roll = Math.atan2(m(1), m(5));
  return { yaw: yaw * RAD_TO_DEG, pitch: pitch * RAD_TO_DEG, roll: roll * RAD_TO_DEG };
}

export function blendshapeScore(shapes: readonly BlendshapeScore[], name: string): number {
  return shapes.find((s) => s.categoryName === name)?.score ?? 0;
}

/**
 * Gaze deviation from straight ahead, 0 to 1, from the eye-look blendshapes.
 * Takes the larger of the horizontal and vertical components.
 */
export function gazeOffScore(shapes: readonly BlendshapeScore[]): number {
  const { h, v } = gazeDirection(shapes);
  return Math.min(1, Math.max(Math.abs(h), Math.abs(v)));
}

/**
 * Signed eye direction from the blendshapes. h is positive to one side. v is positive upwards, so a high
 * eyeLookDown score gives a NEGATIVE v: looking down is negative gazeV, and "gaze below the baseline" is a
 * negative gazeV minus the baseline gazeV.
 */
export function gazeDirection(shapes: readonly BlendshapeScore[]): { h: number; v: number } {
  const s = (name: string): number => blendshapeScore(shapes, name);
  const h = (s('eyeLookOutLeft') + s('eyeLookInRight') - s('eyeLookInLeft') - s('eyeLookOutRight')) / 2;
  const v = (s('eyeLookUpLeft') + s('eyeLookUpRight') - s('eyeLookDownLeft') - s('eyeLookDownRight')) / 2;
  return { h, v };
}

export interface FaceInput {
  landmarks: readonly Point[];
  matrix: ArrayLike<number>;
  blendshapes: readonly BlendshapeScore[];
  dims: Dimensions;
}

/** Combines every per-face measurement for one frame. */
export function computeFaceMetrics({ landmarks, matrix, blendshapes, dims }: FaceInput): FaceMetrics {
  const earLeft = eyeAspectRatio(landmarks, LEFT_EYE, dims);
  const earRight = eyeAspectRatio(landmarks, RIGHT_EYE, dims);
  const pose = headPoseFromMatrix(matrix);
  const gaze = gazeDirection(blendshapes);
  const blinkLeft = blendshapeScore(blendshapes, 'eyeBlinkLeft');
  const blinkRight = blendshapeScore(blendshapes, 'eyeBlinkRight');
  return {
    ear: (earLeft + earRight) / 2,
    earLeft,
    earRight,
    mar: mouthAspectRatio(landmarks, dims),
    jawOpen: blendshapeScore(blendshapes, 'jawOpen'),
    yaw: pose.yaw,
    pitch: pose.pitch,
    roll: pose.roll,
    gazeOff: gazeOffScore(blendshapes),
    gazeH: gaze.h,
    gazeV: gaze.v,
    interOcularPx: interOcularDistance(landmarks, dims),
    blinkLeft,
    blinkRight,
    blink: (blinkLeft + blinkRight) / 2,
  };
}
