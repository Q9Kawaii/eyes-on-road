import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { FaceMetrics } from '../detection/types';
import { FrameQualitySampler } from './frameQuality';
import { computeFaceMetrics, OUTER_EYE_CORNERS } from './metrics';

export interface PreviewFrame {
  /** performance.now() time of the frame. */
  t: number;
  face: FaceMetrics | null;
  center: { x: number; y: number } | null;
  luminance: number | null;
  frameWidth: number;
}

const DEFAULT_INTERVAL_MS = 80;
const LIGHT_EVERY = 4;

/**
 * Lightweight face analysis loop used while positioning the camera and during
 * calibration, before a trip engine exists. Frames are analysed and discarded.
 */
export class PreviewAnalyzer {
  private readonly sampler = new FrameQualitySampler();
  private running = false;
  private handle = 0;
  private lastAt = Number.NEGATIVE_INFINITY;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private count = 0;
  private luminance: number | null = null;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly landmarker: FaceLandmarker,
    private readonly onFrame: (frame: PreviewFrame) => void,
    private readonly intervalMs: number = DEFAULT_INTERVAL_MS,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (typeof this.video.cancelVideoFrameCallback === 'function') this.video.cancelVideoFrameCallback(this.handle);
    cancelAnimationFrame(this.handle);
  }

  private schedule(): void {
    if (!this.running) return;
    this.handle =
      typeof this.video.requestVideoFrameCallback === 'function'
        ? this.video.requestVideoFrameCallback(this.tick)
        : requestAnimationFrame(this.tick);
  }

  private readonly tick = (): void => {
    if (!this.running) return;
    const now = performance.now();
    const ready = this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    if (ready && now - this.lastAt >= this.intervalMs && this.video.currentTime !== this.lastVideoTime) {
      this.lastAt = now;
      this.lastVideoTime = this.video.currentTime;
      this.analyze(now);
    }
    this.schedule();
  };

  private analyze(now: number): void {
    const t = Math.max(now, this.lastTimestamp + 1);
    this.lastTimestamp = t;
    this.count += 1;
    if (this.count % LIGHT_EVERY === 1) this.luminance = this.sampler.sample(this.video)?.mean ?? this.luminance;

    let face: FaceMetrics | null = null;
    let center: PreviewFrame['center'] = null;
    try {
      const result = this.landmarker.detectForVideo(this.video, t);
      const landmarks = result.faceLandmarks[0];
      const matrix = result.facialTransformationMatrixes?.[0]?.data;
      if (landmarks && matrix) {
        face = computeFaceMetrics({
          landmarks,
          matrix,
          blendshapes: result.faceBlendshapes?.[0]?.categories ?? [],
          dims: { width: this.video.videoWidth, height: this.video.videoHeight },
        });
        const [a, b] = OUTER_EYE_CORNERS.map((i) => landmarks[i]);
        if (a && b) center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    } catch {
      face = null;
    }
    this.onFrame({ t, face, center, luminance: this.luminance, frameWidth: this.video.videoWidth });
  }
}
