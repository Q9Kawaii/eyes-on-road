export interface LuminanceStats {
  mean: number;
  stdDev: number;
}

/** Mean luminance (0-255) below which the scene is considered too dark. */
export const LOW_LIGHT_MEAN = 45;
/** Luminance standard deviation below which the frame is essentially uniform. */
export const BLOCKED_STD_DEV = 6;
/** Mean luminance below which a uniform frame is treated as a covered lens. */
export const BLOCKED_MAX_MEAN = 90;

/** Luminance mean and standard deviation from RGBA pixel data (Rec. 601 weights). */
export function luminanceStats(rgba: ArrayLike<number>): LuminanceStats {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return { mean: 0, stdDev: 0 };
  let sum = 0;
  let sumSquares = 0;
  for (let i = 0; i < pixels; i += 1) {
    const o = i * 4;
    const y = 0.299 * (rgba[o] ?? 0) + 0.587 * (rgba[o + 1] ?? 0) + 0.114 * (rgba[o + 2] ?? 0);
    sum += y;
    sumSquares += y * y;
  }
  const mean = sum / pixels;
  const variance = Math.max(0, sumSquares / pixels - mean * mean);
  return { mean, stdDev: Math.sqrt(variance) };
}

export function isLowLight(stats: LuminanceStats): boolean {
  return stats.mean < LOW_LIGHT_MEAN;
}

/** A covered or failed camera yields a dark, near-uniform image. */
export function isBlocked(stats: LuminanceStats): boolean {
  return stats.stdDev < BLOCKED_STD_DEV && stats.mean < BLOCKED_MAX_MEAN;
}

const SAMPLE_WIDTH = 32;
const SAMPLE_HEIGHT = 24;

/** Samples frame quality from a video element using a small reusable canvas. */
export class FrameQualitySampler {
  private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

  constructor() {
    const canvas: HTMLCanvasElement | OffscreenCanvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(SAMPLE_WIDTH, SAMPLE_HEIGHT)
        : Object.assign(document.createElement('canvas'), { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT });
    this.context = canvas.getContext('2d', { willReadFrequently: true });
  }

  sample(video: HTMLVideoElement): LuminanceStats | null {
    if (!this.context || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    this.context.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    return luminanceStats(this.context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data);
  }
}
