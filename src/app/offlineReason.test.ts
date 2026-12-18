import { describe, expect, it } from 'vitest';
import type { OfflinePeriod } from './connectivity';
import { assessOffline, NetworkHistory, offlineMetrics, readConnection, SAMPLE_EVERY_MS, type NetSample } from './offlineReason';

const period = (over: Partial<OfflinePeriod> = {}): OfflinePeriod => ({ startMs: 100_000, endMs: 140_000, durationMs: 40_000, reason: 'browser', ...over });
const sample = (t: number, over: Partial<NetSample> = {}): NetSample => ({ t, visible: true, ...over });

describe('assessOffline', () => {
  it('says no network when the browser went offline without other signs', () => {
    const a = assessOffline({ period: period(), samples: [sample(95_000, { effectiveType: '4g', downlink: 8 })], hidden: [] });
    expect(a.cause).toBe('no_network');
  });

  it('says weak signal after a slow effective type', () => {
    const a = assessOffline({ period: period(), samples: [sample(90_000, { effectiveType: '4g' }), sample(98_000, { effectiveType: '2g' })], hidden: [] });
    expect(a.cause).toBe('weak_signal');
  });

  it('says weak signal after a falling downlink', () => {
    const samples = [sample(80_000, { downlink: 5 }), sample(90_000, { downlink: 2.5 }), sample(98_000, { downlink: 0.9 })];
    expect(assessOffline({ period: period(), samples, hidden: [] }).cause).toBe('weak_signal');
  });

  it('does not call a steady good downlink weak', () => {
    const samples = [sample(80_000, { downlink: 10 }), sample(98_000, { downlink: 9 })];
    expect(assessOffline({ period: period(), samples, hidden: [] }).cause).toBe('no_network');
  });

  it('says background when the page was hidden when the period began', () => {
    const a = assessOffline({ period: period(), samples: [sample(95_000, { effectiveType: '2g' })], hidden: [{ startMs: 99_000, endMs: null }] });
    expect(a.cause).toBe('app_in_background');
    expect(a.visibleAtStart).toBe(false);
  });

  it('says background when most of the period was hidden', () => {
    const a = assessOffline({ period: period(), samples: [sample(95_000)], hidden: [{ startMs: 110_000, endMs: 150_000 }] });
    expect(a.cause).toBe('app_in_background');
  });

  it('ignores a short hide inside a long period', () => {
    const a = assessOffline({ period: period(), samples: [sample(95_000)], hidden: [{ startMs: 110_000, endMs: 115_000 }] });
    expect(a.cause).toBe('no_network');
  });

  it('guesses battery saver for a low unplugged battery', () => {
    const a = assessOffline({ period: period(), samples: [sample(95_000, { battery: 0.12, charging: false })], hidden: [] });
    expect(a.cause).toBe('battery_saver');
    expect(assessOffline({ period: period(), samples: [sample(95_000, { battery: 0.12, charging: true })], hidden: [] }).cause).toBe('no_network');
  });

  it('is unknown when the server was unreachable while the phone said online', () => {
    const a = assessOffline({ period: period({ reason: 'unreachable' }), samples: [sample(95_000, { effectiveType: '4g', downlink: 6 })], hidden: [] });
    expect(a.cause).toBe('unknown');
  });

  it('works without any sample', () => {
    expect(assessOffline({ period: period(), samples: [], hidden: [] }).cause).toBe('no_network');
  });

  it('ignores samples older than the window', () => {
    const a = assessOffline({ period: period(), samples: [sample(10_000, { effectiveType: '2g' })], hidden: [] });
    expect(a.cause).toBe('no_network');
  });
});

describe('offlineMetrics', () => {
  it('carries the context and keeps values short', () => {
    const p = period({ reason: 'unreachable' });
    const a = assessOffline({ period: p, samples: [sample(95_000, { connection: 'cellular', effectiveType: '3g', downlink: 1.234, battery: 0.5, charging: true })], hidden: [] });
    expect(offlineMetrics(p, a)).toEqual({
      reason: 'unknown',
      detected: 'server_unreachable',
      visible: 1,
      connection: 'cellular',
      effectiveType: '3g',
      downlink: 1.23,
      battery: 50,
      charging: 1,
    });
  });

  it('leaves out what the browser does not report', () => {
    const p = period();
    expect(offlineMetrics(p, assessOffline({ period: p, samples: [], hidden: [] }))).toEqual({ reason: 'no_network', detected: 'browser_offline', visible: 1 });
  });
});

describe('NetworkHistory', () => {
  it('limits the sampling rate unless forced and tracks hidden spans', () => {
    const h = new NetworkHistory();
    h.sample(0, { visible: true, effectiveType: '4g' });
    h.sample(1000, { visible: true, effectiveType: '2g' });
    h.sample(SAMPLE_EVERY_MS, { visible: true, effectiveType: '4g' });
    h.sample(SAMPLE_EVERY_MS + 100, { visible: true, effectiveType: '2g' }, true);
    expect(h.assess(period({ startMs: SAMPLE_EVERY_MS + 200, endMs: 60_000, durationMs: 50_000 })).cause).toBe('weak_signal');
    h.hide(70_000);
    h.hide(71_000);
    h.show(90_000);
    expect(h.assess(period({ startMs: 72_000, endMs: 85_000, durationMs: 13_000 })).cause).toBe('app_in_background');
  });
});

describe('readConnection', () => {
  it('keeps only the fields that exist', () => {
    expect(readConnection(undefined)).toEqual({});
    expect(readConnection({ type: 'wifi', effectiveType: '4g', downlink: Number.NaN })).toEqual({ connection: 'wifi', effectiveType: '4g' });
  });
});
