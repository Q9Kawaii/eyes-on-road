import type { DetectionEvent } from '../detection/types';
import type { TripRecord } from '../storage/db';

export interface SyncContext {
  userId: string;
  companyId: string;
}

export interface TripRow {
  id: string;
  company_id: string;
  driver_id: string;
  started_at: string;
  ended_at: string | null;
  source: string;
  device: string;
  fatigue_score_max: number;
  fatigue_score_avg: number;
  alert_count: number;
  offline_ms: number;
  offline_periods: number;
  started_offline: boolean;
}

export interface EventRow {
  id: string;
  trip_id: string;
  company_id: string;
  driver_id: string;
  type: string;
  level: number;
  started_at: string;
  duration_ms: number;
  metrics: Record<string, number | string>;
}

const MAX_DEVICE_LENGTH = 200;

function clampScore(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Summary statistics only: no video or image data is part of any row. */
export function toTripRow(trip: TripRecord, context: SyncContext): TripRow {
  return {
    id: trip.id,
    company_id: context.companyId,
    driver_id: context.userId,
    started_at: trip.startedAt,
    ended_at: trip.endedAt,
    source: trip.source,
    device: trip.device.slice(0, MAX_DEVICE_LENGTH),
    fatigue_score_max: clampScore(trip.fatigueMax),
    fatigue_score_avg: clampScore(trip.fatigueAvg),
    alert_count: Math.max(0, Math.round(trip.alertCount)),
    offline_ms: Math.max(0, Math.round(trip.offlineMs ?? 0)),
    offline_periods: Math.max(0, Math.round(trip.offlinePeriods ?? 0)),
    started_offline: trip.startedOffline ?? false,
  };
}

export function toEventRow(event: DetectionEvent, context: SyncContext): EventRow {
  return {
    id: event.id,
    trip_id: event.tripId,
    company_id: context.companyId,
    driver_id: context.userId,
    type: event.type,
    level: event.level,
    started_at: event.startedAt,
    duration_ms: Math.max(0, Math.round(event.durationMs)),
    metrics: event.metrics,
  };
}
