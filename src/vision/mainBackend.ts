import { setFaceDelegate } from './delegate';
import { InferenceCore } from './inference';
import { createFaceLandmarker } from './landmarker';
import { createPhoneDetector } from './phoneDetector';
import type { VisionBackend, VisionFrame } from './protocol';

/**
 * Runs the models on the main thread, on the video element itself. It is the
 * fallback for browsers without module workers, OffscreenCanvas or
 * createImageBitmap, and it is slower for the interface than the worker.
 */
export class MainThreadBackend implements VisionBackend {
  readonly kind = 'main';

  private constructor(private readonly core: InferenceCore) {}

  static async create(): Promise<MainThreadBackend> {
    const landmarker = await createFaceLandmarker();
    const detector = await createPhoneDetector().catch(() => null);
    return new MainThreadBackend(new InferenceCore(landmarker, detector));
  }

  get phoneAvailable(): boolean {
    return this.core.phoneAvailable;
  }

  analyze(video: HTMLVideoElement, t: number, phone: boolean): Promise<VisionFrame | null> {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return Promise.resolve(null);
    try {
      return Promise.resolve(this.core.run(video, t, phone, video.videoWidth, video.videoHeight));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  dispose(): void {
    this.core.close();
    setFaceDelegate(null);
  }
}
