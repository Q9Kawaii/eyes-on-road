/**
 * Backup for the Screen Wake Lock API: a tiny muted video that loops out of sight. Browsers do not turn the
 * screen off while a video plays, which is the well-known workaround where the API is missing or keeps failing.
 * The clip is recorded from a small canvas the first time it is needed, so there is no file to ship. It plays
 * from a blob URL (allowed by the media-src policy) and is a separate element from the camera video.
 */
export interface KeepAwake {
  readonly playing: boolean;
  /** Starts playing. Resolves to false when the browser refused, for example without a user gesture. */
  start(): Promise<boolean>;
  stop(): void;
}

const CLIP_MS = 600;
const CANVAS_SIZE = 16;
const MIME_TYPES = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

let clip: Promise<string | null> | null = null;

/** Records a short clip once and keeps its blob URL for later starts. Null when the browser cannot record. */
function recordClip(): Promise<string | null> {
  clip ??= new Promise<string | null>((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = CANVAS_SIZE;
      canvas.height = CANVAS_SIZE;
      const context = canvas.getContext('2d');
      const mimeType = typeof MediaRecorder === 'undefined' ? undefined : MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      if (!context || !mimeType || typeof canvas.captureStream !== 'function') {
        resolve(null);
        return;
      }
      let shade = 0;
      const paint = () => {
        shade = (shade + 40) % 256;
        context.fillStyle = `rgb(${shade},${shade},${shade})`;
        context.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      };
      paint();
      const painter = setInterval(paint, 100);
      const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType, videoBitsPerSecond: 20_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        clearInterval(painter);
        resolve(chunks.length > 0 ? URL.createObjectURL(new Blob(chunks, { type: mimeType })) : null);
      };
      recorder.onerror = () => {
        clearInterval(painter);
        resolve(null);
      };
      recorder.start();
      setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), CLIP_MS);
    } catch {
      resolve(null);
    }
  }).then((url) => {
    if (url === null) clip = null;
    return url;
  });
  return clip;
}

export class KeepAwakeVideo implements KeepAwake {
  private video: HTMLVideoElement | null = null;
  private painter: ReturnType<typeof setInterval> | null = null;

  get playing(): boolean {
    return this.video !== null && !this.video.paused && !this.video.ended;
  }

  async start(): Promise<boolean> {
    if (this.playing) return true;
    const video = this.video ?? (await this.create());
    if (!video) return false;
    try {
      await video.play();
      return true;
    } catch {
      return false;
    }
  }

  stop(): void {
    if (this.painter) clearInterval(this.painter);
    this.painter = null;
    const video = this.video;
    this.video = null;
    if (!video) return;
    video.pause();
    video.removeAttribute('src');
    video.srcObject = null;
    video.load();
    video.remove();
  }

  private async create(): Promise<HTMLVideoElement | null> {
    const url = await recordClip();
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;';
    if (url) {
      video.src = url;
    } else if (!this.attachLiveCanvas(video)) {
      return null;
    }
    document.body.append(video);
    this.video = video;
    return video;
  }

  /** Last resort without MediaRecorder: play a live canvas stream, repainted so frames keep coming. */
  private attachLiveCanvas(video: HTMLVideoElement): boolean {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    const context = canvas.getContext('2d');
    if (!context || typeof canvas.captureStream !== 'function') return false;
    let shade = 0;
    this.painter = setInterval(() => {
      shade = (shade + 40) % 256;
      context.fillStyle = `rgb(${shade},${shade},${shade})`;
      context.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    }, 200);
    video.srcObject = canvas.captureStream(5);
    return true;
  }
}
