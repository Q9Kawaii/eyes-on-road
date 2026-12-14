import type { SupabaseClient } from '@supabase/supabase-js';
import type { DbLiveStatus } from '../../../src/shared/liveStatus';
import type { LiveChange, LiveSource, RealtimeState } from './liveFeed';

const COLUMNS = 'driver_id, company_id, trip_id, state, readings, started_at, updated_at';
const MAX_ROWS = 500;

/**
 * Live status rows of one company. Reads and the Realtime channel both go through the signed-in user's session,
 * so row level security decides which rows arrive.
 */
export function createLiveSource(client: SupabaseClient, companyId: () => string | null): LiveSource {
  return {
    async fetch() {
      const company = companyId();
      let query = client.from('live_status').select(COLUMNS).order('updated_at', { ascending: false }).limit(MAX_ROWS);
      if (company) query = query.eq('company_id', company);
      const { data, error } = await query.returns<DbLiveStatus[]>();
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    subscribe(onChange, onState) {
      const company = companyId();
      const channel = client
        .channel(`live-status-${company ?? 'all'}-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'live_status', ...(company ? { filter: `company_id=eq.${company}` } : {}) },
          (payload) => {
            const change = toChange(payload.eventType, payload.new, payload.old);
            if (change) onChange(change);
          },
        )
        .subscribe((status) => onState(toState(status)));
      return () => {
        void client.removeChannel(channel);
      };
    },
  };
}

function toState(status: string): RealtimeState {
  if (status === 'SUBSCRIBED') return 'live';
  if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') return 'unavailable';
  return 'connecting';
}

function toChange(eventType: string, row: unknown, old: unknown): LiveChange | null {
  if (eventType === 'DELETE') {
    const id = (old as { driver_id?: unknown } | null)?.driver_id;
    return typeof id === 'string' ? { kind: 'delete', driverId: id } : null;
  }
  const next = row as Partial<DbLiveStatus> | null;
  return next && typeof next.driver_id === 'string' && typeof next.updated_at === 'string' ? { kind: 'upsert', row: next as DbLiveStatus } : null;
}
