import type { DetectionEventType } from '../detection/types';

export type Role = 'admin' | 'manager' | 'driver';

/** Row shapes of the Supabase tables, as returned by queries. */
export interface DbCompany {
  id: string;
  name: string;
  invite_code: string;
  active: boolean;
  created_at: string;
}

export interface DbProfile {
  id: string;
  company_id: string | null;
  role: Role;
  full_name: string | null;
  driver_code: string | null;
  active: boolean;
  email: string | null;
  created_at: string;
}

export interface DbTrip {
  id: string;
  company_id: string;
  driver_id: string;
  started_at: string;
  ended_at: string | null;
  source: 'phone' | 'webcam';
  device: string | null;
  distance_km: number | null;
  fatigue_score_max: number | null;
  fatigue_score_avg: number | null;
  alert_count: number;
  created_at: string;
}

export interface DbEvent {
  id: string;
  trip_id: string;
  company_id: string;
  driver_id: string;
  type: DetectionEventType;
  level: number;
  started_at: string;
  duration_ms: number;
  metrics: Record<string, number>;
  false_alarm: boolean;
  created_at: string;
}

export const EVENT_TYPES: readonly DetectionEventType[] = [
  'EYES_CLOSED',
  'MICROSLEEP',
  'FATIGUE',
  'YAWN',
  'HEAD_NOD',
  'LOOK_AWAY',
  'PHONE_USE',
  'NO_FACE',
  'CAMERA_BLOCKED',
  'LOW_LIGHT',
  'TAMPER_APP_HIDDEN',
  'CAMERA_LOST',
];
