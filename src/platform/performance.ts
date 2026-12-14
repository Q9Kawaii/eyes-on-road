import { CADENCE } from '../detection/config';
import { isBatteryLow, type BatteryInfo } from './battery';

export interface QualityProfile {
  label: 'full' | 'reduced';
  /** Highest rate at which frames are analysed. */
  fps: number;
  /** Frame rate asked of the camera. */
  cameraFps: number;
  width: number;
  height: number;
}

/** Index 0 is the best quality; higher indices reduce load. */
export const QUALITY_PROFILES: readonly QualityProfile[] = [
  { label: 'full', fps: CADENCE.targetFps, cameraFps: 24, width: 640, height: 480 },
  { label: 'reduced', fps: 10, cameraFps: 15, width: 480, height: 360 },
];

export const SLOW_FRAME_MS = 50;
export const HEALTHY_FRAME_MS = 25;
export const WINDOW_MS = 3000;
/** Time of healthy operation required before quality is raised again. */
export const RECOVERY_MS = 15_000;
const EVALUATE_EVERY_MS = 500;

/**
 * Adaptive quality control. Steps down when the average processing time over
 * the last 3 s exceeds 50 ms, or when the battery is below 20% and not
 * charging. Steps up again after sustained healthy operation.
 */
export class AdaptiveQuality {
  private readonly times: number[] = [];
  private readonly values: number[] = [];
  private head = 0;
  private sum = 0;
  private index = 0;
  private battery: BatteryInfo | null = null;
  private healthySince: number | null = null;
  private lastEvaluated = Number.NEGATIVE_INFINITY;

  constructor(private readonly onChange: (profile: QualityProfile) => void) {}

  get profile(): QualityProfile {
    return QUALITY_PROFILES[this.index] ?? QUALITY_PROFILES[0]!;
  }

  setBattery(info: BatteryInfo | null, now: number): void {
    this.battery = info;
    this.evaluate(now);
  }

  /** Records the processing time of one frame. */
  report(processingMs: number, now: number): void {
    this.times.push(now);
    this.values.push(processingMs);
    this.sum += processingMs;
    while (this.head < this.times.length && now - (this.times[this.head] ?? now) > WINDOW_MS) {
      this.sum -= this.values[this.head] ?? 0;
      this.head += 1;
    }
    if (this.head > 256) {
      this.times.splice(0, this.head);
      this.values.splice(0, this.head);
      this.head = 0;
    }
    if (now - this.lastEvaluated >= EVALUATE_EVERY_MS) this.evaluate(now);
  }

  /** Average processing time inside the window, or 0 without data. */
  average(): number {
    const n = this.times.length - this.head;
    return n > 0 ? this.sum / n : 0;
  }

  private evaluate(now: number): void {
    this.lastEvaluated = now;
    const n = this.times.length - this.head;
    const covered = n > 0 ? now - (this.times[this.head] ?? now) : 0;
    const full = covered >= WINDOW_MS * 0.9;
    const avg = this.average();
    const slow = full && avg > SLOW_FRAME_MS;
    const lowBattery = isBatteryLow(this.battery);

    if ((slow || lowBattery) && this.index < QUALITY_PROFILES.length - 1) {
      this.setIndex(this.index + 1);
      this.healthySince = null;
      this.clearWindow();
      return;
    }
    const healthy = !lowBattery && full && avg < HEALTHY_FRAME_MS;
    if (!healthy || this.index === 0) {
      this.healthySince = null;
      return;
    }
    this.healthySince ??= now;
    if (now - this.healthySince >= RECOVERY_MS) {
      this.setIndex(this.index - 1);
      this.healthySince = null;
      this.clearWindow();
    }
  }

  /** Old samples were taken at a different quality, so they should not drive the next decision. */
  private clearWindow(): void {
    this.times.length = 0;
    this.values.length = 0;
    this.head = 0;
    this.sum = 0;
  }

  private setIndex(index: number): void {
    this.index = index;
    this.onChange(this.profile);
  }
}
