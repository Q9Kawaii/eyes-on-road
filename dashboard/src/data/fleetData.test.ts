import { describe, expect, it, vi } from 'vitest';
import type { RangeData } from './api';
import { FleetData } from './fleetData';

const EMPTY: RangeData = { trips: [], events: [], members: [], truncated: false };

describe('FleetData', () => {
  it('reuses a recent result and reloads after it expires', async () => {
    const loadRange = vi.fn(async () => EMPTY);
    let now = new Date(2026, 2, 10, 15).getTime();
    const data = new FleetData({ loadRange }, () => now, 1000);
    await data.get(7);
    await data.get(7);
    expect(loadRange).toHaveBeenCalledTimes(1);
    now += 1500;
    await data.get(7);
    expect(loadRange).toHaveBeenCalledTimes(2);
  });

  it('starts the range at the beginning of the first day', async () => {
    const loadRange = vi.fn(async () => EMPTY);
    const data = new FleetData({ loadRange }, () => new Date(2026, 2, 10, 15).getTime());
    const result = await data.get(7);
    expect(result.since).toEqual(new Date(2026, 2, 4));
    expect(loadRange).toHaveBeenCalledWith(new Date(2026, 2, 4));
  });

  it('keeps ranges apart and forgets failures and invalidated entries', async () => {
    const loadRange = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(EMPTY);
    const data = new FleetData({ loadRange });
    await expect(data.get(30)).rejects.toThrow('offline');
    await data.get(30);
    await data.get(90);
    expect(loadRange).toHaveBeenCalledTimes(3);
    data.invalidate();
    await data.get(30);
    expect(loadRange).toHaveBeenCalledTimes(4);
  });
});
