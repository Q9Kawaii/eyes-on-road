import type { AlertLevel } from '../../detection/types';

export const EVENT_LOG_CAPACITY = 30;

export interface LogEntry {
  /** Unique key: an event id, or a generated one for blinks. */
  key: string;
  /** Wall-clock epoch milliseconds when it began. */
  at: number;
  /** Engine event type, or BLINK for a blink. */
  type: string;
  level: AlertLevel;
  /** Null while the event is still open. */
  durationMs: number | null;
}

/** Newest-first list of recent detections with a fixed capacity. */
export class EventLog {
  private entries: LogEntry[] = [];
  private version = 0;

  constructor(private readonly capacity: number = EVENT_LOG_CAPACITY) {}

  /** Increases whenever the content changes, so a view can skip redundant renders. */
  get revision(): number {
    return this.version;
  }

  get items(): readonly LogEntry[] {
    return this.entries;
  }

  add(entry: LogEntry): void {
    const existing = this.entries.findIndex((e) => e.key === entry.key);
    if (existing >= 0) {
      this.entries[existing] = entry;
    } else {
      this.entries.unshift(entry);
      if (this.entries.length > this.capacity) this.entries.length = this.capacity;
    }
    this.version += 1;
  }

  /** Records the final duration of an open event. Unknown keys are added as finished rows. */
  finish(key: string, durationMs: number, fallback: Omit<LogEntry, 'durationMs'>): void {
    const existing = this.entries.find((e) => e.key === key);
    if (existing) {
      existing.durationMs = durationMs;
      this.version += 1;
    } else {
      this.add({ ...fallback, durationMs });
    }
  }

  clear(): void {
    this.entries = [];
    this.version += 1;
  }
}
