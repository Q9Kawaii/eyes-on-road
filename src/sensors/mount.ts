import { MOUNT } from '../detection/config';

type Vec = readonly [number, number, number];

export type MountStatus =
  /** No usable sensor samples (desktop, webcam, permission denied). */
  | 'unavailable'
  /** Waiting for the first samples. */
  | 'waiting'
  /** Capturing the reference orientation. */
  | 'calibrating'
  | 'mounted'
  | 'removed';

export interface MountState {
  status: MountStatus;
  /** Angle between the current and the reference gravity direction, or null before there is a reference. */
  angleDeg: number | null;
}

export type MountTransition =
  /** `at` is when the removal began, not when it was recognised. */
  | { kind: 'removed'; at: number; angleDeg: number; handling: boolean }
  /** `durationMs` runs from the start of the removal to the moment the phone was back. */
  | { kind: 'restored'; at: number; durationMs: number };

const GRAVITY = 9.81;
const RAD = 180 / Math.PI;

function norm(v: Vec): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function unit(v: Vec): Vec {
  const n = norm(v);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 1];
}

/** Angle in degrees between two unit vectors. */
export function angleBetween(a: Vec, b: Vec): number {
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  return Math.acos(dot) * RAD;
}

/**
 * Direction of "up" in device coordinates for DeviceOrientation angles (W3C Z-X'-Y'' order), scaled
 * to gravity. At rest an accelerometer reads this vector, so it can stand in for motion samples.
 */
export function gravityFromOrientation(betaDeg: number, gammaDeg: number): Vec {
  const beta = betaDeg / RAD;
  const gamma = gammaDeg / RAD;
  return [-Math.cos(beta) * Math.sin(gamma) * GRAVITY, Math.sin(beta) * GRAVITY, Math.cos(beta) * Math.cos(gamma) * GRAVITY];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Decides whether the phone has been taken out of its stand. It is pure: feed it motion samples with
 * a monotonic time in milliseconds and read the transitions it returns.
 *
 * Gravity is isolated with a low-pass filter. The reference direction is the median of about a second
 * of samples after calibration. The phone counts as removed when gravity stays more than 30 degrees away
 * for 2 s, or when strong movement beyond gravity (handling) lasts 700 ms with a tilt of 15 degrees.
 * Vibration, braking and turns tilt apparent gravity too little, or too briefly, to qualify.
 */
export class MountMonitor {
  private status: MountStatus = 'waiting';
  private source: 'motion' | 'orientation' | null = null;
  private startedAt: number | null = null;
  private lastT: number | null = null;
  private lp: [number, number, number] | null = null;
  private reference: Vec | null = null;
  private captureStart: number | null = null;
  private captureSamples: Vec[] = [];
  private angle: number | null = null;

  private farSince: number | null = null;
  private handlingSince: number | null = null;
  private handlingLastHigh = Number.NEGATIVE_INFINITY;
  private removedAt = 0;
  private nearSince: number | null = null;
  private cooldownUntil = Number.NEGATIVE_INFINITY;

  get state(): MountState {
    return { status: this.status, angleDeg: this.angle };
  }

  /** Samples of `accelerationIncludingGravity` in m/s^2. Null axes (desktop browsers) are ignored. */
  addMotion(t: number, x: number | null, y: number | null, z: number | null): MountTransition | null {
    if (x === null || y === null || z === null || ![x, y, z].every(Number.isFinite)) return null;
    if (this.source === 'orientation') return null;
    this.source = 'motion';
    return this.process(t, [x, y, z]);
  }

  /** Orientation angles in degrees. Used only when the device reports no acceleration. */
  addOrientation(t: number, beta: number | null, gamma: number | null): MountTransition | null {
    if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
    if (this.source === 'motion') return null;
    this.source = 'orientation';
    return this.process(t, gravityFromOrientation(beta, gamma));
  }

  /** Call regularly with the same clock. Reports the sensors as unavailable when no samples arrived. */
  tick(t: number): void {
    this.startedAt ??= t;
    if (this.status === 'waiting' && t - this.startedAt > MOUNT.noSignalMs) this.status = 'unavailable';
  }

  /**
   * Starts capturing the reference orientation, for example after calibration or recalibration. If the
   * phone was reported as removed, that removal ends now and is returned.
   */
  captureReference(t: number): MountTransition | null {
    const ended: MountTransition | null = this.status === 'removed' ? { kind: 'restored', at: t, durationMs: Math.max(0, t - this.removedAt) } : null;
    this.reference = null;
    this.angle = null;
    this.captureStart = t;
    this.captureSamples = [];
    this.farSince = null;
    this.handlingSince = null;
    this.nearSince = null;
    if (this.status !== 'unavailable' && this.status !== 'waiting') this.status = 'calibrating';
    this.startedAt ??= t;
    return ended;
  }

  private process(t: number, a: Vec): MountTransition | null {
    this.startedAt ??= t;
    const dt = this.lastT === null ? 0 : t - this.lastT;
    this.lastT = t;
    if (dt < 0) return null;
    if (this.lp === null || dt > MOUNT.gapResetMs) {
      this.lp = [a[0], a[1], a[2]];
      this.farSince = null;
      this.handlingSince = null;
    } else if (dt > 0) {
      const alpha = dt / (MOUNT.gravityTauMs + dt);
      this.lp = [this.lp[0] + (a[0] - this.lp[0]) * alpha, this.lp[1] + (a[1] - this.lp[1]) * alpha, this.lp[2] + (a[2] - this.lp[2]) * alpha];
    }
    if (this.status === 'waiting' || this.status === 'unavailable') {
      this.status = this.captureStart === null ? 'waiting' : 'calibrating';
      if (this.status === 'waiting') return null;
    }

    const gravity = unit(this.lp);
    if (this.status === 'calibrating') {
      this.collectReference(t, gravity);
      return null;
    }
    if (this.reference === null) return null;
    this.angle = angleBetween(gravity, this.reference);
    const handlingAccel = norm([a[0] - this.lp[0], a[1] - this.lp[1], a[2] - this.lp[2]]);
    return this.status === 'removed' ? this.checkRestored(t) : this.checkRemoved(t, handlingAccel);
  }

  private collectReference(t: number, gravity: Vec): void {
    if (this.captureStart === null) return;
    this.captureSamples.push(gravity);
    if (t - this.captureStart < MOUNT.referenceMs) return;
    if (this.captureSamples.length < MOUNT.referenceMinSamples) {
      // Too few samples (a very slow sensor): collect for another window.
      this.captureStart = t;
      this.captureSamples = [];
      return;
    }
    this.reference = unit([
      median(this.captureSamples.map((v) => v[0])),
      median(this.captureSamples.map((v) => v[1])),
      median(this.captureSamples.map((v) => v[2])),
    ]);
    this.captureSamples = [];
    this.captureStart = null;
    this.angle = 0;
    this.status = 'mounted';
  }

  private checkRemoved(t: number, handlingAccel: number): MountTransition | null {
    const angle = this.angle ?? 0;
    if (angle > MOUNT.removedAngleDeg) this.farSince ??= t;
    else this.farSince = null;

    if (handlingAccel >= MOUNT.handlingAccel) {
      this.handlingSince ??= t;
      this.handlingLastHigh = t;
    } else if (this.handlingSince !== null && t - this.handlingLastHigh > MOUNT.handlingGapMs) {
      this.handlingSince = null;
    }

    if (t < this.cooldownUntil) return null;
    const byAngle = this.farSince !== null && t - this.farSince > MOUNT.removedHoldMs;
    const byHandling = this.handlingSince !== null && t - this.handlingSince > MOUNT.handlingHoldMs && angle > MOUNT.handlingAngleDeg;
    if (!byAngle && !byHandling) return null;

    const onset = Math.min(byAngle ? (this.farSince ?? t) : t, byHandling ? (this.handlingSince ?? t) : t);
    this.status = 'removed';
    this.removedAt = onset;
    this.nearSince = null;
    return { kind: 'removed', at: onset, angleDeg: angle, handling: byHandling };
  }

  private checkRestored(t: number): MountTransition | null {
    if ((this.angle ?? 180) < MOUNT.restoredAngleDeg) this.nearSince ??= t;
    else this.nearSince = null;
    if (this.nearSince === null || t - this.nearSince < MOUNT.restoredHoldMs) return null;
    const back = this.nearSince;
    this.status = 'mounted';
    this.farSince = null;
    this.handlingSince = null;
    this.nearSince = null;
    this.cooldownUntil = t + MOUNT.cooldownMs;
    return { kind: 'restored', at: t, durationMs: Math.max(0, back - this.removedAt) };
  }
}
