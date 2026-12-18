/**
 * Keeps detection going for the whole trip. Detection stops whenever the page is hidden, and on some phones it does
 * not start again by itself: the browser pauses the video, drops the frame callback, or the vision worker loses its
 * GPU context and stops answering. The watchdog notices a stretch without analysed frames while the app is in front
 * and asks for recovery steps of growing weight, and it reports every stretch as a pause with its likely cause.
 */

export type PauseCause = 'background' | 'call' | 'camera' | 'stalled';

/** Recovery steps, lightest first. */
export type RecoveryStep = 'restart_loop' | 'reload_models' | 'restart_camera';

export interface PausePeriod {
  startedAt: number;
  endedAt: number;
  cause: PauseCause;
  /** Recovery steps taken during the pause, in order. */
  steps: RecoveryStep[];
  /** False when the trip ended before detection came back. */
  resumed: boolean;
}

export interface WatchdogState {
  now: number;
  /** The page is visible. Nothing can be analysed while it is hidden. */
  visible: boolean;
  /** Detection should be running: a trip is on and no calibration is in progress. */
  expected: boolean;
  callSuspected: boolean;
  cameraActive: boolean;
}

/** A stretch this long without an analysed frame, with the app in front, counts as a pause. */
export const STALL_MS = 4000;
/** Time without frames, since the app was last in front or last worked, before each step is tried. */
export const STEP_AFTER_MS: Record<RecoveryStep, number> = {
  restart_loop: STALL_MS,
  reload_models: 10_000,
  restart_camera: 18_000,
};
/** After the heaviest step, the steps start over this long later. */
export const RETRY_AFTER_MS = 30_000;

const ORDER: readonly RecoveryStep[] = ['restart_loop', 'reload_models', 'restart_camera'];

export class MonitoringWatchdog {
  private lastFrameAt: number;
  /** Start of the current recovery round: the later of the last frame, the return to the app and the last retry. */
  private roundStart: number;
  private stepsThisRound = new Set<RecoveryStep>();
  private pause: { startedAt: number; cause: PauseCause; steps: RecoveryStep[] } | null = null;

  constructor(now: number) {
    this.lastFrameAt = now;
    this.roundStart = now;
  }

  get paused(): boolean {
    return this.pause !== null;
  }

  get pauseCause(): PauseCause | null {
    return this.pause?.cause ?? null;
  }

  /** The page was hidden: detection stops until it is visible again. */
  hidden(at: number, callSuspected: boolean): void {
    this.pause ??= { startedAt: at, cause: callSuspected ? 'call' : 'background', steps: [] };
  }

  /** The page is visible again. The frame loop is restarted at once, since browsers often drop it while hidden. */
  visible(at: number): RecoveryStep {
    this.startRound(at);
    this.stepsThisRound.add('restart_loop');
    this.pause?.steps.push('restart_loop');
    return 'restart_loop';
  }

  /** Detection was stopped on purpose, for example for a recalibration, or has just been started again. */
  rest(at: number): void {
    this.lastFrameAt = at;
    this.startRound(at);
  }

  /** A frame was analysed. Ends the open pause, if any, and returns it. */
  frame(at: number): PausePeriod | null {
    this.lastFrameAt = at;
    this.stepsThisRound.clear();
    this.roundStart = at;
    return this.close(at, true);
  }

  /** The trip ended. Returns the pause still open, if any. */
  finish(at: number): PausePeriod | null {
    return this.close(at, false);
  }

  /** Called regularly. Opens a pause after a stall and returns the next recovery step to take, if one is due. */
  tick(state: WatchdogState): RecoveryStep | null {
    if (!state.visible || !state.expected) return null;
    const { now } = state;
    if (now - this.lastFrameAt < STALL_MS) return null;
    this.pause ??= {
      startedAt: this.lastFrameAt,
      cause: state.callSuspected ? 'call' : state.cameraActive ? 'stalled' : 'camera',
      steps: [],
    };
    if (this.stepsThisRound.has('restart_camera') && now - this.roundStart >= STEP_AFTER_MS.restart_camera + RETRY_AFTER_MS) {
      this.startRound(now);
    }
    const waited = now - this.roundStart;
    for (const step of ORDER) {
      if (this.stepsThisRound.has(step) || waited < STEP_AFTER_MS[step]) continue;
      // A new worker cannot help without camera frames, and the camera cannot be reopened during a call.
      if (step === 'reload_models' && !state.cameraActive) continue;
      if (step === 'restart_camera' && state.callSuspected) continue;
      this.stepsThisRound.add(step);
      this.pause.steps.push(step);
      return step;
    }
    return null;
  }

  private startRound(at: number): void {
    this.roundStart = Math.max(at, this.lastFrameAt);
    this.stepsThisRound.clear();
  }

  private close(at: number, resumed: boolean): PausePeriod | null {
    const pause = this.pause;
    if (!pause) return null;
    this.pause = null;
    return { startedAt: pause.startedAt, endedAt: Math.max(at, pause.startedAt), cause: pause.cause, steps: pause.steps, resumed };
  }
}

/** The metrics stored with a MONITORING_PAUSED event. */
export function pauseMetrics(pause: PausePeriod): Record<string, number | string> {
  return {
    cause: pause.cause,
    resumed: pause.resumed ? 1 : 0,
    steps: pause.steps.length,
    ...(pause.steps.length > 0 ? { recovery: pause.steps.join(',') } : {}),
  };
}
