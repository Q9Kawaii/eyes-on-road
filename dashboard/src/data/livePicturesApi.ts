import type { SupabaseClient } from '@supabase/supabase-js';
import type { DbLivePicture } from '../../../src/shared/dbTypes';
import type { RealtimeState } from './liveFeed';
import type { PictureChange, PictureSource } from './livePictures';

const COLUMNS = 'driver_id, company_id, trip_id, image, taken_at';
const MAX_ROWS = 200;

/** Latest pictures of one company. Reads and Realtime go through the signed-in session, so row level security applies. */
export function createPictureSource(client: SupabaseClient, companyId: () => string | null): PictureSource {
  return {
    async fetch() {
      const company = companyId();
      let query = client.from('live_pictures').select(COLUMNS).order('taken_at', { ascending: false }).limit(MAX_ROWS);
      if (company) query = query.eq('company_id', company);
      const { data, error } = await query.returns<DbLivePicture[]>();
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    subscribe(onChange, onState) {
      const company = companyId();
      const channel = client
        .channel(`live-pictures-${company ?? 'all'}-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'live_pictures', ...(company ? { filter: `company_id=eq.${company}` } : {}) },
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

function toChange(eventType: string, row: unknown, old: unknown): PictureChange | null {
  if (eventType === 'DELETE') {
    const id = (old as { driver_id?: unknown } | null)?.driver_id;
    return typeof id === 'string' ? { kind: 'delete', driverId: id } : null;
  }
  const next = row as Partial<DbLivePicture> | null;
  return next && typeof next.driver_id === 'string' && typeof next.taken_at === 'string' && typeof next.image === 'string' ? { kind: 'upsert', row: next as DbLivePicture } : null;
}
