import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbLiveStatus } from '../../../src/shared/liveStatus';
import { LiveFeed, mergeRow, type LiveChange, type LiveSource, type RealtimeState } from './liveFeed';

const row = (driver: string, at: number, state: DbLiveStatus['state'] = 'driving'): DbLiveStatus => ({
  driver_id: driver,
  company_id: 'c1',
  trip_id: null,
  state,
  readings: { fatigue: at },
  started_at: null,
  updated_at: new Date(at).toISOString(),
});

function fakeSource(initial: DbLiveStatus[] = []) {
  let rows = initial;
  let fail = false;
  let push: (change: LiveChange) => void = () => undefined;
  let setState: (state: RealtimeState) => void = () => undefined;
  const stopped = vi.fn();
  const fetch = vi.fn(async () => {
    if (fail) throw new Error('offline');
    return rows;
  });
  const source: LiveSource = {
    fetch,
    subscribe: (onChange, onState) => {
      push = onChange;
      setState = onState;
      return stopped;
    },
  };
  return {
    source,
    fetch,
    stopped,
    setRows: (next: DbLiveStatus[]) => (rows = next),
    setFail: (next: boolean) => (fail = next),
    push: (change: LiveChange) => push(change),
    state: (state: RealtimeState) => setState(state),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('mergeRow', () => {
  it('keeps the newer row for a driver', () => {
    const map = new Map<string, DbLiveStatus>();
    expect(mergeRow(map, row('a', 2000))).toBe(true);
    expect(mergeRow(map, row('a', 1000))).toBe(false);
    expect(map.get('a')?.readings.fatigue).toBe(2000);
    expect(mergeRow(map, row('a', 3000))).toBe(true);
    expect(map.get('a')?.readings.fatigue).toBe(3000);
  });
});

describe('LiveFeed', () => {
  it('loads rows at start and polls every five seconds', async () => {
    const s = fakeSource([row('a', 1000)]);
    const feed = new LiveFeed(s.source);
    const changes = vi.fn();
    feed.onChange(changes);
    feed.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.ready).toBe(true);
    expect(feed.rows.map((r) => r.driver_id)).toEqual(['a']);
    s.setRows([row('a', 6000), row('b', 6000)]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.fetch).toHaveBeenCalledTimes(2);
    expect(feed.rows).toHaveLength(2);
    expect(changes).toHaveBeenCalled();
    feed.dispose();
  });

  it('applies realtime changes at once and removes deleted rows', async () => {
    const s = fakeSource();
    const feed = new LiveFeed(s.source);
    feed.start();
    await vi.advanceTimersByTimeAsync(0);
    s.push({ kind: 'upsert', row: row('a', 1000) });
    expect(feed.get('a')).toBeDefined();
    s.push({ kind: 'delete', driverId: 'a' });
    expect(feed.get('a')).toBeUndefined();
    feed.dispose();
  });

  it('does not let an older poll result overwrite a newer realtime row', async () => {
    const s = fakeSource([row('a', 1000)]);
    const feed = new LiveFeed(s.source);
    feed.start();
    s.push({ kind: 'upsert', row: row('a', 9000) });
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.get('a')?.readings.fatigue).toBe(9000);
    feed.dispose();
  });

  it('keeps polling after a failure and clears the error when a read succeeds', async () => {
    const s = fakeSource([row('a', 1000)]);
    s.setFail(true);
    const feed = new LiveFeed(s.source);
    feed.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.error).toBe('offline');
    expect(feed.ready).toBe(true);
    s.setFail(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(feed.error).toBeNull();
    expect(feed.rows).toHaveLength(1);
    feed.dispose();
  });

  it('reports the realtime state', async () => {
    const s = fakeSource();
    const feed = new LiveFeed(s.source);
    feed.start();
    expect(feed.realtimeState).toBe('connecting');
    s.state('live');
    expect(feed.realtimeState).toBe('live');
    s.state('unavailable');
    expect(feed.realtimeState).toBe('unavailable');
    feed.dispose();
  });

  it('releases the channel and the timer on dispose', async () => {
    const s = fakeSource([row('a', 1000)]);
    const feed = new LiveFeed(s.source);
    const changes = vi.fn();
    feed.onChange(changes);
    feed.start();
    await vi.advanceTimersByTimeAsync(0);
    feed.dispose();
    expect(s.stopped).toHaveBeenCalledTimes(1);
    changes.mockClear();
    s.push({ kind: 'upsert', row: row('b', 2000) });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s.fetch).toHaveBeenCalledTimes(1);
    expect(changes).not.toHaveBeenCalled();
  });
});
