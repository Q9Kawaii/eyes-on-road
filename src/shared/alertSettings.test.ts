import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  DEFAULT_ALERT_SETTINGS,
  describeAlertSettings,
  rowFromSettings,
  settingsFromRow,
} from './alertSettings';

describe('settingsFromRow', () => {
  it('returns the defaults when there is no row', () => {
    expect(settingsFromRow(null)).toEqual({ sensitivity: 'medium', voiceEnabled: true, volume: 0.8, vibrationEnabled: true, livePictures: false });
    expect(settingsFromRow(undefined)).toEqual(DEFAULT_ALERT_SETTINGS);
  });

  it('maps every column', () => {
    expect(settingsFromRow({ sensitivity: 'high', voice_enabled: false, volume: 0.35, vibration_enabled: false })).toEqual({
      sensitivity: 'high',
      voiceEnabled: false,
      volume: 0.35,
      vibrationEnabled: false, livePictures: false
    });
  });

  it('falls back per field for unusable values', () => {
    const odd = { sensitivity: 'extreme', voice_enabled: 'yes', volume: 7, vibration_enabled: null } as never;
    expect(settingsFromRow(odd)).toEqual({ sensitivity: 'medium', voiceEnabled: true, volume: 1, vibrationEnabled: true, livePictures: false });
  });
});

describe('rowFromSettings', () => {
  it('writes snake case columns with the author and a timestamp', () => {
    const row = rowFromSettings('driver-1', { sensitivity: 'low', voiceEnabled: true, volume: 0.5, vibrationEnabled: false, livePictures: false }, 'staff-1', new Date('2026-01-02T03:04:05Z'));
    expect(row).toEqual({
      driver_id: 'driver-1',
      sensitivity: 'low',
      voice_enabled: true,
      volume: 0.5,
      vibration_enabled: false,
      live_pictures: false,
      updated_at: '2026-01-02T03:04:05.000Z',
      updated_by: 'staff-1',
    });
  });

  it('round trips through settingsFromRow', () => {
    const settings = { sensitivity: 'high' as const, voiceEnabled: false, volume: 0.25, vibrationEnabled: true, livePictures: false };
    expect(settingsFromRow(rowFromSettings('d', settings, 'u'))).toEqual(settings);
  });
});

describe('clampVolume', () => {
  it('keeps the value between 0 and 1', () => {
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(2)).toBe(1);
    expect(clampVolume(0.456)).toBe(0.46);
    expect(clampVolume(Number.NaN)).toBe(0.8);
  });
});

describe('describeAlertSettings', () => {
  it('summarises the values in one line', () => {
    expect(describeAlertSettings(DEFAULT_ALERT_SETTINGS)).toBe('Medium sensitivity, spoken warnings on, volume 80%, vibration on');
    expect(describeAlertSettings({ sensitivity: 'low', voiceEnabled: false, volume: 0.5, vibrationEnabled: false })).toBe(
      'Low sensitivity, spoken warnings off, volume 50%, vibration off',
    );
  });
});
