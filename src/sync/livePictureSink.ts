import type { SupabaseClient } from '@supabase/supabase-js';
import type { LivePictureRow, LivePictureSink } from '../app/livePictures';
import type { KeepaliveWriter } from './keepalive';

/** One row per driver, replaced by every picture. Row level security allows it only while staff have switched live pictures on. */
export function createLivePictureSink(client: SupabaseClient, keepalive: KeepaliveWriter | null = null): LivePictureSink {
  return {
    async upsert(row: LivePictureRow) {
      try {
        const { error } = await client.from('live_pictures').upsert(row, { onConflict: 'driver_id' });
        return error === null;
      } catch {
        return false;
      }
    },
    async remove(driverId: string) {
      try {
        const { error } = await client.from('live_pictures').delete().eq('driver_id', driverId);
        return error === null;
      } catch {
        return false;
      }
    },
    ...(keepalive ? { removeKeepalive: (driverId: string) => keepalive.remove('live_pictures', 'driver_id', driverId) } : {}),
  };
}
