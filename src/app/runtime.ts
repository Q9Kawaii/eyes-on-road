import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import { CameraManager } from '../camera/CameraManager';
import type { CameraDevice } from '../camera/devices';
import type { QualityProfile } from '../platform/performance';
import { createFaceLandmarker } from '../vision/landmarker';
import { createPhoneDetector } from '../vision/phoneDetector';

export interface VisionModels {
  landmarker: FaceLandmarker;
  /** Null when the object model could not be loaded; detection then runs without phone checks. */
  phoneDetector: ObjectDetector | null;
}

const VIDEO_READY_TIMEOUT_MS = 8000;

/**
 * Owns the camera, the single video element and the vision models so every
 * screen (setup, calibration, trip) shares them instead of reloading.
 */
export class VisionRuntime {
  readonly camera = new CameraManager();
  readonly video: HTMLVideoElement;
  private models: Promise<VisionModels> | null = null;

  constructor() {
    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.autoplay = true;
    video.muted = true;
    video.className = 'camera-video';
    this.video = video;
    this.camera.on('stream', (stream) => {
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    });
  }

  /** True when the picture should be mirrored, as in a mirror (front camera and webcams). */
  get mirrored(): boolean {
    return this.camera.device?.facing !== 'rear';
  }

  get device(): CameraDevice | null {
    return this.camera.device;
  }

  loadModels(): Promise<VisionModels> {
    this.models ??= this.createModels().catch((error: unknown) => {
      this.models = null;
      throw error;
    });
    return this.models;
  }

  /** Opens the camera and resolves once frames are available. Throws CameraError. */
  async startCamera(deviceId: string | null): Promise<void> {
    await this.camera.start(deviceId ? { deviceId } : {});
    await this.waitForVideo();
  }

  stopCamera(): void {
    this.camera.stop();
    this.video.srcObject = null;
  }

  /** Places the video in a container. A hidden video keeps decoding so detection continues. */
  mount(container: HTMLElement, visible: boolean): void {
    this.video.classList.toggle('camera-video-hidden', !visible);
    this.video.classList.toggle('camera-video-mirrored', this.mirrored);
    if (this.video.parentElement !== container) container.append(this.video);
    if (this.video.paused) void this.video.play().catch(() => undefined);
  }

  /** Asks the camera for a lower resolution and frame rate. Best effort. */
  async applyProfile(profile: QualityProfile): Promise<void> {
    const track = this.camera.mediaStream?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        width: { ideal: profile.width },
        height: { ideal: profile.height },
        frameRate: { ideal: profile.fps },
      });
    } catch {
      // The pipeline frame cap still reduces the load.
    }
  }

  private async createModels(): Promise<VisionModels> {
    const landmarker = await createFaceLandmarker();
    const phoneDetector = await createPhoneDetector().catch(() => null);
    return { landmarker, phoneDetector };
  }

  private waitForVideo(): Promise<void> {
    const video = this.video;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        video.removeEventListener('loadeddata', done);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, VIDEO_READY_TIMEOUT_MS);
      video.addEventListener('loadeddata', done);
    });
  }
}
