import type { Baseline } from '../detection/types';
import { BASELINE_VERSION, getDb, type AppSettings, type LocalProfile, type StoredBaseline } from './db';

export const DEFAULT_SETTINGS: AppSettings = {
  sensitivity: 'medium',
  voiceEnabled: true,
  volume: 0.8,
  vibrationEnabled: true,
  livePictures: false,
  cameraDeviceId: null,
  driveTheme: 'auto',
};

/** Bump when the consent text changes materially so drivers are asked again. Version 3 added opt-in live pictures. */
export const CONSENT_VERSION = 3;

export const EMPTY_PROFILE: LocalProfile = { driverName: '', consentAt: null, consentVersion: 0 };

export async function loadSettings(): Promise<AppSettings> {
  const stored = (await (await getDb()).get('settings', 'app')) as Partial<AppSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await loadSettings()), ...patch };
  await (await getDb()).put('settings', next, 'app');
  return next;
}

export interface BaselineLookup {
  /** The stored baseline, or null when there is none or it is too old to be used. */
  baseline: StoredBaseline | null;
  /** True when a baseline exists but was made with an older schema, so a new calibration is needed. */
  outdated: boolean;
}

export function isBaselineCurrent(stored: StoredBaseline): boolean {
  return (stored.version ?? 1) >= BASELINE_VERSION;
}

export async function lookupBaseline(): Promise<BaselineLookup> {
  const stored = (await (await getDb()).get('settings', 'baseline')) as StoredBaseline | undefined;
  if (!stored) return { baseline: null, outdated: false };
  return isBaselineCurrent(stored) ? { baseline: stored, outdated: false } : { baseline: null, outdated: true };
}

/** An outdated baseline is treated as missing, so the app asks for a new calibration. */
export async function loadBaseline(): Promise<StoredBaseline | null> {
  return (await lookupBaseline()).baseline;
}

export async function saveBaseline(baseline: Baseline, now: Date = new Date()): Promise<void> {
  const value: StoredBaseline = { baseline, version: BASELINE_VERSION, calibratedAt: now.toISOString() };
  await (await getDb()).put('settings', value, 'baseline');
}

export async function clearBaseline(): Promise<void> {
  await (await getDb()).delete('settings', 'baseline');
}

export async function loadProfile(): Promise<LocalProfile> {
  return (await (await getDb()).get('profile', 'local')) ?? EMPTY_PROFILE;
}

export async function saveProfile(patch: Partial<LocalProfile>): Promise<LocalProfile> {
  const next = { ...(await loadProfile()), ...patch };
  await (await getDb()).put('profile', next, 'local');
  return next;
}

export function hasValidConsent(profile: LocalProfile): boolean {
  return profile.consentAt !== null && profile.consentVersion >= CONSENT_VERSION;
}

/** Records acceptance of the consent text with the current time. */
export async function recordConsent(now: Date = new Date()): Promise<LocalProfile> {
  return saveProfile({ consentAt: now.toISOString(), consentVersion: CONSENT_VERSION });
}
