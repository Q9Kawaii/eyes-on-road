import { describe, expect, it } from 'vitest';
import type { DetectionEvent } from '../detection/types';
import { breakSuggestion, buildTripRecord, LONG_TRIP_MS } from './tripSummary';

function event(type: DetectionEvent['type'], level: DetectionEvent['level'] = 1): DetectionEvent {
  return { id: `${type}-${Math.random()}`, tripId: 't', type, level, startedAt: '2026-01-01T00:00:00.000Z', durationMs: 0, metrics: {} };
}

describe('buildTripRecord', () => {
  it('combines the engine summary with alert counts by type', () => {
    const record = buildTripRecord({
      id: 't',
      startedAt: '2026-01-01T00:00:00.000Z',
      endedAt: '2026-01-01T00:10:00.000Z',
      source: 'webcam',
      device: 'USB camera',
      durationMs: 600_000.4,
      summary: { fatigueMax: 55, fatigueAvg: 21, alertCount: 3 },
      events: [event('YAWN'), event('YAWN'), event('LOW_LIGHT', 0), event('HEAD_NOD', 2)],
    });
    expect(record).toMatchObject({
      durationMs: 600_000,
      fatigueMax: 55,
      fatigueAvg: 21,
      alertCount: 3,
      alertsByType: { YAWN: 2, HEAD_NOD: 1 },
    });
  });
});

describe('breakSuggestion', () => {
  const calm = { fatigueMax: 20, fatigueAvg: 10, durationMs: 30 * 60_000, alertsByType: {} };

  it('is silent for an uneventful trip', () => {
    expect(breakSuggestion(calm)).toBeNull();
  });

  it('recommends rest after a high fatigue score', () => {
    expect(breakSuggestion({ ...calm, fatigueMax: 70 })).toMatch(/break/i);
    expect(breakSuggestion({ ...calm, fatigueAvg: 45 })).toMatch(/break/i);
  });

  it('is firmest after a microsleep', () => {
    expect(breakSuggestion({ ...calm, alertsByType: { MICROSLEEP: 1 } })).toMatch(/Do not continue/);
  });

  it('reminds the driver after a long trip', () => {
    expect(breakSuggestion({ ...calm, durationMs: LONG_TRIP_MS })).toMatch(/long drive/);
  });
});
