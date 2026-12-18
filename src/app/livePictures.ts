/** A small still picture of the driver for the fleet dashboard, only when the employer has turned this on. */
export const PICTURE_INTERVAL_MS = 5000;
export const PICTURE_WIDTH = 160;
export const PICTURE_HEIGHT = 120;
/** The database rejects a larger data URL than this. */
export const PICTURE_MAX_CHARS = 24_000;
/** Aim for roughly 6 to 10 KB: a data URL of this many characters or fewer is about 10 KB. */
export const PICTURE_TARGET_CHARS = 13_000;
/** JPEG qualities tried in order until the picture is small enough. */
export const PICTURE_QUALITIES: readonly number[] = [0.6, 0.5, 0.4, 0.3, 0.2, 0.1];

const JPEG_PREFIX = 'data:image/jpeg;base64,';

/**
 * Encodes with the best quality that stays within the target, stepping down when a picture is larger. Returns null
 * when even the lowest quality is over the hard limit or the encoder did not produce a JPEG.
 */
export function encodeWithinLimit(encode: (quality: number) => string, target = PICTURE_TARGET_CHARS, max = PICTURE_MAX_CHARS): string | null {
  let last: string | null = null;
  for (const quality of PICTURE_QUALITIES) {
    const url = encode(quality);
    if (!url.startsWith(JPEG_PREFIX)) return null;
    last = url;
    if (url.length <= target) return url;
  }
  return last !== null && last.length <= max ? last : null;
}

export interface SendGate {
  enabled: boolean;
  online: boolean;
  visible: boolean;
  /** A picture is still on its way. Old pictures are never queued. */
  inFlight: boolean;
  now: number;
  lastAt: number | null;
}

/** Whether a picture should be taken now. */
export function shouldSend(gate: SendGate): boolean {
  if (!gate.enabled || !gate.online || !gate.visible || gate.inFlight) return false;
  return gate.lastAt === null || gate.now - gate.lastAt >= PICTURE_INTERVAL_MS;
}

export interface LivePictureRow {
  driver_id: string;
  company_id: string;
  trip_id: string | null;
  image: string;
  taken_at: string;
}

export interface LivePictureSink {
  /** Resolves to true when the row was stored. Never rejects. */
  upsert(row: LivePictureRow): Promise<boolean>;
  /** Removes the driver's picture. Never rejects. */
  remove(driverId: string): Promise<boolean>;
  /** Starts a removal that may finish after the page is gone. False when it could not be started. */
  removeKeepalive?(driverId: string): boolean;
}

export interface LivePictureSenderOptions {
  sink: LivePictureSink;
  identity: () => { driverId: string; companyId: string } | null;
  tripId: string;
  /** A JPEG data URL of the current camera frame, or null when no frame is ready. */
  capture: () => string | null;
  isOnline: () => boolean;
  isVisible: () => boolean;
  now?: () => number;
  /** Called after every attempt with the outcome, for diagnostics. */
  onResult?: (ok: boolean) => void;
}

/**
 * Sends the latest picture every few seconds while enabled. A picture that is still being sent makes the next
 * tick skip, nothing is queued and nothing is stored on the device. Switching off or stopping removes the stored
 * picture. Time is passed in through `tick`, so the schedule is easy to test.
 */
export class LivePictureSender {
  private enabled = false;
  private inFlight = false;
  private pending: Promise<void> | null = null;
  private lastAt: number | null = null;
  private sent = false;
  private readonly now: () => number;

  constructor(private readonly options: LivePictureSenderOptions) {
    this.now = options.now ?? (() => performance.now());
  }

  get active(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.lastAt = null;
    if (!enabled) void this.clear();
  }

  /** Resolves when a picture that is being sent has landed. */
  settled(): Promise<void> {
    return this.pending ?? Promise.resolve();
  }

  /** Call regularly (about once a second). Takes and sends a picture when it is due. */
  tick(): Promise<void> {
    if (this.pending) return this.pending;
    const run = this.send().finally(() => {
      if (this.pending === run) this.pending = null;
    });
    // Only a send that really started is kept, so stop() can wait for it before removing the picture.
    if (this.inFlight) this.pending = run;
    return run;
  }

  private async send(): Promise<void> {
    const t = this.now();
    if (!shouldSend({ enabled: this.enabled, online: this.options.isOnline(), visible: this.options.isVisible(), inFlight: this.inFlight, now: t, lastAt: this.lastAt })) return;
    const identity = this.options.identity();
    if (!identity) return;
    this.lastAt = t;
    const image = this.options.capture();
    if (image === null) return;
    this.inFlight = true;
    this.sent = true;
    let ok = false;
    try {
      ok = await this.options.sink.upsert({
        driver_id: identity.driverId,
        company_id: identity.companyId,
        trip_id: this.options.tripId,
        image,
        taken_at: new Date().toISOString(),
      });
    } catch {
      ok = false;
    }
    this.inFlight = false;
    this.options.onResult?.(ok);
  }

  /** Stops for good and removes the stored picture. */
  async stop(): Promise<void> {
    this.enabled = false;
    await this.clear();
  }

  /** The page is closing: removes the picture with a request that can outlive it. */
  dropOnClose(): void {
    this.enabled = false;
    const identity = this.options.identity();
    if (!identity || !this.sent) return;
    this.sent = false;
    if (!this.options.sink.removeKeepalive?.(identity.driverId)) void this.options.sink.remove(identity.driverId);
  }

  private async clear(): Promise<void> {
    // A picture still on its way must land first, or it would outlive the removal.
    await this.settled();
    const identity = this.options.identity();
    if (!identity || !this.sent) return;
    this.sent = false;
    await this.options.sink.remove(identity.driverId);
  }
}

/** Draws the current camera frame at picture size and encodes it. Null while the camera has no frame to give. */
export function createFrameCapture(video: HTMLVideoElement, cameraActive: () => boolean): () => string | null {
  let canvas: HTMLCanvasElement | null = null;
  return () => {
    if (!cameraActive() || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = PICTURE_WIDTH;
      canvas.height = PICTURE_HEIGHT;
    }
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);
    const target = canvas;
    return encodeWithinLimit((quality) => target.toDataURL('image/jpeg', quality));
  };
}
