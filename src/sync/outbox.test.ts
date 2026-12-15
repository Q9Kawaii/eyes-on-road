import { describe, expect, it, vi } from 'vitest';
import type { DetectionEvent } from '../detection/types';
import type { OutboxItem, StoredMinute, TripRecord } from '../storage/db';
import {
  backoffDelay,
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  classify,
  EVENT_NOT_FOUND,
  MAX_MINUTES_ATTEMPTS,
  MINUTES_BATCH,
  MAX_FEEDBACK_ATTEMPTS,
  Outbox,
  type OutboxStorage,
  type RemoteError,
  type RemoteSink,
} from './outbox';
import type { EventRow, MinuteRow, TripRow } from './rows';

const CONTEXT = { userId: 'user-1', companyId: 'company-1' };

function tripRecord(id: string, endedAt: string | null = null): TripRecord {
  return {
    id,
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt,
    source: 'phone',
    device: 'Test device',
    durationMs: 1000,
    fatigueMax: 40,
    fatigueAvg: 20.4,
    alertCount: 2,
    alertsByType: {},
  };
}

function eventRecord(id: string, tripId: string): DetectionEvent {
  return { id, tripId, type: 'YAWN', level: 1, startedAt: '2026-01-01T00:00:05.000Z', durationMs: 1600.4, metrics: { mar: 0.7 } };
}

class MemoryStorage implements OutboxStorage {
  items = new Map<string, OutboxItem>();
  trips = new Map<string, TripRecord>();
  events = new Map<string, DetectionEvent>();
  minutes: StoredMinute[] = [];
  async list() {
    return [...this.items.values()].sort((a, b) => a.createdAt - b.createdAt);
  }
  async get(key: string) {
    return this.items.get(key);
  }
  async put(item: OutboxItem) {
    this.items.set(item.key, item);
  }
  async remove(key: string) {
    this.items.delete(key);
  }
  async getTrip(id: string) {
    return this.trips.get(id);
  }
  async getEvent(id: string) {
    return this.events.get(id);
  }
  async listUnsentMinutes(tripId: string) {
    return this.minutes.filter((m) => m.tripId === tripId && !m.sent).sort((a, b) => a.minute - b.minute);
  }
  async markMinutesSent(tripId: string, minutes: readonly number[]) {
    for (const m of this.minutes) if (m.tripId === tripId && minutes.includes(m.minute)) m.sent = true;
  }
}

function minuteRecord(tripId: string, minute: number, driverId = CONTEXT.userId): StoredMinute {
  return { tripId, minute, driverId, at: '2026-01-01T00:00:00.000Z', fatigue: 20, tripFatigue: 30, perclos: 0.1, blinkRate: null, yawns: 0, drowsyEvents: 0, faceShare: 1 };
}

class FakeSink implements RemoteSink {
  tripCalls: TripRow[] = [];
  eventCalls: EventRow[] = [];
  tripError: RemoteError | null = null;
  eventError: RemoteError | null = null;
  feedbackError: RemoteError | null = null;
  feedbackCalls: string[] = [];
  minuteCalls: MinuteRow[][] = [];
  minuteError: RemoteError | null = null;
  /** Runs while a minutes request is in flight. */
  onMinutes: (() => Promise<void>) | null = null;
  order: string[] = [];
  async upsertTrip(row: TripRow) {
    this.order.push(`trip:${row.id}`);
    this.tripCalls.push(row);
    return this.tripError;
  }
  async insertEvent(row: EventRow) {
    this.order.push(`event:${row.id}`);
    this.eventCalls.push(row);
    return this.eventError;
  }
  async upsertMinutes(rows: MinuteRow[]) {
    this.order.push(`minutes:${rows[0]?.trip_id}`);
    this.minuteCalls.push(rows);
    await this.onMinutes?.();
    return this.minuteError;
  }
  async markFalseAlarm(eventId: string) {
    this.order.push(`feedback:${eventId}`);
    this.feedbackCalls.push(eventId);
    return this.feedbackError;
  }
}

function setup(overrides: { context?: typeof CONTEXT | null; online?: boolean; flushOnEnqueue?: boolean } = {}) {
  const storage = new MemoryStorage();
  const sink = new FakeSink();
  const state = { now: 1_000_000, online: overrides.online ?? true, context: overrides.context === undefined ? CONTEXT : overrides.context };
  const outbox = new Outbox({
    storage,
    sink,
    context: () => state.context,
    isOnline: () => state.online,
    now: () => state.now,
    random: () => 0.5,
    autoSchedule: false,
    flushOnEnqueue: overrides.flushOnEnqueue ?? false,
  });
  return { storage, sink, state, outbox };
}

describe('classify', () => {
  it('treats a duplicate key as success', () => {
    expect(classify(null)).toBe('success');
    expect(classify({ code: '23505', message: 'duplicate key value' })).toBe('success');
  });

  it('retries network and policy failures and drops malformed rows', () => {
    expect(classify({ message: 'Failed to fetch' })).toBe('retry');
    expect(classify({ code: '42501', message: 'row-level security' })).toBe('retry');
    expect(classify({ code: '23503', message: 'foreign key' })).toBe('retry');
    expect(classify({ code: '23514', message: 'check violation' })).toBe('drop');
  });
});

describe('backoffDelay', () => {
  it('grows exponentially with jitter between half and full', () => {
    expect(backoffDelay(1, 0)).toBe(BACKOFF_BASE_MS / 2);
    expect(backoffDelay(1, 1)).toBe(BACKOFF_BASE_MS);
    expect(backoffDelay(2, 1)).toBe(BACKOFF_BASE_MS * 2);
    expect(backoffDelay(3, 1)).toBe(BACKOFF_BASE_MS * 4);
  });

  it('is capped', () => {
    expect(backoffDelay(30, 1)).toBe(BACKOFF_MAX_MS);
    expect(backoffDelay(30, 0)).toBe(BACKOFF_MAX_MS / 2);
  });
});

describe('Outbox', () => {
  it('sends the trip before its events regardless of enqueue order', async () => {
    const { storage, sink, outbox, state } = setup({ context: null });
    storage.trips.set('t1', tripRecord('t1'));
    const event = eventRecord('e1', 't1');
    storage.events.set('e1', event);
    await outbox.enqueueEvent(event);
    state.now += 1;
    await outbox.enqueueTrip('t1');
    state.context = CONTEXT;
    const result = await outbox.flush();
    expect(sink.order).toEqual(['trip:t1', 'event:e1']);
    expect(result).toMatchObject({ sent: 2, pending: 0 });
  });

  it('maps rows with the driver and company from the session', async () => {
    const { storage, sink, outbox } = setup();
    storage.trips.set('t1', tripRecord('t1', '2026-01-01T01:00:00.000Z'));
    storage.events.set('e1', eventRecord('e1', 't1'));
    await outbox.enqueueTrip('t1');
    await outbox.enqueueEvent(eventRecord('e1', 't1'));
    await outbox.flush();
    expect(sink.tripCalls[0]).toMatchObject({
      id: 't1',
      company_id: 'company-1',
      driver_id: 'user-1',
      fatigue_score_avg: 20,
      alert_count: 2,
    });
    expect(sink.eventCalls[0]).toMatchObject({ id: 'e1', trip_id: 't1', duration_ms: 1600, metrics: { mar: 0.7 } });
  });

  it('keeps items while offline or without a company, then sends them', async () => {
    const { storage, sink, outbox, state } = setup({ online: false });
    storage.trips.set('t1', tripRecord('t1'));
    await outbox.enqueueTrip('t1');
    expect((await outbox.flush()).pending).toBe(1);
    state.online = true;
    state.context = null;
    expect((await outbox.flush()).pending).toBe(1);
    expect(sink.order).toEqual([]);
    state.context = CONTEXT;
    expect((await outbox.flush()).pending).toBe(0);
    expect(sink.order).toEqual(['trip:t1']);
  });

  it('removes an item when the server reports a duplicate key', async () => {
    const { storage, sink, outbox } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    sink.tripError = { code: '23505', message: 'duplicate key value violates unique constraint' };
    await outbox.enqueueTrip('t1');
    expect(await outbox.flush()).toMatchObject({ sent: 1, pending: 0 });
  });

  it('backs off after a failure and retries once the delay has passed', async () => {
    const { storage, sink, outbox, state } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    sink.tripError = { message: 'Failed to fetch' };
    await outbox.enqueueTrip('t1');
    const first = await outbox.flush();
    expect(first).toMatchObject({ sent: 0, failed: 1, pending: 1 });
    const queued = storage.items.get('trip:t1');
    expect(queued?.attempts).toBe(1);
    expect(queued?.nextAttemptAt).toBe(state.now + backoffDelay(1, 0.5));

    sink.tripError = null;
    await outbox.flush();
    expect(sink.tripCalls).toHaveLength(1);
    expect(storage.items.size).toBe(1);

    state.now += BACKOFF_BASE_MS * 2;
    await outbox.flush();
    expect(sink.tripCalls).toHaveLength(2);
    expect(storage.items.size).toBe(0);
  });

  it('holds events while their trip is still queued', async () => {
    const { storage, sink, outbox } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    storage.events.set('e1', eventRecord('e1', 't1'));
    sink.tripError = { code: '42501', message: 'new row violates row-level security policy' };
    await outbox.enqueueTrip('t1');
    await outbox.enqueueEvent(eventRecord('e1', 't1'));
    await outbox.flush();
    expect(sink.eventCalls).toHaveLength(0);
    expect(storage.items.has('event:e1')).toBe(true);
  });

  it('discards rows the server will never accept', async () => {
    const { storage, sink, outbox } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    sink.tripError = { code: '23514', message: 'check constraint' };
    await outbox.enqueueTrip('t1');
    expect(await outbox.flush()).toMatchObject({ sent: 0, pending: 0 });
  });

  it('drops queue entries whose local record no longer exists', async () => {
    const { sink, outbox } = setup();
    await outbox.enqueueTrip('missing');
    expect(await outbox.flush()).toMatchObject({ pending: 0 });
    expect(sink.order).toEqual([]);
  });

  it('keeps a trip that was updated while its earlier version was being sent', async () => {
    const { storage, sink, outbox, state } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    await outbox.enqueueTrip('t1');
    const originalSend = sink.upsertTrip.bind(sink);
    let updated = false;
    sink.upsertTrip = vi.fn(async (row: TripRow) => {
      if (!updated) {
        updated = true;
        state.now += 10;
        storage.trips.set('t1', tripRecord('t1', '2026-01-01T01:00:00.000Z'));
        await outbox.enqueueTrip('t1');
      }
      return originalSend(row);
    });
    await outbox.flush();
    await outbox.flush();
    expect(sink.tripCalls.at(-1)?.ended_at).toBe('2026-01-01T01:00:00.000Z');
    expect(storage.items.size).toBe(0);
  });

  it('can be cleared so queued rows never reach another account', async () => {
    const { storage, sink, outbox, state } = setup({ context: null });
    storage.trips.set('t1', tripRecord('t1'));
    await outbox.enqueueTrip('t1');
    await outbox.clear();
    state.context = CONTEXT;
    await outbox.flush();
    expect(sink.order).toEqual([]);
    expect(await outbox.pendingCount()).toBe(0);
  });

  describe('false alarm feedback', () => {
    function flagged(id: string, tripId: string): DetectionEvent {
      return { ...eventRecord(id, tripId), falseAlarm: true };
    }

    it('sends the update after the trip and event rows', async () => {
      const { storage, sink, outbox, state } = setup({ context: null });
      storage.trips.set('t1', tripRecord('t1'));
      storage.events.set('e1', flagged('e1', 't1'));
      await outbox.enqueueFalseAlarm('e1', 't1');
      state.now += 1;
      await outbox.enqueueEvent(flagged('e1', 't1'));
      state.now += 1;
      await outbox.enqueueTrip('t1');
      state.context = CONTEXT;
      const result = await outbox.flush();
      expect(sink.order).toEqual(['trip:t1', 'event:e1', 'feedback:e1']);
      expect(result).toMatchObject({ sent: 3, pending: 0 });
    });

    it('holds the update while the event row is still queued', async () => {
      const { storage, sink, outbox } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.events.set('e1', flagged('e1', 't1'));
      sink.eventError = { code: '42501', message: 'row-level security' };
      await outbox.enqueueTrip('t1');
      await outbox.enqueueEvent(flagged('e1', 't1'));
      await outbox.enqueueFalseAlarm('e1', 't1');
      await outbox.flush();
      expect(sink.feedbackCalls).toEqual([]);
      expect(storage.items.has('feedback:e1')).toBe(true);
    });

    it('sends the update on its own for an event that was already synchronised', async () => {
      const { storage, sink, outbox } = setup();
      storage.events.set('e1', flagged('e1', 't1'));
      await outbox.enqueueFalseAlarm('e1', 't1');
      expect(await outbox.flush()).toMatchObject({ sent: 1, pending: 0 });
      expect(sink.feedbackCalls).toEqual(['e1']);
    });

    it('skips the update when the local event is no longer flagged', async () => {
      const { storage, sink, outbox } = setup();
      storage.events.set('e1', eventRecord('e1', 't1'));
      await outbox.enqueueFalseAlarm('e1', 't1');
      expect(await outbox.flush()).toMatchObject({ pending: 0 });
      expect(sink.feedbackCalls).toEqual([]);
    });

    it('retries while the server does not have the event, then gives up', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.events.set('e1', flagged('e1', 't1'));
      sink.feedbackError = { code: EVENT_NOT_FOUND, message: 'not found' };
      await outbox.enqueueFalseAlarm('e1', 't1');
      for (let attempt = 1; attempt < MAX_FEEDBACK_ATTEMPTS; attempt += 1) {
        await outbox.flush();
        expect(storage.items.has('feedback:e1')).toBe(true);
        state.now += BACKOFF_MAX_MS;
      }
      await outbox.flush();
      expect(storage.items.has('feedback:e1')).toBe(false);
      expect(sink.feedbackCalls).toHaveLength(MAX_FEEDBACK_ATTEMPTS);
    });

    it('keeps the update after a network failure and sends it later', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.events.set('e1', flagged('e1', 't1'));
      sink.feedbackError = { message: 'Failed to fetch' };
      await outbox.enqueueFalseAlarm('e1', 't1');
      expect(await outbox.flush()).toMatchObject({ failed: 1, pending: 1 });
      sink.feedbackError = null;
      state.now += BACKOFF_MAX_MS;
      expect(await outbox.flush()).toMatchObject({ sent: 1, pending: 0 });
    });
  });

  describe('minutes', () => {
    it('sends them after the trip row, as one item per trip', async () => {
      const { storage, sink, outbox, state } = setup({ context: null });
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0), minuteRecord('t1', 1));
      await outbox.enqueueMinutes('t1');
      await outbox.enqueueMinutes('t1');
      state.now += 1;
      await outbox.enqueueTrip('t1');
      expect(await outbox.pendingCount()).toBe(2);
      state.context = CONTEXT;
      expect(await outbox.flush()).toMatchObject({ sent: 2, pending: 0 });
      expect(sink.order).toEqual(['trip:t1', 'minutes:t1']);
      expect(sink.minuteCalls[0]?.map((r) => r.minute)).toEqual([0, 1]);
      expect(sink.minuteCalls[0]?.[0]).toMatchObject({ driver_id: 'user-1', company_id: 'company-1', trip_id: 't1', trip_fatigue: 30 });
    });

    it('holds minutes while the trip row is queued', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0));
      sink.tripError = { message: 'Failed to fetch' };
      await outbox.enqueueTrip('t1');
      state.now += 1;
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      expect(sink.minuteCalls).toHaveLength(0);
    });

    it('works for a trip recorded offline: everything goes out once back online', async () => {
      const { storage, sink, outbox, state } = setup({ online: false });
      storage.trips.set('t1', tripRecord('t1', '2026-01-01T01:00:00.000Z'));
      for (let m = 0; m < 60; m += 1) {
        storage.minutes.push(minuteRecord('t1', m));
        await outbox.enqueueMinutes('t1');
      }
      state.now += 1;
      await outbox.enqueueTrip('t1');
      expect(await outbox.pendingCount()).toBe(2);
      expect(await outbox.flush()).toMatchObject({ sent: 0, pending: 2 });
      state.online = true;
      expect(await outbox.flush()).toMatchObject({ sent: 2, pending: 0 });
      expect(sink.minuteCalls.flat()).toHaveLength(60);
    });

    it('does not send the whole history again, only the minutes not sent yet', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0), minuteRecord('t1', 1));
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      storage.minutes.push(minuteRecord('t1', 2));
      state.now += 1;
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      expect(sink.minuteCalls.map((rows) => rows.map((r) => r.minute))).toEqual([[0, 1], [2]]);
      state.now += 1;
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      expect(sink.minuteCalls).toHaveLength(2);
    });

    it('is safe to repeat: a failed send is retried with the same rows and a duplicate counts as sent', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0));
      sink.minuteError = { message: 'Failed to fetch' };
      await outbox.enqueueMinutes('t1');
      expect(await outbox.flush()).toMatchObject({ failed: 1, pending: 1 });
      expect(storage.minutes[0]?.sent).toBeUndefined();
      sink.minuteError = { code: '23505', message: 'duplicate key' };
      state.now += BACKOFF_MAX_MS;
      expect(await outbox.flush()).toMatchObject({ sent: 1, pending: 0 });
      expect(storage.minutes[0]?.sent).toBe(true);
    });

    it('does not lose a minute added while a send is in flight', async () => {
      const { storage, sink, outbox, state } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0));
      await outbox.enqueueMinutes('t1');
      sink.onMinutes = async () => {
        sink.onMinutes = null;
        storage.minutes.push(minuteRecord('t1', 1));
        state.now += 1;
        await outbox.enqueueMinutes('t1');
      };
      await outbox.flush();
      expect(await outbox.pendingCount()).toBe(1);
      await outbox.flush();
      expect(sink.minuteCalls.map((rows) => rows.map((r) => r.minute))).toEqual([[0], [1]]);
      expect(await outbox.pendingCount()).toBe(0);
    });

    it('sends in batches', async () => {
      const { storage, sink, outbox } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      for (let m = 0; m < MINUTES_BATCH + 20; m += 1) storage.minutes.push(minuteRecord('t1', m));
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      expect(sink.minuteCalls.map((rows) => rows.length)).toEqual([MINUTES_BATCH, 20]);
    });

    it('never sends the minutes of one driver under another driver session', async () => {
      const { storage, sink, outbox } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0, 'someone-else'), minuteRecord('t1', 1));
      await outbox.enqueueMinutes('t1');
      await outbox.flush();
      expect(sink.minuteCalls.flat().map((r) => [r.minute, r.driver_id])).toEqual([[1, 'user-1']]);
      expect(storage.minutes[0]?.sent).toBeUndefined();
    });

    it('is cleared with the rest of the queue', async () => {
      const { storage, outbox } = setup();
      storage.minutes.push(minuteRecord('t1', 0));
      await outbox.enqueueMinutes('t1');
      await outbox.clear();
      expect(await outbox.pendingCount()).toBe(0);
    });

    it('gives up a batch the server will never accept, and keeps going', async () => {
      const { storage, sink, outbox } = setup();
      storage.trips.set('t1', tripRecord('t1'));
      storage.minutes.push(minuteRecord('t1', 0));
      sink.minuteError = { code: '23514', message: 'check violation' };
      await outbox.enqueueMinutes('t1');
      expect(await outbox.flush()).toMatchObject({ pending: 0 });
      expect(storage.minutes[0]?.sent).toBe(true);
    });

    it.each(['42501', '23503'])('stops retrying when the trip row never reaches the server (%s)', async (code) => {
      const { storage, sink, outbox, state } = setup();
      storage.minutes.push(minuteRecord('t1', 0));
      sink.minuteError = { code, message: 'no trip' };
      await outbox.enqueueMinutes('t1');
      for (let i = 0; i < MAX_MINUTES_ATTEMPTS; i += 1) {
        await outbox.flush();
        state.now += BACKOFF_MAX_MS;
      }
      expect(await outbox.pendingCount()).toBe(0);
    });
  });

  it('never includes image data in any row', async () => {
    const { storage, sink, outbox } = setup();
    storage.trips.set('t1', tripRecord('t1'));
    storage.events.set('e1', eventRecord('e1', 't1'));
    await outbox.enqueueTrip('t1');
    await outbox.enqueueEvent(eventRecord('e1', 't1'));
    await outbox.flush();
    const serialized = JSON.stringify([...sink.tripCalls, ...sink.eventCalls]);
    expect(serialized).not.toMatch(/data:image|blob:|frame/i);
  });
});
