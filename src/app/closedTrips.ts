import type { DetectionEvent } from '../detection/types';
import type { TripRecord } from '../storage/db';

/**
 * The event for a trip that was found open at the next start, meaning the app was closed or killed mid-trip.
 * It sits at the last heartbeat, which is where `closeOpenTrips` ends the trip, and its duration is unknown (0).
 */
export function appClosedEvent(trip: TripRecord, id: string = crypto.randomUUID()): DetectionEvent {
  return {
    id,
    tripId: trip.id,
    type: 'APP_CLOSED',
    level: 1,
    startedAt: trip.endedAt ?? trip.startedAt,
    durationMs: 0,
    metrics: {},
  };
}

/** The trip with the closed event counted among its alerts. */
export function countAppClosed(trip: TripRecord): TripRecord {
  return {
    ...trip,
    alertCount: trip.alertCount + 1,
    alertsByType: { ...trip.alertsByType, APP_CLOSED: (trip.alertsByType.APP_CLOSED ?? 0) + 1 },
  };
}
