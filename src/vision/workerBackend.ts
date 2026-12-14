import { setFaceDelegate } from './delegate';
import { DETECT_WIDTH, type FromWorker, type ToWorker, type VisionBackend, type VisionFrame, type VisionPaths } from './protocol';

const INIT_TIMEOUT_MS = 90_000;

/** True when the browser can run the vision models in a worker on downscaled bitmaps. */
export function workerSupported(): boolean {
  return (
    typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function'
  );
}

/** Resolves a site path to an absolute URL, because paths inside a worker resolve against the worker script. */
export function absolute(path: string): string {
  return new URL(path, document.baseURI).href;
}

interface Pending {
  resolve: (frame: VisionFrame) => void;
  reject: (error: Error) => void;
}

/**
 * Sends downscaled frames to the vision worker and receives landmarks as
 * transferred typed arrays. The main thread only copies the frame into a
 * bitmap and reads the result.
 */
export class WorkerBackend implements VisionBackend {
  readonly kind = 'worker';
  phoneAvailable = false;

  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private failed: Error | null = null;
  private resizeSupported = true;

  private constructor(private readonly worker: Worker) {
    worker.addEventListener('message', (event: MessageEvent<FromWorker>) => this.onMessage(event.data));
    worker.addEventListener('error', (event) => this.fail(new Error(event.message || 'The vision worker stopped')));
  }

  /** Starts the worker and resolves once the models are loaded. Rejects if loading fails or takes too long. */
  static create(paths: VisionPaths, phone: boolean): Promise<WorkerBackend> {
    // A classic worker: MediaPipe loads its WebAssembly loader with importScripts, which a module worker does not have.
    const worker = new Worker(new URL('./vision.worker.ts', import.meta.url));
    const backend = new WorkerBackend(worker);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('The vision worker did not start in time')), INIT_TIMEOUT_MS);
      const finish = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };
      const fail = (error: Error) => {
        finish();
        worker.terminate();
        reject(error);
      };
      const onMessage = (event: MessageEvent<FromWorker>) => {
        const message = event.data;
        if (message.type === 'ready') {
          finish();
          backend.phoneAvailable = message.phoneAvailable;
          setFaceDelegate(message.delegate);
          resolve(backend);
        } else if (message.type === 'initError') {
          fail(new Error(message.message));
        }
      };
      const onError = (event: ErrorEvent) => fail(new Error(event.message || 'The vision worker could not be loaded'));
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      const init: ToWorker = { type: 'init', paths, phone };
      worker.postMessage(init);
    });
  }

  async analyze(video: HTMLVideoElement, t: number, phone: boolean): Promise<VisionFrame | null> {
    if (this.failed) throw this.failed;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || width === 0 || height === 0) return null;
    const bitmap = await this.capture(video, width, height);
    if (this.failed) {
      bitmap.close();
      throw this.failed;
    }
    const id = this.nextId;
    this.nextId += 1;
    const result = new Promise<VisionFrame>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    const message: ToWorker = { type: 'frame', id, t, bitmap, phone };
    this.worker.postMessage(message, [bitmap]);
    return result;
  }

  dispose(): void {
    this.fail(new Error('The vision worker was closed'));
    const message: ToWorker = { type: 'close' };
    this.worker.postMessage(message);
    this.worker.terminate();
    setFaceDelegate(null);
  }

  /** Copies the current video frame into a small bitmap. */
  private async capture(video: HTMLVideoElement, width: number, height: number): Promise<ImageBitmap> {
    if (this.resizeSupported) {
      try {
        const resizeWidth = Math.min(DETECT_WIDTH, width);
        const resizeHeight = Math.max(1, Math.round((resizeWidth * height) / width));
        return await createImageBitmap(video, { resizeWidth, resizeHeight, resizeQuality: 'low' });
      } catch {
        // Some browsers reject the resize options for video sources. Send the frame at its own size instead.
        this.resizeSupported = false;
      }
    }
    return createImageBitmap(video);
  }

  private onMessage(message: FromWorker): void {
    if (message.type === 'result') {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      entry?.resolve(message.frame);
    } else if (message.type === 'frameError') {
      const entry = this.pending.get(message.id);
      this.pending.delete(message.id);
      entry?.reject(new Error(message.message));
    }
  }

  private fail(error: Error): void {
    this.failed ??= error;
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
  }
}
