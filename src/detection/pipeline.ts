import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import { FrameQualitySampler } from '../vision/frameQuality';
import { computeFaceMetrics } from '../vision/metrics';
import { collectPhoneBoxes } from '../vision/phoneDetector';
import { createDebugFrame, type DebugFrame, type PhoneBox } from './debug';
import type { DetectionEngine, EngineUpdate } from './engine';
import type { FaceMetrics, FrameLight, FrameSample } from './types';

export const PHONE_DETECT_EVERY = 5;
export const QUALITY_SAMPLE_EVERY = 10;
const FPS_SMOOTHING = 0.1;
const TIME_SMOOTHING = 0.1;

export interface PipelineOptions {
  video: HTMLVideoElement;
  landmarker: FaceLandmarker;
  /** Optional: the pipeline works without phone detection. */
  phoneDetector: ObjectDetector | null;
  engine: DetectionEngine;
  sampler?: FrameQualitySampler;
  /** Called only for frames where the engine started or ended an event. */
  onUpdate: (update: EngineUpdate) => void;
  /** Called for every processed frame with its processing time. */
  onFrame?: (processingMs: number, now: number) => void;
  /**
   * Called after every processed frame with the landmarks, metrics and phone
   * boxes. The frame object is reused, so copy anything that must be kept.
   */
  onDebug?: (frame: DebugFrame) => void;
  onError?: (error: unknown) => void;
  targetFps?: number;
}

export interface PipelineStats {
  fps: number;
  avgProcessingMs: number;
  frames: number;
}

/** Drives landmarker, phone detector and frame quality sampling into the engine. */
export class DetectionPipeline {
  private readonly video: HTMLVideoElement;
  private readonly landmarker: FaceLandmarker;
  private readonly phoneDetector: ObjectDetector | null;
  private readonly engine: DetectionEngine;
  private readonly sampler: FrameQualitySampler;
  private readonly options: PipelineOptions;

  /** Reused for every frame so the loop does not allocate a sample each time. */
  private readonly sample: FrameSample = { t: 0, face: null, phoneDetected: null, light: null };
  private readonly light: FrameLight = { mean: 0, stdDev: 0 };
  private readonly debug: DebugFrame = createDebugFrame();
  private readonly phoneBoxes: PhoneBox[] = [];

  private running = false;
  private handle = 0;
  private useVideoCallback: boolean;
  private minIntervalMs: number;
  private lastProcessedAt = Number.NEGATIVE_INFINITY;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private frameCount = 0;
  private fps = 0;
  private avgMs = 0;

  constructor(options: PipelineOptions) {
    this.options = options;
    this.video = options.video;
    this.landmarker = options.landmarker;
    this.phoneDetector = options.phoneDetector;
    this.engine = options.engine;
    this.sampler = options.sampler ?? new FrameQualitySampler();
    this.useVideoCallback = typeof this.video.requestVideoFrameCallback === 'function';
    this.minIntervalMs = 1000 / (options.targetFps ?? 30);
    this.debug.phoneAvailable = options.phoneDetector !== null;
    this.debug.phoneBoxes = this.phoneBoxes;
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastProcessedAt = Number.NEGATIVE_INFINITY;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.useVideoCallback) this.video.cancelVideoFrameCallback(this.handle);
    else cancelAnimationFrame(this.handle);
  }

  /** Caps the processing rate. Frames arriving faster than this are skipped. */
  setTargetFps(fps: number): void {
    this.minIntervalMs = 1000 / Math.max(1, fps);
  }

  stats(): PipelineStats {
    return { fps: this.fps, avgProcessingMs: this.avgMs, frames: this.frameCount };
  }

  private schedule(): void {
    if (!this.running) return;
    if (this.useVideoCallback) this.handle = this.video.requestVideoFrameCallback(this.onFrame);
    else this.handle = requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (): void => {
    if (!this.running) return;
    const started = performance.now();
    if (started - this.lastProcessedAt >= this.minIntervalMs - 2 && this.hasNewFrame()) {
      this.process(started);
    }
    this.schedule();
  };

  private hasNewFrame(): boolean {
    if (this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false;
    if (this.video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = this.video.currentTime;
    return true;
  }

  private process(started: number): void {
    // MediaPipe requires strictly increasing timestamps in video mode.
    const t = Math.max(started, this.lastTimestamp + 1);
    this.lastTimestamp = t;
    this.frameCount += 1;
    const sample = this.sample;
    sample.t = t;
    this.debug.landmarks = null;
    sample.face = this.detectFace(t);
    sample.phoneDetected = null;
    if (this.phoneDetector && this.frameCount % PHONE_DETECT_EVERY === 0) {
      sample.phoneDetected = this.detectPhone(t);
    }
    sample.light = null;
    if (this.frameCount % QUALITY_SAMPLE_EVERY === 0) {
      const stats = this.sampler.sample(this.video);
      if (stats) {
        this.light.mean = stats.mean;
        this.light.stdDev = stats.stdDev;
        sample.light = this.light;
      }
    }

    const update = this.engine.update(sample);
    if (update.started.length > 0 || update.ended.length > 0) this.options.onUpdate(update);

    const done = performance.now();
    const elapsed = done - started;
    this.avgMs = this.avgMs === 0 ? elapsed : this.avgMs + (elapsed - this.avgMs) * TIME_SMOOTHING;
    if (Number.isFinite(this.lastProcessedAt)) {
      const instant = 1000 / Math.max(1, started - this.lastProcessedAt);
      this.fps = this.fps === 0 ? instant : this.fps + (instant - this.fps) * FPS_SMOOTHING;
    }
    this.lastProcessedAt = started;
    this.options.onFrame?.(elapsed, done);

    const onDebug = this.options.onDebug;
    if (onDebug) {
      const debug = this.debug;
      debug.t = t;
      debug.face = sample.face;
      debug.videoWidth = this.video.videoWidth;
      debug.videoHeight = this.video.videoHeight;
      debug.processingMs = this.avgMs;
      debug.fps = this.fps;
      onDebug(debug);
    }
  }

  private detectFace(t: number): FaceMetrics | null {
    try {
      const result = this.landmarker.detectForVideo(this.video, t);
      const landmarks = result.faceLandmarks[0];
      const matrix = result.facialTransformationMatrixes?.[0]?.data;
      if (!landmarks || !matrix) return null;
      this.debug.landmarks = landmarks;
      return computeFaceMetrics({
        landmarks,
        matrix,
        blendshapes: result.faceBlendshapes?.[0]?.categories ?? [],
        dims: { width: this.video.videoWidth, height: this.video.videoHeight },
      });
    } catch (error) {
      this.options.onError?.(error);
      return null;
    }
  }

  private detectPhone(t: number): boolean | null {
    try {
      const detections = this.phoneDetector?.detectForVideo(this.video, t).detections ?? [];
      this.phoneBoxes.length = 0;
      collectPhoneBoxes(detections, this.phoneBoxes);
      let best = 0;
      for (const box of this.phoneBoxes) best = Math.max(best, box.score);
      this.debug.phoneScore = best;
      return best > 0;
    } catch (error) {
      this.options.onError?.(error);
      return null;
    }
  }
}
