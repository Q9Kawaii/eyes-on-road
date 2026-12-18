import { describe, expect, it } from 'vitest';
import { isAway, recentLine, stateLine, trackSince } from './liveState';

describe('trackSince', () => {
  it('keeps the time while the state stays the same and resets when it changes', () => {
    const first = trackSince(undefined, 'background', '2026-03-10T09:31:00Z');
    const same = trackSince(first, 'background', '2026-03-10T09:33:00Z');
    expect(same.since).toBe('2026-03-10T09:31:00Z');
    expect(trackSince(same, 'driving', '2026-03-10T09:34:00Z').since).toBe('2026-03-10T09:34:00Z');
  });
});

describe('state text', () => {
  it('says since when for hidden and closed apps only', () => {
    expect(stateLine('background', '2026-03-10T09:31:20Z', 'UTC')).toBe('App in background since 09:31');
    expect(stateLine('closed', '2026-03-10T09:31:20Z', 'UTC')).toBe('App closed since 09:31');
    expect(stateLine('driving', '2026-03-10T09:31:20Z', 'UTC')).toBe('Driving');
    expect(stateLine('background', null)).toBe('App in background');
  });

  it('keeps the reason for sessions that are no longer live', () => {
    expect(recentLine('closed', '2026-03-10T09:31:20Z', 'UTC')).toBe('App closed since 09:31');
    expect(recentLine('ended', null)).toBe('Ended');
    expect(recentLine('driving', null)).toBe('Lost contact');
  });

  it('tells which states are away', () => {
    expect([isAway('background'), isAway('closed'), isAway('paused')]).toEqual([true, true, false]);
  });
});
