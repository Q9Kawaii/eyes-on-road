import { describe, expect, it } from 'vitest';
import { ConnectivityTracker, FAILURES_FOR_OFFLINE, MIN_OFFLINE_MS, type OfflinePeriod } from './connectivity';

function tracker(online = true) {
  const periods: OfflinePeriod[] = [];
  const t = new ConnectivityTracker({ online, startMs: 0, onPeriod: (p) => periods.push(p) });
  return { t, periods };
}

describe('browser signal', () => {
  it('records a stretch of at least 10 s with the reason browser', () => {
    const { t, periods } = tracker();
    t.setBrowserOnline(false, 5000);
    expect(t.offline).toBe(true);
    expect(t.reason).toBe('browser');
    t.setBrowserOnline(true, 5000 + MIN_OFFLINE_MS);
    expect(t.offline).toBe(false);
    expect(periods).toEqual([{ startMs: 5000, endMs: 15_000, durationMs: 10_000, reason: 'browser' }]);
  });

  it('ignores a stretch shorter than 10 s', () => {
    const { t, periods } = tracker();
    t.setBrowserOnline(false, 1000);
    t.setBrowserOnline(true, 10_999);
    expect(periods).toHaveLength(0);
    expect(t.summary(20_000)).toEqual({ offlineMs: 0, offlinePeriods: 0, startedOffline: false });
  });

  it('ignores repeated events of the same kind', () => {
    const { t, periods } = tracker();
    t.setBrowserOnline(true, 1000);
    t.setBrowserOnline(false, 2000);
    t.setBrowserOnline(false, 9000);
    t.setBrowserOnline(true, 20_000);
    expect(periods).toEqual([{ startMs: 2000, endMs: 20_000, durationMs: 18_000, reason: 'browser' }]);
  });
});

describe('live status writes', () => {
  it('needs three failures in a row, counted from the first failure', () => {
    const { t, periods } = tracker();
    t.reportPush(false, 10_000);
    t.reportPush(false, 12_000);
    expect(t.offline).toBe(false);
    t.reportPush(false, 14_000);
    expect(FAILURES_FOR_OFFLINE).toBe(3);
    expect(t.offline).toBe(true);
    expect(t.reason).toBe('unreachable');
    t.reportPush(true, 40_000);
    expect(t.offline).toBe(false);
    expect(periods).toEqual([{ startMs: 10_000, endMs: 40_000, durationMs: 30_000, reason: 'unreachable' }]);
  });

  it('is reset by a success', () => {
    const { t, periods } = tracker();
    t.reportPush(false, 1000);
    t.reportPush(false, 3000);
    t.reportPush(true, 5000);
    t.reportPush(false, 7000);
    t.reportPush(false, 9000);
    expect(t.offline).toBe(false);
    t.reportPush(true, 60_000);
    expect(periods).toHaveLength(0);
  });

  it('does not end a stretch while the browser is still offline', () => {
    const { t, periods } = tracker();
    t.setBrowserOnline(false, 0);
    t.reportPush(true, 4000);
    expect(t.offline).toBe(false);
    expect(periods).toHaveLength(0);
  });

  it('restarts the count when the browser reports online again', () => {
    const { t, periods } = tracker();
    [1000, 3000, 5000].forEach((at) => t.reportPush(false, at));
    expect(t.offline).toBe(true);
    t.setBrowserOnline(false, 6000);
    t.setBrowserOnline(true, 8000);
    expect(t.offline).toBe(false);
    expect(periods).toHaveLength(0);
  });

  it('reports browser as the reason when the browser also went offline during the stretch', () => {
    const { t, periods } = tracker();
    [1000, 3000, 5000].forEach((at) => t.reportPush(false, at));
    t.setBrowserOnline(false, 9000);
    t.setBrowserOnline(true, 30_000);
    t.reportPush(true, 31_000);
    expect(periods[0]?.reason).toBe('browser');
    expect(periods[0]?.startMs).toBe(1000);
  });
});

describe('trip summary', () => {
  it('marks a trip that started offline and counts that stretch', () => {
    const { t, periods } = tracker(false);
    expect(t.startedOffline).toBe(true);
    expect(t.offline).toBe(true);
    t.setBrowserOnline(true, 45_000);
    expect(periods).toEqual([{ startMs: 0, endMs: 45_000, durationMs: 45_000, reason: 'browser' }]);
    expect(t.summary(60_000)).toEqual({ offlineMs: 45_000, offlinePeriods: 1, startedOffline: true });
  });

  it('closes the open stretch at the end of the trip', () => {
    const { t, periods } = tracker();
    t.setBrowserOnline(false, 100_000);
    expect(t.summary(130_000)).toEqual({ offlineMs: 30_000, offlinePeriods: 1, startedOffline: false });
    expect(t.finish(130_000)).toEqual({ offlineMs: 30_000, offlinePeriods: 1, startedOffline: false });
    expect(periods).toHaveLength(1);
    expect(t.offline).toBe(false);
  });

  it('adds several stretches and leaves out a short open one', () => {
    const { t } = tracker();
    t.setBrowserOnline(false, 0);
    t.setBrowserOnline(true, 20_000);
    t.setBrowserOnline(false, 30_000);
    t.setBrowserOnline(true, 70_000);
    t.setBrowserOnline(false, 80_000);
    expect(t.summary(85_000)).toEqual({ offlineMs: 60_000, offlinePeriods: 2, startedOffline: false });
    expect(t.finish(85_000).offlinePeriods).toBe(2);
  });
});
