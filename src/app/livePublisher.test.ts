import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveStatusRow, LiveStatusSink } from '../sync/liveStatusSink';
import type { LiveState } from '../shared/liveStatus';
import { LivePublisher, type LivePublisherOptions } from './livePublisher';

function setup(overrides: Partial<LivePublisherOptions> = {}, result: () => Promise<boolean> = () => Promise.resolve(true)) {
  const rows: LiveStatusRow[] = [];
  const results: boolean[] = [];
  const sink: LiveStatusSink = {
    upsert: (row) => {
      rows.push(row);
      return result();
    },
  };
  let state: LiveState = 'driving';
  const publisher = new LivePublisher({
    sink,
    identity: () => ({ driverId: 'driver-1', companyId: 'company-1' }),
    tripId: 'trip-1',
    startedAt: '2026-01-01T00:00:00.000Z',
    readings: () => ({ fatigue: 12 }),
    state: () => state,
    isOnline: () => true,
    onResult: (ok) => results.push(ok),
    ...overrides,
  });
  return { publisher, rows, results, setState: (s: LiveState) => (state = s) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:10.000Z'));
});
afterEach(() => vi.useRealTimers());

describe('LivePublisher', () => {
  it('writes at once and then every two seconds', async () => {
    const { publisher, rows } = setup();
    publisher.start();
    expect(rows).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      driver_id: 'driver-1',
      company_id: 'company-1',
      trip_id: 'trip-1',
      state: 'driving',
      started_at: '2026-01-01T00:00:00.000Z',
      readings: { fatigue: 12 },
    });
    expect(rows[1]?.updated_at).toBe('2026-01-01T00:00:12.000Z');
    publisher.stop();
  });

  it('follows the session state', async () => {
    const { publisher, rows, setState } = setup();
    publisher.start();
    setState('calibrating');
    await vi.advanceTimersByTimeAsync(2000);
    expect(rows.map((r) => r.state)).toEqual(['driving', 'calibrating']);
    publisher.stop();
  });

  it('marks the session ended on stop and then stays quiet', async () => {
    const { publisher, rows } = setup();
    publisher.start();
    await publisher.stop();
    expect(rows.at(-1)?.state).toBe('ended');
    const count = rows.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rows).toHaveLength(count);
  });

  it('skips a tick while the previous write is still pending', async () => {
    let release: (ok: boolean) => void = () => undefined;
    const { publisher, rows } = setup({}, () => new Promise<boolean>((resolve) => (release = resolve)));
    publisher.start();
    await vi.advanceTimersByTimeAsync(4000);
    expect(rows).toHaveLength(1);
    release(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(rows).toHaveLength(2);
    publisher.stop();
  });

  it('counts a write that takes too long as a failure and moves on', async () => {
    const { publisher, rows, results } = setup({ timeoutMs: 3000 }, () => new Promise<boolean>(() => undefined));
    publisher.start();
    await vi.advanceTimersByTimeAsync(3100);
    expect(results).toEqual([false]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(rows.length).toBeGreaterThan(1);
    publisher.stop();
  });

  it('drops a failed update without retrying it and reports the outcome', async () => {
    let ok = false;
    const { publisher, rows, results } = setup({}, () => Promise.resolve(ok));
    publisher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(results).toEqual([false]);
    ok = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(rows).toHaveLength(2);
    expect(results).toEqual([false, true]);
    publisher.stop();
  });

  it('survives a sink that throws', async () => {
    const { publisher, results } = setup({}, () => Promise.reject(new Error('network')));
    publisher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(results).toEqual([false]);
    publisher.stop();
  });

  it('sends nothing while offline or signed out', async () => {
    let online = false;
    let signedIn = true;
    const { publisher, rows, results } = setup({
      isOnline: () => online,
      identity: () => (signedIn ? { driverId: 'd', companyId: 'c' } : null),
    });
    publisher.start();
    await vi.advanceTimersByTimeAsync(4000);
    online = true;
    signedIn = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(rows).toHaveLength(0);
    expect(results).toHaveLength(0);
    signedIn = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(rows).toHaveLength(1);
    publisher.stop();
  });

  it('keeps the five newest events, newest first', () => {
    const { publisher } = setup();
    for (let i = 0; i < 7; i += 1) publisher.noteEvent({ type: 'YAWN', level: 0, at: `2026-01-01T00:00:0${i}.000Z` });
    expect(publisher.events).toHaveLength(5);
    expect(publisher.events[0]?.at).toBe('2026-01-01T00:00:06.000Z');
    publisher.noteEvent({ type: 'YAWN', level: 0, at: '2026-01-01T00:00:06.000Z' });
    expect(publisher.events).toHaveLength(5);
  });

  describe('sendNow', () => {
    it('writes the given state at once, even while a write is pending', async () => {
      const { publisher, rows } = setup({}, () => new Promise<boolean>(() => undefined));
      publisher.start();
      void publisher.sendNow('background');
      await vi.advanceTimersByTimeAsync(0);
      expect(rows.map((r) => r.state)).toEqual(['driving', 'background']);
      publisher.stop();
    });

    it('uses the keepalive write when the sink has one, and falls back to a normal write when it declines', async () => {
      const kept: LiveStatusRow[] = [];
      let accept = true;
      const rows: LiveStatusRow[] = [];
      const { publisher } = setup({
        sink: {
          upsert: (row) => {
            rows.push(row);
            return Promise.resolve(true);
          },
          keepalive: (row) => {
            if (accept) kept.push(row);
            return accept;
          },
        },
      });
      await publisher.sendNow('closed', true);
      expect(kept.map((r) => r.state)).toEqual(['closed']);
      expect(rows).toHaveLength(0);
      accept = false;
      await publisher.sendNow('closed', true);
      expect(rows.map((r) => r.state)).toEqual(['closed']);
    });

    it('does nothing once the publisher has stopped', async () => {
      const { publisher, rows } = setup();
      await publisher.stop();
      const count = rows.length;
      await publisher.sendNow('background', true);
      expect(rows).toHaveLength(count);
    });
  });
});
