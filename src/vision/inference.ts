import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import type { PhoneBox } from '../detection/debug';
import { collectPhoneBoxes } from './phoneDetector';
import { BLENDSHAPE_NAMES, PHONE_STRIDE, type VisionFrame } from './protocol';

type Image = Parameters<FaceLandmarker['detectForVideo']>[0];

const SHAPE_INDEX = new Map<string, number>(BLENDSHAPE_NAMES.map((name, index) => [name, index]));

/**
 * Runs the models on one image and packs the result into typed arrays. It is
 * the same code in the worker and in the main-thread fallback.
 */
export class InferenceCore {
  private readonly boxes: PhoneBox[] = [];

  constructor(
    private readonly landmarker: FaceLandmarker,
    private readonly detector: ObjectDetector | null,
  ) {}

  get phoneAvailable(): boolean {
    return this.detector !== null;
  }

  /** `width` and `height` are the image size, used to express phone boxes as fractions of the frame. */
  run(image: Image, t: number, phone: boolean, width: number, height: number): VisionFrame {
    const started = performance.now();
    const result = this.landmarker.detectForVideo(image, t);

    let landmarks: Float32Array | null = null;
    let matrix: Float32Array | null = null;
    let blendshapes: Float32Array | null = null;
    const points = result.faceLandmarks[0];
    const matrixData = result.facialTransformationMatrixes?.[0]?.data;
    if (points && matrixData) {
      landmarks = new Float32Array(points.length * 3);
      for (let i = 0; i < points.length; i += 1) {
        const p = points[i];
        if (!p) continue;
        landmarks[i * 3] = p.x;
        landmarks[i * 3 + 1] = p.y;
        landmarks[i * 3 + 2] = p.z;
      }
      matrix = Float32Array.from(matrixData);
      blendshapes = new Float32Array(BLENDSHAPE_NAMES.length);
      for (const category of result.faceBlendshapes?.[0]?.categories ?? []) {
        const index = SHAPE_INDEX.get(category.categoryName);
        if (index !== undefined) blendshapes[index] = category.score;
      }
    }

    let phoneBoxes: Float32Array | null = null;
    if (phone && this.detector) {
      this.boxes.length = 0;
      collectPhoneBoxes(this.detector.detectForVideo(image, t).detections, this.boxes);
      phoneBoxes = new Float32Array(this.boxes.length * PHONE_STRIDE);
      for (let i = 0; i < this.boxes.length; i += 1) {
        const box = this.boxes[i];
        if (!box) continue;
        phoneBoxes[i * PHONE_STRIDE] = box.x / width;
        phoneBoxes[i * PHONE_STRIDE + 1] = box.y / height;
        phoneBoxes[i * PHONE_STRIDE + 2] = box.width / width;
        phoneBoxes[i * PHONE_STRIDE + 3] = box.height / height;
        phoneBoxes[i * PHONE_STRIDE + 4] = box.score;
      }
    }

    return { landmarks, matrix, blendshapes, phone: phoneBoxes, inferenceMs: performance.now() - started };
  }

  close(): void {
    this.landmarker.close();
    this.detector?.close();
  }
}
