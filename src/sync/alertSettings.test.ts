import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { AlertSettingsApi } from './alertSettings';

function fakeClient(result: { data: unknown; error: { message: string } | null }) {
  const upsert = vi.fn(async () => ({ error: result.error }));
  const maybeSingle = vi.fn(async () => result);
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select, upsert }));
  return { client: { from } as unknown as SupabaseClient, upsert, eq };
}

describe('AlertSettingsApi', () => {
  it('returns the defaults when the driver has no row', async () => {
    const { client, eq } = fakeClient({ data: null, error: null });
    const result = await new AlertSettingsApi(client).load('d1');
    expect(eq).toHaveBeenCalledWith('driver_id', 'd1');
    expect(result).toEqual({
      settings: { sensitivity: 'medium', voiceEnabled: true, volume: 0.8, vibrationEnabled: true, livePictures: false },
      explicit: false,
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('maps an existing row', async () => {
    const row = { driver_id: 'd1', sensitivity: 'high', voice_enabled: false, volume: 0.4, vibration_enabled: true, updated_at: '2026-03-01T10:00:00Z', updated_by: 'u1' };
    const { client } = fakeClient({ data: row, error: null });
    const result = await new AlertSettingsApi(client).load('d1');
    expect(result.settings).toEqual({ sensitivity: 'high', voiceEnabled: false, volume: 0.4, vibrationEnabled: true, livePictures: false });
    expect(result).toMatchObject({ explicit: true, updatedAt: '2026-03-01T10:00:00Z', updatedBy: 'u1' });
  });

  it('rejects on a failed read so a cached value can be kept', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'offline' } });
    await expect(new AlertSettingsApi(client).load('d1')).rejects.toThrow('offline');
  });

  it('upserts with the author set', async () => {
    const { client, upsert } = fakeClient({ data: null, error: null });
    const saved = await new AlertSettingsApi(client).save('d1', { sensitivity: 'low', voiceEnabled: true, volume: 0.6, vibrationEnabled: false, livePictures: false }, 'staff');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ driver_id: 'd1', sensitivity: 'low', volume: 0.6, updated_by: 'staff' }), { onConflict: 'driver_id' });
    expect(saved.updatedBy).toBe('staff');
  });
});
