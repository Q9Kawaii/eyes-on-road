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
  /** Time without a connection during the trip, in stretches of at least 10 s. */
  offline_ms: number;
  offline_periods: number;
  started_offline: boolean;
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
  metrics: Record<string, number | string>;
  false_alarm: boolean;
  created_at: string;
}

/** Row of public.trip_minutes: one summary per minute of a trip. */
export interface DbTripMinute {
  trip_id: string;
  /** Whole minutes since the trip started. */
  minute: number;
  at: string;
  fatigue: number;
  trip_fatigue: number;
  perclos: number | null;
  blink_rate: number | null;
  yawns: number;
  drowsy_events: number;
  face_share: number;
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
  'DEVICE_REMOVED',
  'LOOKING_AT_PHONE',
  'OFFLINE',
  'PHONE_CALL',
  'APP_CLOSED',
  'MONITORING_PAUSED',
  'APP_UNFOCUSED',
];

/** Alert settings a company's staff set for one driver. No row means the defaults apply. */
export interface DbDriverAlertSettings {
  driver_id: string;
  sensitivity: 'low' | 'medium' | 'high';
  voice_enabled: boolean;
  volume: number;
  vibration_enabled: boolean;
  /** Staff allow low-quality live pictures of this driver on the dashboard. Off by default. */
  live_pictures: boolean;
  updated_at: string;
  updated_by: string | null;
}

/** Row of public.live_pictures: the latest low-quality picture of a driver on a trip, when staff allow it. */
export interface DbLivePicture {
  driver_id: string;
  company_id: string;
  trip_id: string | null;
  /** JPEG data URL, about 160 x 120 pixels. */
  image: string;
  taken_at: string;
}
