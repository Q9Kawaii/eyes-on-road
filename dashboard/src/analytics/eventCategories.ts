import type { DetectionEventType } from '../../../src/detection/types';
import { eventLabel } from '../../../src/ui/dom';

export type CategoryId = 'drowsiness' | 'distraction' | 'phoneApp' | 'connection' | 'camera';
export type MarkShape = 'circle' | 'diamond' | 'square' | 'triangle' | 'cross';

export interface EventCategory {
  id: CategoryId;
  label: string;
  /** Mark drawn on charts and chips, so a category is never told apart by colour alone. */
  shape: MarkShape;
  types: readonly DetectionEventType[];
}

/** Event types grouped the way the dashboard filters them. Every type belongs to exactly one category. */
export const CATEGORIES: readonly EventCategory[] = [
  { id: 'drowsiness', label: 'Drowsiness', shape: 'circle', types: ['EYES_CLOSED', 'MICROSLEEP', 'FATIGUE', 'YAWN', 'HEAD_NOD'] },
  { id: 'distraction', label: 'Distraction', shape: 'diamond', types: ['LOOK_AWAY', 'PHONE_USE', 'LOOKING_AT_PHONE', 'PHONE_CALL'] },
  { id: 'phoneApp', label: 'Phone and app', shape: 'square', types: ['MONITORING_PAUSED', 'TAMPER_APP_HIDDEN', 'APP_UNFOCUSED', 'APP_CLOSED', 'DEVICE_REMOVED', 'CAMERA_LOST'] },
  { id: 'connection', label: 'Connection', shape: 'triangle', types: ['OFFLINE'] },
  { id: 'camera', label: 'Camera conditions', shape: 'cross', types: ['NO_FACE', 'CAMERA_BLOCKED', 'LOW_LIGHT'] },
];

/** All types in display order: category by category. */
export const TYPE_ORDER: readonly DetectionEventType[] = CATEGORIES.flatMap((c) => c.types);

const BY_TYPE = new Map<string, EventCategory>(CATEGORIES.flatMap((c) => c.types.map((t) => [t, c] as const)));

export function categoryOf(type: string): EventCategory | undefined {
  return BY_TYPE.get(type);
}

/**
 * Event types that cover a stretch of time worth showing as a bar. The shared label map in src/ui/dom.ts
 * does not know the newest types, so the dashboard keeps its own labels for them.
 */
export const DURATION_TYPES: ReadonlySet<string> = new Set(['MONITORING_PAUSED', 'TAMPER_APP_HIDDEN', 'APP_UNFOCUSED', 'OFFLINE', 'DEVICE_REMOVED', 'PHONE_CALL', 'CAMERA_LOST', 'APP_CLOSED']);

const EXTRA_LABELS: Record<string, string> = {
  PHONE_CALL: 'Possible phone call',
  APP_CLOSED: 'App closed',
  OFFLINE: 'Offline',
};

/** Readable name of an event type, with a fallback for types the driver app's label map lacks. */
export function labelOf(type: string): string {
  return EXTRA_LABELS[type] ?? eventLabel(type);
}
