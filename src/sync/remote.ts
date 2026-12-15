import type { SupabaseClient } from '@supabase/supabase-js';
import { EVENT_NOT_FOUND, type RemoteError, type RemoteSink } from './outbox';

function toRemoteError(error: { code?: string; message: string } | null): RemoteError | null {
  if (!error) return null;
  return error.code ? { code: error.code, message: error.message } : { message: error.message };
}

/** Sends outbox rows to the Supabase tables. Only structured rows are sent. */
export function createSupabaseSink(client: SupabaseClient): RemoteSink {
  return {
    async upsertTrip(row) {
      const { error } = await client.from('trips').upsert(row, { onConflict: 'id' });
      return toRemoteError(error);
    },
    async insertEvent(row) {
      const { error } = await client.from('events').insert(row);
      return toRemoteError(error);
    },
    async upsertMinutes(rows) {
      // Minutes are written once and the table has no update privilege, so rows already there are skipped.
      const { error } = await client.from('trip_minutes').upsert(rows, { onConflict: 'trip_id,minute', ignoreDuplicates: true });
      return toRemoteError(error);
    },
    async markFalseAlarm(eventId) {
      const { data, error } = await client.from('events').update({ false_alarm: true }).eq('id', eventId).select('id');
      if (error) return toRemoteError(error);
      // Row level security hides rows the caller may not update, so no row means the event is not on the server yet.
      return data.length === 0 ? { code: EVENT_NOT_FOUND, message: 'The event is not on the server yet.' } : null;
    },
  };
}
