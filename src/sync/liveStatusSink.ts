import type { SupabaseClient } from '@supabase/supabase-js';
import type { LiveReadings, LiveState } from '../shared/liveStatus';
import type { KeepaliveWriter } from './keepalive';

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
  /**
   * Starts a write that is allowed to finish after the page is hidden or closed. Returns false when it could not
   * be started, for example without a known access token. Absent where the sink cannot do this.
   */
  keepalive?(row: LiveStatusRow): boolean;
}

/** One row per driver, replaced on every write. Only detector readouts are sent. */
export function createLiveStatusSink(client: SupabaseClient, keepalive: KeepaliveWriter | null = null): LiveStatusSink {
  return {
    ...(keepalive ? { keepalive: (row: LiveStatusRow) => keepalive.upsert('live_status', 'driver_id', row) } : {}),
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
