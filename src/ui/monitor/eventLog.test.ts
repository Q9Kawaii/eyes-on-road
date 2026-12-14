import { describe, expect, it } from 'vitest';
import { EventLog, type LogEntry } from './eventLog';

const entry = (key: string, durationMs: number | null = null): LogEntry => ({
  key,
  at: 1000,
  type: 'YAWN',
  level: 0,
  durationMs,
});

describe('EventLog', () => {
  it('lists the newest entry first', () => {
    const log = new EventLog();
    log.add(entry('a'));
    log.add(entry('b'));
    expect(log.items.map((e) => e.key)).toEqual(['b', 'a']);
  });

  it('keeps only the most recent entries up to its capacity', () => {
    const log = new EventLog(3);
    for (const key of ['a', 'b', 'c', 'd']) log.add(entry(key));
    expect(log.items.map((e) => e.key)).toEqual(['d', 'c', 'b']);
  });

  it('fills in the duration when an open event ends', () => {
    const log = new EventLog();
    log.add(entry('a'));
    const before = log.revision;
    log.finish('a', 1800, entry('a'));
    expect(log.items[0]?.durationMs).toBe(1800);
    expect(log.revision).toBeGreaterThan(before);
  });

  it('adds a finished row when the start was never seen', () => {
    const log = new EventLog();
    log.finish('x', 40, { key: 'x', at: 5, type: 'BLINK', level: 0 });
    expect(log.items).toHaveLength(1);
    expect(log.items[0]?.durationMs).toBe(40);
  });

  it('replaces a row that is added again with the same key', () => {
    const log = new EventLog();
    log.add(entry('a'));
    log.add({ ...entry('a'), level: 2 });
    expect(log.items).toHaveLength(1);
    expect(log.items[0]?.level).toBe(2);
  });
});
