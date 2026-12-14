import type { RangeData } from './api';

export const RANGE_OPTIONS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];

const DAY_MS = 86_400_000;
const DEFAULT_TTL_MS = 60_000;

export interface RangeSource {
  loadRange(since: Date): Promise<RangeData>;
}

export interface LoadedRange extends RangeData {
  days: number;
  since: Date;
}

/** Caches range queries briefly so moving between pages does not repeat them. */
export class FleetData {
  private readonly entries = new Map<number, { at: number; promise: Promise<LoadedRange> }>();

  constructor(
    private readonly source: RangeSource,
    private readonly now: () => number = Date.now,
    private readonly ttlMs: number = DEFAULT_TTL_MS,
  ) {}

  get(days: number): Promise<LoadedRange> {
    const cached = this.entries.get(days);
    if (cached && this.now() - cached.at < this.ttlMs) return cached.promise;
    const since = new Date(startOfDay(this.now()) - (days - 1) * DAY_MS);
    const promise = this.source.loadRange(since).then((data) => ({ ...data, days, since }));
    this.entries.set(days, { at: this.now(), promise });
    // A failed load must not be served again.
    promise.catch(() => {
      if (this.entries.get(days)?.promise === promise) this.entries.delete(days);
    });
    return promise;
  }

  invalidate(): void {
    this.entries.clear();
  }
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
