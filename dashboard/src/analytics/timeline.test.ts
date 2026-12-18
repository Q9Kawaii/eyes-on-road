import { describe, expect, it } from 'vitest';
import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { formatElapsed, timelineLayout, timeTicks } from './timeline';

const TRIP = {
  id: 't',
  started_at: '2026-03-10T12:00:00.000Z',
  ended_at: '2026-03-10T12:10:00.000Z',
} as DbTrip;

function event(type: DbEvent['type'], at: string, durationMs: number): DbEvent {
  return { id: `${type}${at}`, type, started_at: at, duration_ms: durationMs, level: 2, false_alarm: false } as DbEvent;
}

describe('timelineLayout', () => {
  it('assigns one lane per present type in a fixed order', () => {
    const layout = timelineLayout(TRIP, [
      event('PHONE_USE', '2026-03-10T12:05:00.000Z', 4000),
      event('YAWN', '2026-03-10T12:01:00.000Z', 1500),
      event('PHONE_USE', '2026-03-10T12:08:00.000Z', 2000),
    ]);
    expect(layout.lanes).toEqual(['YAWN', 'PHONE_USE']);
    expect(layout.durationMs).toBe(600_000);
    expect(layout.items.map((i) => [i.lane, i.startMs, i.endMs])).toEqual([
      [1, 300_000, 304_000],
      [0, 60_000, 61_500],
      [1, 480_000, 482_000],
    ]);
  });

  it('orders lanes by category and keeps the axis when events are filtered out', () => {
    const all = [event('OFFLINE', '2026-03-10T12:01:00.000Z', 1000), event('YAWN', '2026-03-10T12:02:00.000Z', 1000), event('PHONE_CALL', '2026-03-10T12:03:00.000Z', 1000)];
    const open = { ...TRIP, ended_at: null } as DbTrip;
    const layout = timelineLayout(open, [all[0]!, all[2]!], all);
    expect(layout.lanes).toEqual(['PHONE_CALL', 'OFFLINE']);
    expect(layout.durationMs).toBe(181_000);
  });

  it('extends the axis for events that outlast the trip and for open trips', () => {
    const open = { ...TRIP, ended_at: null } as DbTrip;
    const layout = timelineLayout(open, [event('LOOK_AWAY', '2026-03-10T12:02:00.000Z', 3000)]);
    expect(layout.durationMs).toBe(123_000);
  });
});

describe('timeTicks and formatElapsed', () => {
  it('chooses a readable step', () => {
    expect(timeTicks(600_000)).toEqual([0, 120_000, 240_000, 360_000, 480_000, 600_000]);
    expect(timeTicks(1000)).toEqual([0]);
  });

  it('formats elapsed time', () => {
    expect([0, 45_000, 3_750_000].map(formatElapsed)).toEqual(['0:00', '0:45', '1:02:30']);
  });
});
