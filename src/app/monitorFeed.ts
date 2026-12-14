import type { DebugFrame, EngineDebugState } from '../detection/debug';
import type { MountState } from '../sensors/mount';
import type { DetectionEvent, DetectionEventType } from '../detection/types';

/** Settings of the running pipeline that the engine does not know about. */
export interface MonitorEnvironment {
  profile: string;
  delegate: string;
  /** Stand detection from the motion sensors. Absent when the session does not use it. */
  mount?: MountState;
}

/** What a live view needs from a running detection session. */
export interface MonitorFeed {
  /** Called for every processed frame. The arguments are reused, so do not keep them. */
  onFrame: (frame: DebugFrame, state: Readonly<EngineDebugState>) => void;
  /** Called when events start or end. */
  onEvents: (started: readonly DetectionEvent[], ended: readonly DetectionEvent[]) => void;
}

/** Read access to the running session, for the panel. */
export interface MonitorSource {
  isActive(type: DetectionEventType): boolean;
  environment(): MonitorEnvironment;
}
