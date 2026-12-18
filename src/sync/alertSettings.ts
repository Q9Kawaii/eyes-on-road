import type { SupabaseClient } from '@supabase/supabase-js';
import { rowFromSettings, settingsFromRow, type AlertSettings } from '../shared/alertSettings';
import type { DbDriverAlertSettings } from '../shared/dbTypes';
import { getSupabase } from './supabase';

const COLUMNS = 'driver_id, sensitivity, voice_enabled, volume, vibration_enabled, live_pictures, updated_at, updated_by';

/** Alert settings of one driver together with who changed them last. Both are null for a driver without a row. */
export interface StoredAlertSettings {
  settings: AlertSettings;
  /** True when a row exists. False means the defaults apply. */
  explicit: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** Reads and writes driver_alert_settings through the signed-in session. Row level security decides who may do what. */
export class AlertSettingsApi {
  constructor(private readonly client: SupabaseClient | null = getSupabase()) {}

  /** Settings of a driver. Rejects when the request fails, so callers can keep a cached value. */
  async load(driverId: string): Promise<StoredAlertSettings> {
    if (!this.client) throw new Error('This build is not connected to a backend.');
    const { data, error } = await this.client.from('driver_alert_settings').select(COLUMNS).eq('driver_id', driverId).maybeSingle<DbDriverAlertSettings>();
    if (error) throw new Error(error.message);
    return {
      settings: settingsFromRow(data),
      explicit: data !== null,
      updatedAt: data?.updated_at ?? null,
      updatedBy: data?.updated_by ?? null,
    };
  }

  /** Name of a company member, or null when it cannot be read. */
  async nameOf(userId: string): Promise<string | null> {
    if (!this.client) return null;
    const { data } = await this.client.from('profiles').select('full_name, email').eq('id', userId).maybeSingle<{ full_name: string | null; email: string | null }>();
    return data?.full_name || data?.email || null;
  }

  /** Creates or replaces the settings of a driver. */
  async save(driverId: string, settings: AlertSettings, updatedBy: string): Promise<StoredAlertSettings> {
    if (!this.client) throw new Error('This build is not connected to a backend.');
    const row = rowFromSettings(driverId, settings, updatedBy);
    const { error } = await this.client.from('driver_alert_settings').upsert(row, { onConflict: 'driver_id' });
    if (error) throw new Error(error.message);
    return { settings: settingsFromRow(row), explicit: true, updatedAt: row.updated_at, updatedBy };
  }
}
