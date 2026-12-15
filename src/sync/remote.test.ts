import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { createSupabaseSink } from './remote';
import type { MinuteRow } from './rows';

describe('createSupabaseSink', () => {
  it('writes minutes with an upsert that skips existing rows, since the table cannot be updated', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });
    const sink = createSupabaseSink({ from } as unknown as SupabaseClient);
    const row: MinuteRow = { trip_id: 't', minute: 0, company_id: 'c', driver_id: 'd', at: '2026-01-01T00:00:00.000Z', fatigue: 1, trip_fatigue: 2, perclos: null, blink_rate: null, yawns: 0, drowsy_events: 0, face_share: 1 };
    expect(await sink.upsertMinutes([row])).toBeNull();
    expect(from).toHaveBeenCalledWith('trip_minutes');
    expect(upsert).toHaveBeenCalledWith([row], { onConflict: 'trip_id,minute', ignoreDuplicates: true });
  });

  it('returns the error code so the outbox can classify it', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: { code: '23503', message: 'foreign key' } });
    const sink = createSupabaseSink({ from: () => ({ upsert }) } as unknown as SupabaseClient);
    expect(await sink.upsertMinutes([])).toEqual({ code: '23503', message: 'foreign key' });
  });
});
