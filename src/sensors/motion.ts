import type { MountMonitor, MountTransition } from './mount';

export type MotionPermission = 'unknown' | 'granted' | 'denied' | 'unsupported';

interface PermissionApi {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

let permission: MotionPermission = 'unknown';

/** Result of the last permission request. "unknown" until the driver has tapped Start trip. */
export function motionPermission(): MotionPermission {
  return permission;
}

/**
 * Asks for access to the motion sensors. iOS requires this inside a tap; other browsers grant it
 * without a prompt. Call it from the Start trip or Live detection tap. Never rejects.
 */
export async function requestMotionPermission(): Promise<MotionPermission> {
  const motion = (globalThis as { DeviceMotionEvent?: PermissionApi }).DeviceMotionEvent;
  const orientation = (globalThis as { DeviceOrientationEvent?: PermissionApi }).DeviceOrientationEvent;
  if (!motion && !orientation) {
    permission = 'unsupported';
    return permission;
  }
  try {
    // Both requests start in the same tap, so one prompt covers them.
    const asks = [motion, orientation].map((api) => (typeof api?.requestPermission === 'function' ? api.requestPermission() : Promise.resolve('granted' as const)));
    const answers = await Promise.all(asks);
    permission = answers.every((answer) => answer === 'granted') ? 'granted' : 'denied';
  } catch {
    permission = 'denied';
  }
  return permission;
}

/** True when the sensors may be tried: not denied and not missing. */
export function motionUsable(): boolean {
  return permission === 'unknown' || permission === 'granted';
}

/** Feeds the browser's motion and orientation events into a MountMonitor. */
export class MotionFeed {
  private active = false;

  constructor(
    private readonly monitor: MountMonitor,
    private readonly onTransition: (transition: MountTransition) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  start(): void {
    if (this.active) return;
    this.active = true;
    window.addEventListener('devicemotion', this.onMotion);
    window.addEventListener('deviceorientation', this.onOrientation);
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    window.removeEventListener('devicemotion', this.onMotion);
    window.removeEventListener('deviceorientation', this.onOrientation);
  }

  private readonly onMotion = (event: DeviceMotionEvent): void => {
    const a = event.accelerationIncludingGravity;
    const transition = this.monitor.addMotion(this.now(), a?.x ?? null, a?.y ?? null, a?.z ?? null);
    if (transition) this.onTransition(transition);
  };

  private readonly onOrientation = (event: DeviceOrientationEvent): void => {
    const transition = this.monitor.addOrientation(this.now(), event.beta, event.gamma);
    if (transition) this.onTransition(transition);
  };
}
