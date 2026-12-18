import { CameraManager, MAX_CAMERA_FPS } from '../camera/CameraManager';
import type { CameraDevice } from '../camera/devices';
import type { QualityProfile } from '../platform/performance';
import type { VisionBackend } from '../vision/protocol';
import { absolute, WorkerBackend, workerSupported } from '../vision/workerBackend';

export interface VisionModels {
  /**
   * Face landmarks and phone detection, in a worker when the browser allows it.
   * `phoneAvailable` is false when the object model could not be loaded;
   * detection then runs without phone checks.
   */
  landmarker: VisionBackend;
}

const BASE = import.meta.env.BASE_URL;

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

  /** Replaces the vision backend, for example when the worker stopped answering after the app was in the background. */
  reloadModels(): Promise<VisionModels> {
    const previous = this.models;
    this.models = null;
    void previous?.then((models) => models.landmarker.dispose()).catch(() => undefined);
    return this.loadModels();
  }

  /** Starts the video again if the browser paused it, for example while the page was hidden. */
  ensurePlaying(): void {
    if (this.video.srcObject && this.video.paused) void this.video.play().catch(() => undefined);
  }

  /** Reopens the current camera. Best effort: a failure is reported through the camera state. */
  async restartCamera(): Promise<void> {
    const deviceId = this.camera.device?.deviceId ?? null;
    this.camera.stop();
    try {
      await this.startCamera(deviceId);
    } catch {
      // The camera state and its error event already tell the trip what happened.
    }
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
        frameRate: { ideal: profile.cameraFps, max: MAX_CAMERA_FPS },
      });
    } catch {
      // The pipeline frame cap still reduces the load.
    }
  }

  private async createModels(): Promise<VisionModels> {
    if (workerSupported()) {
      try {
        const paths = {
          wasm: absolute(`${BASE}mediapipe-wasm`),
          faceModel: absolute(`${BASE}models/face_landmarker.task`),
          objectModel: absolute(`${BASE}models/efficientdet_lite0.tflite`),
        };
        return { landmarker: await WorkerBackend.create(paths, true) };
      } catch (error) {
        // Fall through to the main thread: slower for the interface, but detection still works.
        console.warn('The vision worker could not start; running on the main thread.', error);
      }
    }
    // Loaded on demand, so the large MediaPipe bundle stays out of the main script when the worker is used.
    const { MainThreadBackend } = await import('../vision/mainBackend');
    return { landmarker: await MainThreadBackend.create() };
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
