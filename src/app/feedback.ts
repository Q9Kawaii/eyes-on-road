import { setFalseAlarm } from '../storage/trips';
import type { Outbox } from '../sync/outbox';

/**
 * Flags a stored event as a false alarm and queues the matching update.
 * Returns false when the event is not stored on this device.
 */
export async function flagFalseAlarm(eventId: string, outbox: Outbox | null): Promise<boolean> {
  const event = await setFalseAlarm(eventId);
  if (!event) return false;
  await outbox?.enqueueFalseAlarm(event.id, event.tripId);
  return true;
}
