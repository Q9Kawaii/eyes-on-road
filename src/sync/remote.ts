import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteError, RemoteSink } from './outbox';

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
  };
}
