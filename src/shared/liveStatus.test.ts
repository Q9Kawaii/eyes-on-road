import { describe, expect, it } from 'vitest';
import { ageMs, classifyLive, formatAge, LIVE_RECENT_MS, LIVE_STALE_MS, splitLive, type DbLiveStatus } from './liveStatus';

const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const row = (state: DbLiveStatus['state'], agoMs: number, id = 'd') => ({
  driver_id: id,
  state,
  updated_at: new Date(NOW - agoMs).toISOString(),
});

describe('classifyLive', () => {
  it('is live while updates keep arriving', () => {
    expect(classifyLive(row('driving', 0), NOW)).toBe('live');
    expect(classifyLive(row('calibrating', 4000), NOW)).toBe('live');
    expect(classifyLive(row('paused', LIVE_STALE_MS), NOW)).toBe('live');
  });

  it('is stale once the update is older than 15 s', () => {
    expect(classifyLive(row('driving', LIVE_STALE_MS + 1), NOW)).toBe('stale');
    expect(classifyLive(row('driving', 3_600_000), NOW)).toBe('stale');
  });

  it('is ended whatever the age', () => {
    expect(classifyLive(row('ended', 0), NOW)).toBe('ended');
    expect(classifyLive(row('ended', 99_000_000), NOW)).toBe('ended');
  });

  it('treats an unreadable time as stale and a future time as fresh', () => {
    expect(classifyLive({ state: 'driving', updated_at: 'not a date' }, NOW)).toBe('stale');
    expect(classifyLive(row('driving', -5000), NOW)).toBe('live');
    expect(ageMs(row('driving', -5000).updated_at, NOW)).toBe(0);
  });

  it('changes with the clock for the same row', () => {
    const r = row('driving', 10_000);
    expect(classifyLive(r, NOW)).toBe('live');
    expect(classifyLive(r, NOW + 6000)).toBe('stale');
  });
});

describe('splitLive', () => {
  it('separates live drivers from recently stopped ones, newest first', () => {
    const rows = [
      row('ended', 60_000, 'a'),
      row('driving', 2000, 'b'),
      row('driving', 30_000, 'c'),
      row('driving', 500, 'd'),
      row('ended', LIVE_RECENT_MS + 1000, 'old'),
    ];
    const { live, recent } = splitLive(rows, NOW);
    expect(live.map((r) => r.driver_id)).toEqual(['d', 'b']);
    expect(recent.map((r) => r.driver_id)).toEqual(['c', 'a']);
  });
});

describe('formatAge', () => {
  it('writes seconds, minutes and hours', () => {
    expect(formatAge(0)).toBe('0 s ago');
    expect(formatAge(4900)).toBe('4 s ago');
    expect(formatAge(125_000)).toBe('2 min ago');
    expect(formatAge(7_300_000)).toBe('2 h ago');
    expect(formatAge(null)).toBe('unknown');
  });
});
