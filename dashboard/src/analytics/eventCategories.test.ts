import { describe, expect, it } from 'vitest';
import { EVENT_TYPES } from '../../../src/shared/dbTypes';
import { CATEGORIES, categoryOf, labelOf, TYPE_ORDER } from './eventCategories';

describe('categories', () => {
  it('places every event type in exactly one category', () => {
    for (const type of EVENT_TYPES) expect(CATEGORIES.filter((c) => c.types.includes(type)), type).toHaveLength(1);
    expect(TYPE_ORDER).toHaveLength(EVENT_TYPES.length);
  });

  it('groups types as the dashboard filters them', () => {
    expect(categoryOf('MICROSLEEP')?.id).toBe('drowsiness');
    expect(categoryOf('PHONE_CALL')?.id).toBe('distraction');
    expect(categoryOf('DEVICE_REMOVED')?.id).toBe('phoneApp');
    expect(categoryOf('OFFLINE')?.id).toBe('connection');
    expect(categoryOf('LOW_LIGHT')?.id).toBe('camera');
    expect(categoryOf('SOMETHING_NEW')).toBeUndefined();
  });

  it('uses a different mark shape per category', () => {
    expect(new Set(CATEGORIES.map((c) => c.shape)).size).toBe(CATEGORIES.length);
  });

  it('labels the newest types and falls back for unknown ones', () => {
    expect(labelOf('PHONE_CALL')).toBe('Possible phone call');
    expect(labelOf('APP_CLOSED')).toBe('App closed');
    expect(labelOf('YAWN')).toBe('Yawn');
    expect(labelOf('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });
});
