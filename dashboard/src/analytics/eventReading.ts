import type { DbEvent } from '../../../src/shared/dbTypes';
import { labelOf } from './eventCategories';

type Metrics = DbEvent['metrics'];

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Clock time such as 09:27:14 in the viewer's time zone, or in the given zone (used by tests). */
export function formatClock(time: number | string, timeZone?: string): string {
  const at = typeof time === 'number' ? time : Date.parse(time);
  if (!Number.isFinite(at)) return '';
  const key = timeZone ?? '';
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) });
    formatters.set(key, formatter);
  }
  return formatter.format(at);
}

/** Short clock time without seconds, such as 09:31. */
export function formatClockShort(time: number | string, timeZone?: string): string {
  return formatClock(time, timeZone).slice(0, 5);
}

/** "2 min 10 s", "45 s", "1.5 s", "800 ms" or "1 h 02 min". */
export function formatSpan(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 s';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 10_000) return `${(Math.round(ms / 100) / 10).toString()} s`;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

export function levelText(level: number): string {
  return level >= 1 ? `Level ${level}` : 'Info';
}

function num(metrics: Metrics, key: string): number | null {
  const value = metrics[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function text(metrics: Metrics, key: string): string | null {
  const value = metrics[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

const OFFLINE_REASONS: Record<string, string> = {
  no_network: 'no network',
  weak_signal: 'likely weak signal',
  app_in_background: 'the app was in the background',
  battery_saver: 'battery saver may have limited the connection',
  unknown: 'reason unknown',
};

const HIDDEN_CAUSES: Record<string, string> = {
  screen_off: 'screen turned off',
  other_app: 'another app was in front',
  unknown: 'reason unknown',
};

const PAUSE_CAUSES: Record<string, string> = {
  background: 'app in the background',
  call: 'during a possible phone call',
  camera: 'camera unavailable',
  stalled: 'detection stopped responding',
};

const RECOVERY_STEPS: Record<string, string> = {
  restart_loop: 'restarted detection',
  reload_models: 'reloaded the face model',
  restart_camera: 'reopened the camera',
};

function connectionText(metrics: Metrics): string | null {
  const type = text(metrics, 'effectiveType');
  const link = text(metrics, 'connection');
  const kind = type ? (/^\dg$/i.test(type) ? type.toUpperCase() : type) : link === 'wifi' ? 'Wi-Fi' : link;
  const speed = num(metrics, 'downlink');
  const parts = [kind, speed === null ? null : `${Number(speed.toFixed(1))} Mbps before`].filter((p): p is string => p !== null && p !== '');
  return parts.length > 0 ? parts.join(', ') : null;
}

function batteryText(metrics: Metrics): string | null {
  const level = num(metrics, 'battery');
  if (level === null) return null;
  // The app may send a 0 to 1 fraction or a percentage.
  const percent = level <= 1 ? Math.round(level * 100) : Math.round(level);
  const charging = metrics.charging === 1 || metrics.charging === '1' || metrics.charging === 'true';
  return `battery ${percent}%${charging ? ', charging' : ''}`;
}

/**
 * A plain sentence for an event, built from its type, duration and whatever metrics the driver app sent.
 * Every metric is optional: events from older app versions still read well.
 */
export function describeEvent(event: Pick<DbEvent, 'type' | 'duration_ms' | 'metrics'>): string {
  const metrics = event.metrics ?? {};
  const span = event.duration_ms > 0 ? ` ${formatSpan(event.duration_ms)}` : '';
  const name = labelOf(event.type);
  const extras: string[] = [];
  const detail: string | null = (() => {
    switch (event.type) {
      case 'OFFLINE': {
        const reason = text(metrics, 'reason');
        if (reason) extras.push(OFFLINE_REASONS[reason] ?? reason.replaceAll('_', ' '));
        return connectionText(metrics);
      }
      case 'TAMPER_APP_HIDDEN': {
        const cause = text(metrics, 'cause');
        if (cause) extras.push(HIDDEN_CAUSES[cause] ?? cause.replaceAll('_', ' '));
        const lock = num(metrics, 'wakeLock');
        if (lock !== null) extras.push(lock >= 1 ? 'screen was being kept awake' : 'screen was not being kept awake');
        return null;
      }
      case 'MONITORING_PAUSED': {
        const cause = text(metrics, 'cause');
        if (cause) extras.push(PAUSE_CAUSES[cause] ?? cause.replaceAll('_', ' '));
        const resumed = num(metrics, 'resumed');
        if (resumed !== null) extras.push(resumed >= 1 ? 'resumed automatically' : 'not resumed before the trip ended');
        const recovery = text(metrics, 'recovery');
        if (recovery) {
          const steps = recovery.split(',').map((s) => s.trim()).filter(Boolean).map((s) => RECOVERY_STEPS[s] ?? s.replaceAll('_', ' '));
          extras.push(`the app ${steps.join(', then ')}`);
        }
        return null;
      }
      case 'PHONE_CALL': {
        const signals = text(metrics, 'signals');
        if (signals) extras.push(`signals: ${signals.split(',').map((s) => s.trim().replaceAll('_', ' ')).filter(Boolean).join(', ')}`);
        return null;
      }
      default:
        return null;
    }
  })();
  const head = extras.length > 0 ? `${name}${span}, ${extras[0]}` : `${name}${span}`;
  const rest = [...extras.slice(1)];
  let sentence = detail ? `${head} (${detail})` : head;
  if (rest.length > 0) sentence += `, ${rest.join(', ')}`;
  const battery = batteryText(metrics);
  if (battery) sentence += `, ${battery}`;
  return sentence;
}
