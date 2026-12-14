import type { FaceMetrics } from '../detection/types';
import { FrameDecoder } from './decode';
import { FrameQualitySampler } from './frameQuality';
import { FrameScheduler, IntervalGate } from './frameScheduler';
import { OUTER_EYE_CORNERS } from './metrics';
import type { VisionBackend } from './protocol';

export interface PreviewFrame {
  /** performance.now() time of the frame. */
  t: number;
  face: FaceMetrics | null;
  center: { x: number; y: number } | null;
  luminance: number | null;
  frameWidth: number;
}

const DEFAULT_INTERVAL_MS = 80;
const LIGHT_EVERY_MS = 400;

/**
 * Lightweight face analysis loop used while positioning the camera and during
 * calibration, before a trip engine exists. It uses the same vision backend and
 * frame size as a trip, so the calibration matches what detection later sees.
 * Frames are analysed and discarded.
 */
export class PreviewAnalyzer {
  private readonly sampler = new FrameQualitySampler();
  private readonly decoder = new FrameDecoder();
  private readonly scheduler: FrameScheduler;
  private readonly lightGate = new IntervalGate(LIGHT_EVERY_MS);
  private running = false;
  private handle = 0;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private luminance: number | null = null;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly vision: VisionBackend,
    private readonly onFrame: (frame: PreviewFrame) => void,
    intervalMs: number = DEFAULT_INTERVAL_MS,
  ) {
    this.scheduler = new FrameScheduler(intervalMs);
  }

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
    if (ready && this.video.currentTime !== this.lastVideoTime && this.scheduler.tryStart(now)) {
      this.lastVideoTime = this.video.currentTime;
      void this.analyze(now);
    }
    this.schedule();
  };

  private async analyze(now: number): Promise<void> {
    const t = Math.max(now, this.lastTimestamp + 1);
    this.lastTimestamp = t;
    if (this.lightGate.due(now)) this.luminance = this.sampler.sample(this.video)?.mean ?? this.luminance;

    let face: FaceMetrics | null = null;
    let center: PreviewFrame['center'] = null;
    try {
      const frame = await this.vision.analyze(this.video, t, false);
      if (!this.running) return;
      if (frame) {
        face = this.decoder.face(frame, this.video.videoWidth, this.video.videoHeight);
        const [a, b] = OUTER_EYE_CORNERS.map((i) => this.decoder.landmarks[i]);
        if (face && a && b) center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    } catch {
      face = null;
    } finally {
      this.scheduler.finish();
    }
    this.onFrame({ t, face, center, luminance: this.luminance, frameWidth: this.video.videoWidth });
  }
}
