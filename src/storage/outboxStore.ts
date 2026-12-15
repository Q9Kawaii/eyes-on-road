import type { OutboxStorage } from '../sync/outbox';
import { getDb } from './db';
import { listUnsentMinutes, markMinutesSent } from './minutes';

/** IndexedDB backed storage for the sync outbox. */
export function createOutboxStorage(): OutboxStorage {
  return {
    async list() {
      return (await getDb()).getAllFromIndex('outbox', 'by-createdAt');
    },
    async get(key) {
      return (await getDb()).get('outbox', key);
    },
    async put(item) {
      await (await getDb()).put('outbox', item);
    },
    async remove(key) {
      await (await getDb()).delete('outbox', key);
    },
    async getTrip(id) {
      return (await getDb()).get('trips', id);
    },
    async getEvent(id) {
      return (await getDb()).get('events', id);
    },
    listUnsentMinutes,
    markMinutesSent,
  };
}
