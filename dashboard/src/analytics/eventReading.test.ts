import { describe, expect, it } from 'vitest';
import { describeEvent, formatClock, formatClockShort, formatSpan, levelText } from './eventReading';

describe('formatters', () => {
  it('formats clock time with two digits', () => {
    expect(formatClock('2026-03-10T09:27:14.000Z', 'UTC')).toBe('09:27:14');
    expect(formatClock('2026-03-10T00:05:03.000Z', 'UTC')).toBe('00:05:03');
    expect(formatClockShort('2026-03-10T09:31:59.000Z', 'UTC')).toBe('09:31');
    expect(formatClock('nonsense')).toBe('');
  });

  it('formats spans', () => {
    expect([0, 800, 1500, 45_000, 130_000, 120_000, 3_720_000].map(formatSpan)).toEqual(['0 s', '800 ms', '1.5 s', '45 s', '2 min 10 s', '2 min', '1 h 02 min']);
  });

  it('names levels', () => {
    expect([0, 1, 3].map(levelText)).toEqual(['Info', 'Level 1', 'Level 3']);
  });
});

describe('describeEvent', () => {
  it('reads an offline event with every metric', () => {
    const text = describeEvent({ type: 'OFFLINE', duration_ms: 130_000, metrics: { reason: 'weak_signal', connection: 'cellular', effectiveType: '4g', downlink: 0.3, battery: 34, charging: 0 } });
    expect(text).toBe('Offline 2 min 10 s, likely weak signal (4G, 0.3 Mbps before), battery 34%');
  });

  it('copes with an offline event that has no metrics', () => {
    expect(describeEvent({ type: 'OFFLINE', duration_ms: 12_000, metrics: {} })).toBe('Offline 12 s');
  });

  it('reads a battery fraction and charging', () => {
    expect(describeEvent({ type: 'OFFLINE', duration_ms: 5000, metrics: { reason: 'no_network', battery: 0.5, charging: 1 } })).toBe('Offline 5 s, no network, battery 50%, charging');
  });

  it('reads an app hidden event', () => {
    expect(describeEvent({ type: 'TAMPER_APP_HIDDEN', duration_ms: 45_000, metrics: { cause: 'screen_off', wakeLock: 0 } })).toBe('App in background 45 s, screen turned off, screen was not being kept awake');
    expect(describeEvent({ type: 'TAMPER_APP_HIDDEN', duration_ms: 8000, metrics: { cause: 'other_app', wakeLock: 1 } })).toBe('App in background 8 s, another app was in front, screen was being kept awake');
  });

  it('reads a monitoring pause and how it was recovered', () => {
    expect(describeEvent({ type: 'MONITORING_PAUSED', duration_ms: 70_000, metrics: { cause: 'background', resumed: 1, steps: 1, recovery: 'restart_loop' } })).toBe(
      'Monitoring paused 1 min 10 s, app in the background, resumed automatically, the app restarted detection',
    );
    expect(describeEvent({ type: 'MONITORING_PAUSED', duration_ms: 12_000, metrics: { cause: 'stalled', resumed: 0, steps: 2, recovery: 'restart_loop,reload_models' } })).toBe(
      'Monitoring paused 12 s, detection stopped responding, not resumed before the trip ended, the app restarted detection, then reloaded the face model',
    );
    expect(describeEvent({ type: 'APP_UNFOCUSED', duration_ms: 9000, metrics: {} })).toBe('App out of focus 9 s');
  });

  it('reads a possible phone call', () => {
    expect(describeEvent({ type: 'PHONE_CALL', duration_ms: 60_000, metrics: { signals: 'audio_focus, app_hidden' } })).toBe('Possible phone call 1 min, signals: audio focus, app hidden');
  });

  it('falls back to the label and duration for other events', () => {
    expect(describeEvent({ type: 'YAWN', duration_ms: 3200, metrics: { mar: 0.7 } })).toBe('Yawn 3.2 s');
    expect(describeEvent({ type: 'APP_CLOSED', duration_ms: 0, metrics: {} })).toBe('App closed');
  });
});
