import type { LandmarkPoint, PhoneBox } from '../detection/debug';
import type { FaceMetrics } from '../detection/types';
import { computeFaceMetrics, type BlendshapeScore } from './metrics';
import { BLENDSHAPE_NAMES, PHONE_STRIDE, type VisionFrame } from './protocol';

/**
 * Turns the typed arrays of a VisionFrame back into the objects the metrics and
 * the overlay use. The landmark objects are reused, so a frame costs no
 * allocation after the first.
 */
export class FrameDecoder {
  private readonly points: LandmarkPoint[] = [];
  private readonly shapes: BlendshapeScore[] = BLENDSHAPE_NAMES.map((categoryName) => ({ categoryName, score: 0 }));
  private readonly dims = { width: 0, height: 0 };

  /** The landmarks of the most recent successful `face` call. Reused between calls. */
  get landmarks(): readonly LandmarkPoint[] {
    return this.points;
  }

  /** Face measurements for a frame, or null when there is no face. Throws if a needed landmark is missing. */
  face(frame: VisionFrame, videoWidth: number, videoHeight: number): FaceMetrics | null {
    const { landmarks, matrix, blendshapes } = frame;
    if (!landmarks || !matrix) return null;
    const count = Math.floor(landmarks.length / 3);
    while (this.points.length < count) this.points.push({ x: 0, y: 0, z: 0 });
    this.points.length = count;
    for (let i = 0; i < count; i += 1) {
      const point = this.points[i];
      if (!point) continue;
      point.x = landmarks[i * 3] ?? 0;
      point.y = landmarks[i * 3 + 1] ?? 0;
      point.z = landmarks[i * 3 + 2] ?? 0;
    }
    for (let i = 0; i < this.shapes.length; i += 1) {
      const shape = this.shapes[i];
      if (shape) shape.score = blendshapes?.[i] ?? 0;
    }
    this.dims.width = videoWidth;
    this.dims.height = videoHeight;
    return computeFaceMetrics({ landmarks: this.points, matrix, blendshapes: this.shapes, dims: this.dims });
  }
}

/**
 * Replaces the contents of `into` with the frame's phone boxes in video pixels
 * and returns the best score, or 0 when there is none.
 */
export function decodePhoneBoxes(
  frame: VisionFrame,
  videoWidth: number,
  videoHeight: number,
  into: PhoneBox[],
): number {
  into.length = 0;
  const data = frame.phone;
  if (!data) return 0;
  let best = 0;
  for (let i = 0; i + PHONE_STRIDE <= data.length; i += PHONE_STRIDE) {
    const score = data[i + 4] ?? 0;
    into.push({
      x: (data[i] ?? 0) * videoWidth,
      y: (data[i + 1] ?? 0) * videoHeight,
      width: (data[i + 2] ?? 0) * videoWidth,
      height: (data[i + 3] ?? 0) * videoHeight,
      score,
    });
    best = Math.max(best, score);
  }
  return best;
}
