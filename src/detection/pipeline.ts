import { FrameQualitySampler } from '../vision/frameQuality';
import { FrameScheduler, IntervalGate } from '../vision/frameScheduler';
import { FrameDecoder, decodePhoneBoxes } from '../vision/decode';
import type { VisionBackend, VisionFrame } from '../vision/protocol';
import { CADENCE } from './config';
import { createDebugFrame, type DebugFrame, type PhoneBox } from './debug';
import type { DetectionEngine, EngineUpdate } from './engine';
import type { FaceMetrics, FrameLight, FrameSample } from './types';

const FPS_SMOOTHING = 0.1;
const TIME_SMOOTHING = 0.1;
/** Frames that fail this many times in a row stop being retried for a moment, so a broken backend cannot spin. */
const ERROR_BACKOFF_MS = 500;

export interface PipelineOptions {
  video: HTMLVideoElement;
  /** Runs the landmarker and, when available, the phone detector. */
  vision: VisionBackend;
  engine: DetectionEngine;
  sampler?: FrameQualitySampler;
  /** Called only for frames where the engine started or ended an event. */
  onUpdate: (update: EngineUpdate) => void;
  /** Called for every processed frame with its total cost (inference plus main thread) and the time. */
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
  /** Total cost of a frame: worker inference plus main thread work. */
  avgProcessingMs: number;
  workerMs: number;
  mainMs: number;
  dropped: number;
  frames: number;
}

/**
 * Drives the vision backend, phone detection and frame quality sampling into
 * the engine. At most one frame is analysed at a time: frames that arrive while
 * the backend is busy are dropped, so a slow device lags in frame rate, not in
 * latency. The phone check and the brightness sample run on their own,
 * slower clocks.
 */
export class DetectionPipeline {
  private readonly video: HTMLVideoElement;
  private vision: VisionBackend;
  private readonly engine: DetectionEngine;
  private readonly sampler: FrameQualitySampler;
  private readonly options: PipelineOptions;
  private readonly decoder = new FrameDecoder();
  private readonly scheduler: FrameScheduler;
  private readonly phoneGate = new IntervalGate(CADENCE.phoneEveryMs);
  private readonly qualityGate = new IntervalGate(CADENCE.qualityEveryMs);

  /** Reused for every frame so the loop does not allocate a sample each time. */
  private readonly sample: FrameSample = { t: 0, face: null, phoneDetected: null, light: null };
  private readonly light: FrameLight = { mean: 0, stdDev: 0 };
  private readonly debug: DebugFrame = createDebugFrame();
  private readonly phoneBoxes: PhoneBox[] = [];

  private running = false;
  private handle = 0;
  private useVideoCallback: boolean;
  private lastProcessedAt = Number.NEGATIVE_INFINITY;
  /** Previous frame for the frame rate; cleared on start so a pause does not count as one long frame. */
  private fpsPreviousAt = Number.NEGATIVE_INFINITY;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private errorUntil = Number.NEGATIVE_INFINITY;
  private frameCount = 0;
  private fps = 0;
  private avgWorkerMs = 0;
  private avgMainMs = 0;
  private generation = 0;

  constructor(options: PipelineOptions) {
    this.options = options;
    this.video = options.video;
    this.vision = options.vision;
    this.engine = options.engine;
    this.sampler = options.sampler ?? new FrameQualitySampler();
    this.useVideoCallback = typeof this.video.requestVideoFrameCallback === 'function';
    this.scheduler = new FrameScheduler(1000 / (options.targetFps ?? CADENCE.targetFps));
    this.debug.phoneAvailable = options.vision.phoneAvailable;
    this.debug.phoneBoxes = this.phoneBoxes;
    this.debug.backend = options.vision.kind;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Time of the last frame the backend analysed, or null before the first one. */
  get lastFrameAt(): number | null {
    return Number.isFinite(this.lastProcessedAt) ? this.lastProcessedAt : null;
  }

  /**
   * Stops and starts again: re-arms the frame callback, which some browsers drop for good while the page is hidden
   * or the video is paused, and gives up on any frame still in flight.
   */
  restart(): void {
    const wasRunning = this.running;
    this.stop();
    this.lastVideoTime = -1;
    this.errorUntil = Number.NEGATIVE_INFINITY;
    if (wasRunning) this.start();
  }

  /** Swaps in a new vision backend, for example after the old worker stopped answering. */
  setVision(vision: VisionBackend): void {
    this.vision = vision;
    this.debug.phoneAvailable = vision.phoneAvailable;
    this.debug.backend = vision.kind;
    this.restart();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.generation += 1;
    this.fpsPreviousAt = Number.NEGATIVE_INFINITY;
    this.scheduler.reset();
    this.phoneGate.reset();
    this.qualityGate.reset();
    this.schedule();
  }

  stop(): void {
    this.running = false;
    // A result that arrives after stopping belongs to a finished run and is ignored.
    this.generation += 1;
    if (this.useVideoCallback) this.video.cancelVideoFrameCallback(this.handle);
    else cancelAnimationFrame(this.handle);
  }

  /** Caps the processing rate. Frames arriving faster than this are skipped. */
  setTargetFps(fps: number): void {
    this.scheduler.setMinInterval(1000 / Math.max(1, fps));
  }

  stats(): PipelineStats {
    return {
      fps: this.fps,
      avgProcessingMs: this.avgWorkerMs + this.avgMainMs,
      workerMs: this.avgWorkerMs,
      mainMs: this.avgMainMs,
      dropped: this.scheduler.dropped,
      frames: this.frameCount,
    };
  }

  private schedule(): void {
    if (!this.running) return;
    if (this.useVideoCallback) this.handle = this.video.requestVideoFrameCallback(this.onFrame);
    else this.handle = requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (): void => {
    if (!this.running) return;
    const now = performance.now();
    if (now >= this.errorUntil && this.hasNewFrame() && this.scheduler.tryStart(now)) this.begin(now);
    this.schedule();
  };

  private hasNewFrame(): boolean {
    if (this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false;
    if (this.video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = this.video.currentTime;
    return true;
  }

  /** Starts the analysis of the current frame. The result is handled in `complete`. */
  private begin(started: number): void {
    const generation = this.generation;
    // MediaPipe requires strictly increasing timestamps in video mode.
    const t = Math.max(started, this.lastTimestamp + 1);
    this.lastTimestamp = t;
    const phone = this.vision.phoneAvailable && this.phoneGate.due(started);

    const sample = this.sample;
    sample.light = null;
    if (this.qualityGate.due(started)) {
      const stats = this.sampler.sample(this.video);
      if (stats) {
        this.light.mean = stats.mean;
        this.light.stdDev = stats.stdDev;
        sample.light = this.light;
      }
    }
    const light = sample.light;

    let request: Promise<VisionFrame | null>;
    try {
      request = this.vision.analyze(this.video, t, phone);
    } catch (error) {
      request = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const submitMs = performance.now() - started;
    request.then(
      (frame) => {
        if (generation === this.generation) this.complete(frame, t, started, phone, light, submitMs);
      },
      (error: unknown) => {
        if (generation !== this.generation) return;
        this.scheduler.finish();
        this.errorUntil = performance.now() + ERROR_BACKOFF_MS;
        this.options.onError?.(error);
      },
    );
  }

  private complete(
    frame: VisionFrame | null,
    t: number,
    started: number,
    phone: boolean,
    light: FrameLight | null,
    submitMs: number,
  ): void {
    this.scheduler.finish();
    if (!frame) return;
    const resultStarted = performance.now();
    this.frameCount += 1;
    const video = this.video;

    const sample = this.sample;
    sample.t = t;
    sample.light = light;
    this.debug.landmarks = null;
    sample.face = this.decodeFace(frame, video.videoWidth, video.videoHeight);

    sample.phoneDetected = null;
    if (phone) {
      const best = decodePhoneBoxes(frame, video.videoWidth, video.videoHeight, this.phoneBoxes);
      this.debug.phoneScore = best;
      sample.phoneDetected = frame.phone ? best > 0 : null;
    }

    const update = this.engine.update(sample);
    if (update.started.length > 0 || update.ended.length > 0) this.options.onUpdate(update);

    if (Number.isFinite(this.fpsPreviousAt)) {
      const instant = 1000 / Math.max(1, started - this.fpsPreviousAt);
      this.fps = this.fps === 0 ? instant : this.fps + (instant - this.fps) * FPS_SMOOTHING;
    }
    this.fpsPreviousAt = started;
    this.lastProcessedAt = started;

    const onDebug = this.options.onDebug;
    if (onDebug) {
      const debug = this.debug;
      debug.t = t;
      debug.face = sample.face;
      debug.videoWidth = video.videoWidth;
      debug.videoHeight = video.videoHeight;
      debug.fps = this.fps;
      debug.droppedFrames = this.scheduler.dropped;
      onDebug(debug);
    }

    const done = performance.now();
    const mainMs = submitMs + (done - resultStarted);
    // With the models on the main thread, the inference is already part of `submitMs`.
    const workerMs = this.vision.kind === 'worker' ? frame.inferenceMs : 0;
    this.avgWorkerMs = this.avgWorkerMs === 0 ? workerMs : this.avgWorkerMs + (workerMs - this.avgWorkerMs) * TIME_SMOOTHING;
    this.avgMainMs = this.avgMainMs === 0 ? mainMs : this.avgMainMs + (mainMs - this.avgMainMs) * TIME_SMOOTHING;
    this.debug.workerMs = this.avgWorkerMs;
    this.debug.mainMs = this.avgMainMs;
    this.debug.processingMs = this.avgWorkerMs + this.avgMainMs;
    this.options.onFrame?.(workerMs + mainMs, done);
  }

  private decodeFace(frame: VisionFrame, width: number, height: number): FaceMetrics | null {
    try {
      const face = this.decoder.face(frame, width, height);
      if (face) this.debug.landmarks = this.decoder.landmarks;
      return face;
    } catch (error) {
      this.options.onError?.(error);
      return null;
    }
  }
}
