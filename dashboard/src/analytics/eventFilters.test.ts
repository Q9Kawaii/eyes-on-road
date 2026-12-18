import { describe, expect, it } from 'vitest';
import type { DbEvent } from '../../../src/shared/dbTypes';
import { CATEGORIES } from './eventCategories';
import { applyFilters, categoryCount, categoryMode, countByType, DEFAULT_FILTERS, FILTER_KEY, FilterStore, isDefault, parseFilters, serializeFilters, toggleCategory, toggleType } from './eventFilters';

function ev(type: DbEvent['type'], level = 1, falseAlarm = false): Pick<DbEvent, 'type' | 'level' | 'false_alarm'> {
  return { type, level, false_alarm: falseAlarm };
}

const EVENTS = [ev('YAWN'), ev('MICROSLEEP', 2), ev('PHONE_USE', 1, true), ev('OFFLINE', 0), ev('LOW_LIGHT', 0)];
const drowsiness = CATEGORIES[0]!;

describe('applyFilters', () => {
  it('keeps everything by default', () => {
    expect(applyFilters(EVENTS, DEFAULT_FILTERS)).toHaveLength(5);
  });

  it('hides false alarms and level 0 events on request', () => {
    expect(applyFilters(EVENTS, { ...DEFAULT_FILTERS, hideFalseAlarms: true }).map((e) => e.type)).not.toContain('PHONE_USE');
    expect(applyFilters(EVENTS, { ...DEFAULT_FILTERS, onlyAlerts: true }).map((e) => e.type)).toEqual(['YAWN', 'MICROSLEEP', 'PHONE_USE']);
  });

  it('hides switched off types and combines every filter', () => {
    const state = { ...toggleType(DEFAULT_FILTERS, 'YAWN'), onlyAlerts: true, hideFalseAlarms: true };
    expect(applyFilters(EVENTS, state).map((e) => e.type)).toEqual(['MICROSLEEP']);
  });

  it('shows types it does not know', () => {
    expect(applyFilters([ev('NEW_TYPE' as DbEvent['type'])], DEFAULT_FILTERS)).toHaveLength(1);
  });
});

describe('toggles and counts', () => {
  it('toggles a type off and on', () => {
    const off = toggleType(DEFAULT_FILTERS, 'YAWN');
    expect(off.hidden).toEqual(['YAWN']);
    expect(toggleType(off, 'YAWN').hidden).toEqual([]);
  });

  it('switches a category off when any of it is on, and back on when none is', () => {
    const partial = toggleType(DEFAULT_FILTERS, 'YAWN');
    expect(categoryMode(partial, drowsiness)).toBe('some');
    const off = toggleCategory(partial, drowsiness);
    expect(categoryMode(off, drowsiness)).toBe('none');
    expect(off.hidden).toHaveLength(drowsiness.types.length);
    expect(categoryMode(toggleCategory(off, drowsiness), drowsiness)).toBe('all');
  });

  it('counts per type after the switches, ignoring the type chips', () => {
    const counts = countByType(EVENTS, { ...toggleType(DEFAULT_FILTERS, 'YAWN'), onlyAlerts: true });
    expect(counts.get('YAWN')).toBe(1);
    expect(counts.get('OFFLINE')).toBeUndefined();
    expect(categoryCount(drowsiness, counts)).toBe(2);
  });
});

describe('remembering the choice', () => {
  it('round trips through text and ignores damage', () => {
    const state = { hidden: ['YAWN', 'OFFLINE'], hideFalseAlarms: true, onlyAlerts: false };
    expect(parseFilters(serializeFilters(state))).toEqual(state);
    expect(parseFilters('not json')).toEqual(DEFAULT_FILTERS);
    expect(parseFilters('[1]')).toEqual(DEFAULT_FILTERS);
    expect(parseFilters(null)).toEqual(DEFAULT_FILTERS);
    expect(parseFilters('{"hidden":["YAWN","bogus",3]}').hidden).toEqual(['YAWN']);
  });

  it('stores and restores through a storage object', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const first = new FilterStore(storage);
    let calls = 0;
    first.onChange(() => (calls += 1));
    first.set({ ...DEFAULT_FILTERS, onlyAlerts: true });
    expect(calls).toBe(1);
    expect(data.has(FILTER_KEY)).toBe(true);
    expect(new FilterStore(storage).state.onlyAlerts).toBe(true);
    expect(isDefault(new FilterStore(null).state)).toBe(true);
  });
});
