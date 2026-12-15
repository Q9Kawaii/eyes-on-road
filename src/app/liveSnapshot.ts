import type { BatteryInfo } from '../platform/battery';
import type { DebugFrame, EngineDebugState } from '../detection/debug';
import type { DetectionEventType } from '../detection/types';
import type { MountState } from '../sensors/mount';
import type { MonitorSource } from './monitorFeed';
import { EVENT_TYPES } from '../shared/dbTypes';
import type { FatigueComparison } from '../shared/fatigueTrend';
import { LIVE_READINGS_MAX_BYTES, type LiveEventBrief, type LiveReadings, type StandReading } from '../shared/liveStatus';

export const LIVE_EVENT_COUNT = 5;
/** The sentence is cut to this length to keep the row small. */
export const NOTE_MAX_LENGTH = 100;

export interface SnapshotInput {
  s: Readonly<EngineDebugState>;
  /** Eye aspect ratio of the latest frame, or null without a face. */
  ear: number | null;
  fps: number;
  /** A phone was seen by the object detector recently. */
  phoneSeen: boolean;
  /** Types of the events open right now. */
  active: readonly DetectionEventType[];
  /** Stand state, or null when the session does not track it (a webcam). */
  mount: MountState | null;
  battery: BatteryInfo | null;
  speedKmh?: number | null;
  offline?: boolean;
  /** Recent events, newest first. */
  events: readonly LiveEventBrief[];
  /** Past versus present comparison, or null before the trip has a few minutes. */
  comparison?: Pick<FatigueComparison, 'trend' | 'sentence'> | null;
}

const round = (value: number, digits: number): number => {
  const k = 10 ** digits;
  return Math.round(value * k) / k;
};

function standReading(mount: SnapshotInput['mount']): StandReading {
  if (!mount) return 'off';
  return mount.status === 'waiting' ? 'calibrating' : mount.status;
}

/**
 * Compact readout of the detectors for the live view. Pure: the caller supplies every value.
 * Numbers are rounded so the serialized form stays under LIVE_READINGS_MAX_BYTES.
 */
export function buildLiveSnapshot(input: SnapshotInput): LiveReadings {
  const { s, mount, battery } = input;
  return {
    fatigue: Math.round(s.fatigueScore),
    trip: Math.round(s.tripFatigue),
    trend: input.comparison?.trend ?? 'unknown',
    note: (input.comparison?.sentence ?? '').slice(0, NOTE_MAX_LENGTH),
    alerts: [...input.active],
    face: s.faceVisible,
    eyesClosed: s.eyesClosed,
    ear: input.ear === null ? null : round(input.ear, 3),
    earLimit: round(s.earThreshold, 3),
    blink: s.faceVisible ? round(s.blink, 2) : null,
    blinkLimit: round(s.blinkThreshold, 2),
    closedBy: s.closedBy,
    blinkRate: s.blinkRate === null ? null : Math.round(s.blinkRate),
    perclos: round(s.perclos, 3),
    yaw: Math.round(s.yawDelta),
    pitch: Math.round(s.pitchDelta),
    gaze: round(s.gazeDelta, 2),
    lookAway: s.lookingAway,
    lookPhone: s.lookPhone,
    lookScreenOk: s.lookPhoneScreenAvailable,
    gazeDown: round(s.gazeDownDelta, 2),
    phone: input.phoneSeen || s.phoneActive,
    stand: standReading(mount),
    standAngle: mount?.angleDeg == null ? null : Math.round(mount.angleDeg),
    light: s.luminance === null ? null : Math.round(s.luminance),
    lowLight: s.lowLight,
    blocked: s.blocked,
    fps: Math.round(input.fps),
    battery: battery ? Math.round(battery.level * 100) : null,
    charging: battery?.charging ?? false,
    speed: input.speedKmh == null ? null : Math.round(input.speedKmh),
    offline: input.offline ?? false,
    events: input.events.slice(0, LIVE_EVENT_COUNT).map((e) => ({ type: e.type, level: e.level, at: e.at })),
  };
}

/** Serialized size in bytes, to check the row limit. */
export function readingsSize(readings: LiveReadings): number {
  return new TextEncoder().encode(JSON.stringify(readings)).length;
}

export function withinLimit(readings: LiveReadings): boolean {
  return readingsSize(readings) <= LIVE_READINGS_MAX_BYTES;
}

export interface MonitorSnapshotInput {
  source: MonitorSource;
  s: Readonly<EngineDebugState>;
  frame: DebugFrame | null;
  battery: BatteryInfo | null;
  events: readonly LiveEventBrief[];
  comparison?: SnapshotInput['comparison'];
  offline?: boolean;
  speedKmh?: number | null;
}

/** Snapshot of a running session, using the same sources the live monitor reads. */
export function snapshotFromMonitor(input: MonitorSnapshotInput): LiveReadings {
  const { source, frame } = input;
  return buildLiveSnapshot({
    s: input.s,
    ear: frame?.face?.ear ?? null,
    fps: frame?.fps ?? 0,
    phoneSeen: (frame?.phoneScore ?? 0) > 0,
    active: EVENT_TYPES.filter((type) => source.isActive(type)),
    mount: source.environment().mount ?? null,
    battery: input.battery,
    events: input.events,
    comparison: input.comparison ?? null,
    ...(input.offline === undefined ? {} : { offline: input.offline }),
    ...(input.speedKmh === undefined ? {} : { speedKmh: input.speedKmh }),
  });
}
