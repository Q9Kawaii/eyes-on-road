import type { Sensitivity } from '../detection/types';
import type { DbDriverAlertSettings } from './dbTypes';

/** The alert behaviour that employers manage for each driver. */
export interface AlertSettings {
  sensitivity: Sensitivity;
  voiceEnabled: boolean;
  /** Alarm and voice volume, 0 to 1. */
  volume: number;
  vibrationEnabled: boolean;
  /** Low-quality live pictures of the driver are sent to the dashboard during trips. */
  livePictures: boolean;
}

/** Used when a driver has no row yet. Matches the database column defaults. */
export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  sensitivity: 'medium',
  voiceEnabled: true,
  volume: 0.8,
  vibrationEnabled: true,
  livePictures: false,
};

export const SENSITIVITIES: readonly Sensitivity[] = ['low', 'medium', 'high'];

export const SENSITIVITY_LABEL: Record<Sensitivity, string> = { low: 'Low', medium: 'Medium', high: 'High' };

export const SENSITIVITY_HINT: Record<Sensitivity, string> = {
  low: 'Fewer alerts and later warnings.',
  medium: 'Balanced. Recommended for most drivers.',
  high: 'Earlier warnings and more alerts.',
};

export function isSensitivity(value: unknown): value is Sensitivity {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ALERT_SETTINGS.volume;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

/** Row values to settings. Anything missing or out of range falls back to the default. */
export function settingsFromRow(row: Partial<Pick<DbDriverAlertSettings, 'sensitivity' | 'voice_enabled' | 'volume' | 'vibration_enabled' | 'live_pictures'>> | null | undefined): AlertSettings {
  if (!row) return { ...DEFAULT_ALERT_SETTINGS };
  return {
    sensitivity: isSensitivity(row.sensitivity) ? row.sensitivity : DEFAULT_ALERT_SETTINGS.sensitivity,
    voiceEnabled: typeof row.voice_enabled === 'boolean' ? row.voice_enabled : DEFAULT_ALERT_SETTINGS.voiceEnabled,
    volume: typeof row.volume === 'number' ? clampVolume(row.volume) : DEFAULT_ALERT_SETTINGS.volume,
    vibrationEnabled: typeof row.vibration_enabled === 'boolean' ? row.vibration_enabled : DEFAULT_ALERT_SETTINGS.vibrationEnabled,
    livePictures: row.live_pictures === true,
  };
}

/** Settings to the columns written by an upsert. */
export function rowFromSettings(driverId: string, settings: AlertSettings, updatedBy: string, now: Date = new Date()): DbDriverAlertSettings {
  return {
    driver_id: driverId,
    sensitivity: settings.sensitivity,
    voice_enabled: settings.voiceEnabled,
    volume: clampVolume(settings.volume),
    vibration_enabled: settings.vibrationEnabled,
    live_pictures: settings.livePictures,
    updated_at: now.toISOString(),
    updated_by: updatedBy,
  };
}

/** One line for the driver app, for example "Medium sensitivity, spoken warnings on, volume 80%, vibration on". */
export function describeAlertSettings(settings: Omit<AlertSettings, 'livePictures'>): string {
  const parts = [
    `${SENSITIVITY_LABEL[settings.sensitivity]} sensitivity`,
    settings.voiceEnabled ? 'spoken warnings on' : 'spoken warnings off',
    `volume ${Math.round(settings.volume * 100)}%`,
    settings.vibrationEnabled ? 'vibration on' : 'vibration off',
  ];
  return parts.join(', ');
}
