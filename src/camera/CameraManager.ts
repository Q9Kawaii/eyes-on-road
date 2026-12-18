import { Emitter } from '../shared/emitter';
import { CameraError, mapCameraError } from './errors';
import { listCameras, pickDefaultCamera, type CameraDevice } from './devices';

export type CameraState = 'idle' | 'starting' | 'active' | 'reconnecting' | 'failed';

export interface CameraEvents {
  state: CameraState;
  stream: MediaStream;
  devices: CameraDevice[];
  error: CameraError;
  /** Emitted once when a lost camera has not recovered within the grace period. */
  unrecovered: undefined;
  /** The video track reported mute or unmute. The browser or the system took the camera, or gave it back. */
  muted: boolean;
}

export interface CameraOptions {
  deviceId?: string;
  width: number;
  height: number;
  frameRate: number;
}

/** The picture is analysed at a lower rate, so the camera does not need to run faster than this. */
export const MAX_CAMERA_FPS = 30;

export const DEFAULT_CAMERA_OPTIONS: CameraOptions = { width: 640, height: 480, frameRate: 24 };

const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 4000;
const UNRECOVERED_AFTER_MS = 5000;

export function reconnectDelay(attempt: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
}

export class CameraManager extends Emitter<CameraEvents> {
  private stream: MediaStream | null = null;
  private options: CameraOptions = DEFAULT_CAMERA_OPTIONS;
  private currentState: CameraState = 'idle';
  private activeDevice: CameraDevice | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private unrecoveredTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private wanted = false;

  constructor() {
    super();
    navigator.mediaDevices?.addEventListener?.('devicechange', this.handleDeviceChange);
  }

  get state(): CameraState {
    return this.currentState;
  }

  get mediaStream(): MediaStream | null {
    return this.stream;
  }

  get device(): CameraDevice | null {
    return this.activeDevice;
  }

  /** Enumerates cameras. Labels are only populated once permission is granted. */
  async enumerate(): Promise<CameraDevice[]> {
    const devices = await listCameras();
    this.emit('devices', devices);
    return devices;
  }

  /** Opens a stream. Throws CameraError on failure. */
  async start(options: Partial<CameraOptions> = {}): Promise<MediaStream> {
    this.options = { ...DEFAULT_CAMERA_OPTIONS, ...options };
    this.wanted = true;
    this.setState('starting');
    try {
      const stream = await this.open();
      this.attach(stream);
      return stream;
    } catch (error) {
      const mapped = mapCameraError(error);
      this.wanted = false;
      this.setState('failed');
      this.emit('error', mapped);
      throw mapped;
    }
  }

  stop(): void {
    this.wanted = false;
    this.clearTimers();
    this.releaseStream();
    this.activeDevice = null;
    this.setState('idle');
  }

  dispose(): void {
    this.stop();
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.handleDeviceChange);
    this.clear();
  }

  private async open(): Promise<MediaStream> {
    if (!window.isSecureContext) throw new CameraError('InsecureContext');
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('Unsupported');

    const { deviceId, width, height, frameRate } = this.options;
    const preferred: MediaTrackConstraints = {
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: frameRate, max: MAX_CAMERA_FPS },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
    };
    const fallbacks: MediaStreamConstraints[] = [
      { video: preferred, audio: false },
      { video: deviceId ? { deviceId: { ideal: deviceId } } : { facingMode: 'user' }, audio: false },
      { video: true, audio: false },
    ];

    let lastError: unknown;
    for (const constraints of fallbacks) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (error) {
        lastError = error;
        if (mapCameraError(error).kind !== 'Overconstrained') throw error;
      }
    }
    throw lastError;
  }

  private attach(stream: MediaStream): void {
    this.releaseStream();
    this.stream = stream;
    this.attempt = 0;
    this.clearTimers();
    const track = stream.getVideoTracks()[0];
    track?.addEventListener('ended', this.handleTrackEnded);
    track?.addEventListener('mute', this.handleMute);
    track?.addEventListener('unmute', this.handleUnmute);
    this.setState('active');
    this.emit('stream', stream);
    void this.refreshActiveDevice(track);
  }

  private async refreshActiveDevice(track: MediaStreamTrack | undefined): Promise<void> {
    const devices = await this.enumerate();
    const id = track?.getSettings().deviceId;
    this.activeDevice = devices.find((d) => d.deviceId === id) ?? pickDefaultCamera(devices) ?? null;
  }

  private releaseStream(): void {
    if (!this.stream) return;
    for (const track of this.stream.getTracks()) {
      track.removeEventListener('ended', this.handleTrackEnded);
      track.removeEventListener('mute', this.handleMute);
      track.removeEventListener('unmute', this.handleUnmute);
      track.stop();
    }
    this.stream = null;
  }

  private readonly handleTrackEnded = (): void => {
    if (!this.wanted) return;
    this.beginReconnect();
  };

  private readonly handleMute = (): void => {
    if (this.wanted) this.emit('muted', true);
  };

  private readonly handleUnmute = (): void => {
    if (this.wanted) this.emit('muted', false);
  };

  private readonly handleDeviceChange = (): void => {
    void this.enumerate();
    if (this.wanted && this.currentState === 'reconnecting') {
      this.scheduleReconnect(0);
    }
  };

  private beginReconnect(): void {
    this.releaseStream();
    this.setState('reconnecting');
    this.attempt = 0;
    this.unrecoveredTimer ??= setTimeout(() => {
      this.unrecoveredTimer = null;
      if (this.currentState === 'reconnecting') this.emit('unrecovered', undefined);
    }, UNRECOVERED_AFTER_MS);
    this.scheduleReconnect(reconnectDelay(0));
  }

  private scheduleReconnect(delay: number): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.tryReconnect();
    }, delay);
  }

  private async tryReconnect(): Promise<void> {
    if (!this.wanted) return;
    try {
      const stream = await this.open();
      if (!this.wanted) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.attach(stream);
    } catch (error) {
      const mapped = mapCameraError(error);
      this.emit('error', mapped);
      if (mapped.kind === 'PermissionDenied') {
        this.wanted = false;
        this.clearTimers();
        this.setState('failed');
        return;
      }
      this.attempt += 1;
      this.scheduleReconnect(reconnectDelay(this.attempt));
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.unrecoveredTimer) clearTimeout(this.unrecoveredTimer);
    this.reconnectTimer = null;
    this.unrecoveredTimer = null;
  }

  private setState(next: CameraState): void {
    if (this.currentState === next) return;
    this.currentState = next;
    this.emit('state', next);
  }
}
