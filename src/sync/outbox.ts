import type { DetectionEvent } from '../detection/types';
import type { OutboxItem, StoredMinute, TripRecord } from '../storage/db';
import { toEventRow, toMinuteRow, toTripRow, type EventRow, type MinuteRow, type SyncContext, type TripRow } from './rows';

export interface RemoteError {
  /** Postgres or PostgREST error code when the server answered. Absent for network failures. */
  code?: string;
  message: string;
}

export interface RemoteSink {
  upsertTrip(row: TripRow): Promise<RemoteError | null>;
  insertEvent(row: EventRow): Promise<RemoteError | null>;
  /** Inserts minute rows, skipping any that already exist (there is no update privilege on the table). */
  upsertMinutes(rows: MinuteRow[]): Promise<RemoteError | null>;
  /** Runs: update events set false_alarm = true where id = eventId. */
  markFalseAlarm(eventId: string): Promise<RemoteError | null>;
}

export interface OutboxStorage {
  list(): Promise<OutboxItem[]>;
  get(key: string): Promise<OutboxItem | undefined>;
  put(item: OutboxItem): Promise<void>;
  remove(key: string): Promise<void>;
  getTrip(id: string): Promise<TripRecord | undefined>;
  getEvent(id: string): Promise<DetectionEvent | undefined>;
  /** Minutes of a trip the server does not have yet. */
  listUnsentMinutes(tripId: string): Promise<StoredMinute[]>;
  markMinutesSent(tripId: string, minutes: readonly number[]): Promise<void>;
}

export interface OutboxOptions {
  storage: OutboxStorage;
  sink: RemoteSink;
  /** Current user and company, or null when rows cannot be sent yet. */
  context: () => SyncContext | null;
  isOnline: () => boolean;
  now?: () => number;
  random?: () => number;
  /** Called with the number of queued items after every change. */
  onPending?: (pending: number) => void;
  /** Set false in tests to disable timers. */
  autoSchedule?: boolean;
  /** Set false to leave flushing to the caller. Defaults to true. */
  flushOnEnqueue?: boolean;
}

export interface FlushResult {
  sent: number;
  failed: number;
  pending: number;
}

export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 5 * 60_000;
/** Postgres unique violation: the row already exists, so the earlier send succeeded. */
export const DUPLICATE_KEY = '23505';

/** Reported by the sink when an update matched no row. */
export const EVENT_NOT_FOUND = 'EVENT_NOT_FOUND';
/** A feedback update that still finds no event after this many tries is discarded. */
export const MAX_FEEDBACK_ATTEMPTS = 8;

/** Minute rows sent in one request. */
export const MINUTES_BATCH = 500;
/** Minutes whose trip row the server keeps refusing are given up after this many tries. */
export const MAX_MINUTES_ATTEMPTS = 8;
/**
 * The trip row is not on the server, or belongs to someone else. Row level security is checked before the
 * foreign key, so the server normally answers 42501 rather than 23503.
 */
const NO_TRIP_CODES: ReadonlySet<string> = new Set(['42501', '23503']);

export type Outcome = 'success' | 'retry' | 'drop';

/** Check violations and malformed values will never succeed, so they are discarded. */
const PERMANENT_CODES = new Set(['23514', '22P02', '22001', '22003', '22007', '23502']);

export function classify(error: RemoteError | null): Outcome {
  if (!error) return 'success';
  if (error.code === DUPLICATE_KEY) return 'success';
  if (error.code && PERMANENT_CODES.has(error.code)) return 'drop';
  return 'retry';
}

/** Exponential backoff with equal jitter: between half and the full delay. */
export function backoffDelay(attempts: number, random: number): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(ceiling / 2 + (ceiling / 2) * random);
}

/**
 * Durable queue of trip upserts, event inserts and minute history. Rows carry client generated
 * ids so every send is idempotent. A trip is always sent before its events and minutes.
 */
export class Outbox {
  private readonly now: () => number;
  private readonly random: () => number;
  private flushing: Promise<FlushResult> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: OutboxOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
  }

  async enqueueTrip(tripId: string): Promise<void> {
    await this.enqueue({ key: `trip:${tripId}`, kind: 'trip', recordId: tripId, tripId });
  }

  async enqueueEvent(event: DetectionEvent): Promise<void> {
    await this.enqueue({ key: `event:${event.id}`, kind: 'event', recordId: event.id, tripId: event.tripId });
  }

  /** Queues the update that flags an already stored event as a false alarm. */
  async enqueueFalseAlarm(eventId: string, tripId: string): Promise<void> {
    await this.enqueue({ key: `feedback:${eventId}`, kind: 'feedback', recordId: eventId, tripId });
  }

  /**
   * Queues the minute history of a trip: one item per trip. The unsent minutes are read when it runs, so a
   * minute added while a send is in flight goes out with the next one.
   */
  async enqueueMinutes(tripId: string): Promise<void> {
    await this.enqueue({ key: `minutes:${tripId}`, kind: 'minutes', recordId: tripId, tripId });
  }

  async pendingCount(): Promise<number> {
    return (await this.options.storage.list()).length;
  }

  /** Sends everything that is due. A call made during a run waits for it, then runs again. */
  flush(): Promise<FlushResult> {
    if (this.flushing) return this.flushing.then(() => this.flush());
    this.flushing = this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  /** Forgets everything queued, for example when a different driver signs in. */
  async clear(): Promise<void> {
    for (const item of await this.options.storage.list()) await this.options.storage.remove(item.key);
    await this.notify();
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async enqueue(base: Pick<OutboxItem, 'key' | 'kind' | 'recordId' | 'tripId'>): Promise<void> {
    // A fresh createdAt marks a re-enqueued trip as newer than any send already in flight.
    await this.options.storage.put({ ...base, createdAt: this.now(), attempts: 0, nextAttemptAt: 0 });
    await this.notify();
    if (this.options.flushOnEnqueue !== false) void this.flush();
  }

  private async notify(): Promise<void> {
    this.options.onPending?.(await this.pendingCount());
  }

  private async run(): Promise<FlushResult> {
    const result: FlushResult = { sent: 0, failed: 0, pending: 0 };
    const context = this.options.context();
    if (context && this.options.isOnline()) await this.drain(context, result);
    result.pending = await this.pendingCount();
    this.options.onPending?.(result.pending);
    await this.reschedule();
    return result;
  }

  private async drain(context: SyncContext, result: FlushResult): Promise<void> {
    const { storage } = this.options;
    const items = await storage.list();
    const tripsQueued = new Set(items.filter((i) => i.kind === 'trip').map((i) => i.tripId));
    const eventsQueued = new Set(items.filter((i) => i.kind === 'event').map((i) => i.recordId));
    const ordered = [...items].sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt);

    for (const item of ordered) {
      if (item.nextAttemptAt > this.now()) continue;
      // Events wait until their trip row is on the server.
      if ((item.kind === 'event' || item.kind === 'minutes') && tripsQueued.has(item.tripId)) continue;
      // A false alarm update needs its event row on the server first.
      if (item.kind === 'feedback' && (eventsQueued.has(item.recordId) || tripsQueued.has(item.tripId))) continue;

      const error = await this.send(item, context);
      const outcome = classify(error);
      if (outcome === 'retry' && item.kind === 'feedback' && error?.code === EVENT_NOT_FOUND && item.attempts + 1 >= MAX_FEEDBACK_ATTEMPTS) {
        await this.removeIfUnchanged(item);
        continue;
      }
      if (outcome === 'retry' && item.kind === 'minutes' && error?.code && NO_TRIP_CODES.has(error.code) && item.attempts + 1 >= MAX_MINUTES_ATTEMPTS) {
        await this.removeIfUnchanged(item);
        continue;
      }
      if (outcome === 'retry') {
        result.failed += 1;
        await this.schedule(item);
        // A trip that cannot be sent blocks its events; a network failure blocks everything.
        if (error && !error.code) return;
        continue;
      }
      if (outcome === 'success') result.sent += 1;
      await this.removeIfUnchanged(item);
      if (item.kind === 'trip') tripsQueued.delete(item.tripId);
      if (item.kind === 'event') eventsQueued.delete(item.recordId);
    }
  }

  /** Returns the remote error, or null when the row was sent or no longer exists locally. */
  private async send(item: OutboxItem, context: SyncContext): Promise<RemoteError | null> {
    const { storage, sink } = this.options;
    try {
      if (item.kind === 'trip') {
        const trip = await storage.getTrip(item.recordId);
        return trip ? await sink.upsertTrip(toTripRow(trip, context)) : null;
      }
      if (item.kind === 'minutes') return await this.sendMinutes(item.tripId, context);
      const event = await storage.getEvent(item.recordId);
      if (!event) return null;
      if (item.kind === 'feedback') return event.falseAlarm ? await sink.markFalseAlarm(event.id) : null;
      return await sink.insertEvent(toEventRow(event, context));
    } catch (error) {
      return { message: error instanceof Error ? error.message : 'Network error' };
    }
  }

  /**
   * Sends the minutes of a trip that are not sent yet, in batches, and marks each batch once the server has it.
   * Only minutes recorded under the signed in driver are sent: a minute is never sent under another account.
   */
  private async sendMinutes(tripId: string, context: SyncContext): Promise<RemoteError | null> {
    const { storage, sink } = this.options;
    const mine = (await storage.listUnsentMinutes(tripId)).filter((minute) => minute.driverId === context.userId);
    for (let start = 0; start < mine.length; start += MINUTES_BATCH) {
      const batch = mine.slice(start, start + MINUTES_BATCH);
      const error = await sink.upsertMinutes(batch.map((minute) => toMinuteRow(minute, context)));
      const outcome = classify(error);
      // A batch the server will never accept is given up, so it cannot hold back the minutes after it.
      if (outcome === 'retry') return error;
      await storage.markMinutesSent(tripId, batch.map((minute) => minute.minute));
    }
    return null;
  }

  private async schedule(item: OutboxItem): Promise<void> {
    const attempts = item.attempts + 1;
    const current = await this.options.storage.get(item.key);
    if (!current || current.createdAt !== item.createdAt) return;
    await this.options.storage.put({
      ...current,
      attempts,
      nextAttemptAt: this.now() + backoffDelay(attempts, this.random()),
    });
  }

  /** The item may have been re-enqueued with newer data while it was being sent. */
  private async removeIfUnchanged(item: OutboxItem): Promise<void> {
    const current = await this.options.storage.get(item.key);
    if (current && current.createdAt === item.createdAt) await this.options.storage.remove(item.key);
  }

  private async reschedule(): Promise<void> {
    if (this.options.autoSchedule === false) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // Without a session or a connection a flush would do nothing; the caller triggers one on change.
    if (!this.options.context() || !this.options.isOnline()) return;
    const items = await this.options.storage.list();
    if (items.length === 0) return;
    // Events cannot move before their trips, so the trips decide when to try again.
    const trips = items.filter((i) => i.kind === 'trip');
    const next = Math.min(...(trips.length > 0 ? trips : items).map((i) => i.nextAttemptAt));
    const wait = Math.max(1000, next - this.now());
    this.timer = setTimeout(() => void this.flush(), wait);
  }
}

const RANKS: Record<OutboxItem['kind'], number> = { trip: 0, event: 1, feedback: 2, minutes: 3 };

function rank(item: OutboxItem): number {
  return RANKS[item.kind];
}
