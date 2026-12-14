import type { SupabaseClient } from '@supabase/supabase-js';
import type { LiveReadings, LiveState } from '../shared/liveStatus';

export interface LiveStatusRow {
  driver_id: string;
  company_id: string;
  trip_id: string | null;
  state: LiveState;
  readings: Partial<LiveReadings>;
  started_at: string | null;
  updated_at: string;
}

/** Writes the driver's live status. Resolves to true when the row was stored; never rejects. */
export interface LiveStatusSink {
  upsert(row: LiveStatusRow): Promise<boolean>;
}

/** One row per driver, replaced on every write. Only detector readouts are sent. */
export function createLiveStatusSink(client: SupabaseClient): LiveStatusSink {
  return {
    async upsert(row) {
      try {
        const { error } = await client.from('live_status').upsert(row, { onConflict: 'driver_id' });
        return error === null;
      } catch {
        return false;
      }
    },
  };
}
