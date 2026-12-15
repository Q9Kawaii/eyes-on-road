import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { FleetApi } from './api';

/** A client whose trip_minutes query serves `total` rows and records the ranges asked for. */
function fakeClient(total: number, fail = false): { client: SupabaseClient; ranges: [number, number][]; filters: string[] } {
  const ranges: [number, number][] = [];
  const filters: string[] = [];
  const query = {
    select: () => query,
    eq: (column: string, value: string) => {
      filters.push(`${column}=${value}`);
      return query;
    },
    order: () => query,
    range: (from: number, to: number) => {
      ranges.push([from, to]);
      const rows = Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => ({ trip_id: 't', minute: from + i }));
      return { returns: async () => (fail ? { data: null, error: { message: 'boom' } } : { data: rows, error: null }) };
    },
  };
  return { client: { from: () => query } as unknown as SupabaseClient, ranges, filters };
}

describe('FleetApi.tripMinutes', () => {
  it('reads a trip with more than 1000 rows in pages', async () => {
    const { client, ranges, filters } = fakeClient(2500);
    const result = await new FleetApi(client).tripMinutes('t');
    expect(result.rows).toHaveLength(2500);
    expect(result.rows[2499]?.minute).toBe(2499);
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2880]]);
    expect(filters).toEqual(['trip_id=t', 'trip_id=t', 'trip_id=t']);
  });

  it('returns no rows for a trip without minute history', async () => {
    const { client } = fakeClient(0);
    expect((await new FleetApi(client).tripMinutes('t')).rows).toEqual([]);
  });

  it('fails when the query fails, so the page can say so without losing the trip', async () => {
    const { client } = fakeClient(10, true);
    await expect(new FleetApi(client).tripMinutes('t')).rejects.toThrow('boom');
  });
});
