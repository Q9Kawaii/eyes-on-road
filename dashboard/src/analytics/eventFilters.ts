import type { DetectionEventType } from '../../../src/detection/types';
import type { DbEvent } from '../../../src/shared/dbTypes';
import { CATEGORIES, type EventCategory } from './eventCategories';

export interface FilterState {
  /** Types switched off. Storing the hidden ones keeps new event types visible by default. */
  hidden: readonly string[];
  hideFalseAlarms: boolean;
  /** Only events of level 1 and up, that is, alerts and not plain information. */
  onlyAlerts: boolean;
}

export const DEFAULT_FILTERS: FilterState = { hidden: [], hideFalseAlarms: false, onlyAlerts: false };

type Filterable = Pick<DbEvent, 'type' | 'level' | 'false_alarm'>;

function passesFlags(event: Filterable, state: FilterState): boolean {
  if (state.hideFalseAlarms && event.false_alarm) return false;
  if (state.onlyAlerts && event.level < 1) return false;
  return true;
}

export function isTypeShown(state: FilterState, type: string): boolean {
  return !state.hidden.includes(type);
}

/** Events that pass every filter. */
export function applyFilters<T extends Filterable>(events: readonly T[], state: FilterState): T[] {
  return events.filter((event) => passesFlags(event, state) && isTypeShown(state, event.type));
}

/** Events per type after the two switches but before the type chips, so a chip shows what it would add. */
export function countByType(events: readonly Filterable[], state: FilterState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) if (passesFlags(event, state)) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  return counts;
}

export function categoryCount(category: EventCategory, counts: ReadonlyMap<string, number>): number {
  return category.types.reduce((sum, type) => sum + (counts.get(type) ?? 0), 0);
}

export function toggleType(state: FilterState, type: string): FilterState {
  const hidden = isTypeShown(state, type) ? [...state.hidden, type] : state.hidden.filter((t) => t !== type);
  return { ...state, hidden };
}

export type CategoryMode = 'all' | 'none' | 'some';

export function categoryMode(state: FilterState, category: EventCategory): CategoryMode {
  const shown = category.types.filter((t) => isTypeShown(state, t)).length;
  return shown === category.types.length ? 'all' : shown === 0 ? 'none' : 'some';
}

/** Switches a whole category off when any of it is on, otherwise on. */
export function toggleCategory(state: FilterState, category: EventCategory): FilterState {
  const off = categoryMode(state, category) !== 'none';
  const rest = state.hidden.filter((t) => !category.types.includes(t as DetectionEventType));
  return { ...state, hidden: off ? [...rest, ...category.types] : rest };
}

export function isDefault(state: FilterState): boolean {
  return state.hidden.length === 0 && !state.hideFalseAlarms && !state.onlyAlerts;
}

/** Reads a stored choice. Anything unreadable gives the defaults. */
export function parseFilters(raw: string | null): FilterState {
  if (!raw) return DEFAULT_FILTERS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return DEFAULT_FILTERS;
    const record = value as Record<string, unknown>;
    const known = new Set(CATEGORIES.flatMap((c) => c.types as readonly string[]));
    const hidden = Array.isArray(record.hidden) ? record.hidden.filter((t): t is string => typeof t === 'string' && known.has(t)) : [];
    return { hidden, hideFalseAlarms: record.hideFalseAlarms === true, onlyAlerts: record.onlyAlerts === true };
  } catch {
    return DEFAULT_FILTERS;
  }
}

export function serializeFilters(state: FilterState): string {
  return JSON.stringify({ hidden: state.hidden, hideFalseAlarms: state.hideFalseAlarms, onlyAlerts: state.onlyAlerts });
}

export const FILTER_KEY = 'eyes-on-road.dashboard.eventFilters';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The current filter choice, remembered in the browser. Shared by every page that lists events. */
export class FilterStore {
  private current: FilterState;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: StorageLike | null = defaultStorage()) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(FILTER_KEY) ?? null;
    } catch {
      raw = null;
    }
    this.current = parseFilters(raw);
  }

  get state(): FilterState {
    return this.current;
  }

  set(next: FilterState): void {
    this.current = next;
    try {
      this.storage?.setItem(FILTER_KEY, serializeFilters(next));
    } catch {
      // Storage may be full or blocked. The choice still holds for this page.
    }
    for (const listener of [...this.listeners]) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
