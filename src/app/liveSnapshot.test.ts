import { describe, expect, it } from 'vitest';
import { createEngineDebugState } from '../detection/debug';
import { EVENT_TYPES } from '../shared/dbTypes';
import { LIVE_READINGS_MAX_BYTES, type LiveEventBrief } from '../shared/liveStatus';
import { buildLiveSnapshot, NOTE_MAX_LENGTH, readingsSize, withinLimit, type SnapshotInput } from './liveSnapshot';

function input(overrides: Partial<SnapshotInput> = {}): SnapshotInput {
  return {
    s: { ...createEngineDebugState(), faceVisible: true, fatigueScore: 41.6, earThreshold: 0.2251, blink: 0.4567, blinkThreshold: 0.5, closedBy: null, perclos: 0.12345, blinkRate: 17.4, yawDelta: -3.6, pitchDelta: 5.2, gazeDelta: 0.2345 },
    ear: 0.28123,
    fps: 14.6,
    phoneSeen: false,
    active: [],
    mount: { status: 'mounted', angleDeg: 4.4 },
    battery: { level: 0.734, charging: true },
    events: [],
    ...overrides,
  };
}

const brief = (n: number): LiveEventBrief => ({ type: EVENT_TYPES[n % EVENT_TYPES.length] ?? 'YAWN', level: 2, at: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });

describe('buildLiveSnapshot', () => {
  it('rounds the readouts and maps the states', () => {
    const r = buildLiveSnapshot(input({ speedKmh: 52.7 }));
    expect(r).toMatchObject({
      fatigue: 42,
      face: true,
      ear: 0.281,
      earLimit: 0.225,
      blink: 0.46,
      blinkLimit: 0.5,
      closedBy: null,
      blinkRate: 17,
      perclos: 0.123,
      yaw: -4,
      pitch: 5,
      gaze: 0.23,
      stand: 'mounted',
      standAngle: 4,
      fps: 15,
      battery: 73,
      charging: true,
      speed: 53,
      offline: false,
    });
  });

  it('carries trip fatigue, the trend and the sentence, and works without a comparison', () => {
    const s = { ...createEngineDebugState(), tripFatigue: 41.6 };
    const r = buildLiveSnapshot(input({ s, comparison: { trend: 'falling', sentence: 'Calm now, but showed signs of fatigue 20 min ago.' } }));
    expect(r).toMatchObject({ trip: 42, trend: 'falling', note: 'Calm now, but showed signs of fatigue 20 min ago.' });
    expect(buildLiveSnapshot(input({ s })).note).toBe('');
    expect(buildLiveSnapshot(input({ s })).trend).toBe('unknown');
    expect(buildLiveSnapshot(input({ s, comparison: { trend: 'steady', sentence: 'x'.repeat(500) } })).note).toHaveLength(NOTE_MAX_LENGTH);
  });

  it('uses null for values that are not known', () => {
    const r = buildLiveSnapshot(
      input({ ear: null, battery: null, mount: null, s: { ...createEngineDebugState(), blinkRate: null, luminance: null } }),
    );
    expect(r).toMatchObject({ ear: null, battery: null, charging: false, stand: 'off', standAngle: null, blinkRate: null, light: null, speed: null, face: false });
  });

  it('carries the looking-at-phone state and the phone flag', () => {
    const base = createEngineDebugState();
    const r = buildLiveSnapshot(input({ s: { ...base, lookPhone: 'lap', lookPhoneScreenAvailable: false, gazeDownDelta: -0.456 }, phoneSeen: true }));
    expect(r.lookPhone).toBe('lap');
    expect(r.lookScreenOk).toBe(false);
    expect(r.gazeDown).toBe(-0.46);
    expect(r.phone).toBe(true);
    expect(buildLiveSnapshot(input({ s: { ...base, phoneActive: true } })).phone).toBe(true);
  });

  it('lists the open alerts and keeps only the five newest events', () => {
    const events = [0, 1, 2, 3, 4, 5, 6].map(brief);
    const r = buildLiveSnapshot(input({ active: ['EYES_CLOSED', 'LOOKING_AT_PHONE'], events }));
    expect(r.alerts).toEqual(['EYES_CLOSED', 'LOOKING_AT_PHONE']);
    expect(r.events).toHaveLength(5);
    expect(r.events[0]).toEqual(events[0]);
  });

  it('does not alias the inputs', () => {
    const active = ['YAWN' as const];
    const r = buildLiveSnapshot(input({ active }));
    active.push('YAWN');
    expect(r.alerts).toEqual(['YAWN']);
  });

  it('stays under 2 KB with every field and five events', () => {
    const r = buildLiveSnapshot(
      input({
        active: [...EVENT_TYPES],
        events: [0, 1, 2, 3, 4].map(brief),
        speedKmh: 120,
        comparison: { trend: 'rising', sentence: 'Less tired than 30 minutes ago, but still showing signs of fatigue. Trip fatigue is high.' },
        offline: true,
        phoneSeen: true,
        s: { ...createEngineDebugState(), fatigueScore: 100, tripFatigue: 100, faceVisible: true, luminance: 255, blinkRate: 30, lookPhone: 'screen' },
      }),
    );
    expect(readingsSize(r)).toBeLessThan(LIVE_READINGS_MAX_BYTES);
    expect(withinLimit(r)).toBe(true);
  });
});
