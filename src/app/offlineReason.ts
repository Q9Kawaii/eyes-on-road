import type { OfflinePeriod } from './connectivity';

/** A best guess at why the phone had no connection. */
export type OfflineCause = 'no_network' | 'weak_signal' | 'app_in_background' | 'battery_saver' | 'unknown';

/** What the browser reported about the connection at one moment. Every field may be missing. */
export interface NetSample {
  t: number;
  /** navigator.connection.type, for example 'wifi' or 'cellular'. */
  connection?: string;
  /** navigator.connection.effectiveType, for example '4g' or '2g'. */
  effectiveType?: string;
  /** navigator.connection.downlink in megabits per second. */
  downlink?: number;
  /** Battery level, 0 to 1. */
  battery?: number;
  charging?: boolean;
  /** Whether the page was visible. */
  visible: boolean;
}

/** Samples are kept this long before a period starts. */
export const SAMPLE_WINDOW_MS = 60_000;
/** Samples are taken at most this often. */
export const SAMPLE_EVERY_MS = 5000;
/** Below this downlink, in megabits per second, the connection is called weak. */
export const WEAK_DOWNLINK = 0.4;
/** A downlink that fell to this share of its recent best, or less, counts as falling. */
export const FALLING_SHARE = 0.4;
/** Battery levels at or below this, unplugged, are guessed to have battery saver on. */
export const SAVER_LEVEL = 0.15;
/** At least this share of the period spent hidden counts as being in the background. */
export const BACKGROUND_SHARE = 0.5;

export interface HiddenSpan {
  startMs: number;
  /** Null while still hidden. */
  endMs: number | null;
}

export interface OfflineEvidence {
  period: OfflinePeriod;
  /** Samples taken before and at the start of the period, oldest first. */
  samples: readonly NetSample[];
  hidden: readonly HiddenSpan[];
}

export interface OfflineAssessment {
  cause: OfflineCause;
  /** The last sample taken at or before the start, if any. */
  before: NetSample | null;
  /** The page was visible when the period began. */
  visibleAtStart: boolean;
}

function hiddenShare(period: OfflinePeriod, spans: readonly HiddenSpan[]): number {
  if (period.durationMs <= 0) return 0;
  let hidden = 0;
  for (const span of spans) {
    const from = Math.max(span.startMs, period.startMs);
    const to = Math.min(span.endMs ?? period.endMs, period.endMs);
    if (to > from) hidden += to - from;
  }
  return hidden / period.durationMs;
}

function hiddenAt(t: number, spans: readonly HiddenSpan[]): boolean {
  return spans.some((span) => t >= span.startMs && (span.endMs === null || t < span.endMs));
}

function weakBefore(samples: readonly NetSample[]): boolean {
  const last = samples[samples.length - 1];
  if (!last) return false;
  if (last.effectiveType === 'slow-2g' || last.effectiveType === '2g') return true;
  if (last.downlink !== undefined && last.downlink < WEAK_DOWNLINK) return true;
  const best = Math.max(0, ...samples.map((s) => s.downlink ?? 0));
  return last.downlink !== undefined && best > 0 && last.downlink <= best * FALLING_SHARE && last.downlink < 1.5;
}

/**
 * Guesses the reason for an offline period from what was seen just before and during it. In order:
 * hidden for most of it (the page cannot use the network reliably), a weak or falling signal before the drop,
 * a low unplugged battery (battery saver cannot be read, so this is a guess), the browser saying it is offline,
 * and otherwise unknown (for example the server was unreachable while the phone said it was online).
 */
export function assessOffline(evidence: OfflineEvidence): OfflineAssessment {
  const { period, samples, hidden } = evidence;
  const before = [...samples].reverse().find((s) => s.t <= period.startMs) ?? null;
  const usable = samples.filter((s) => s.t <= period.startMs && period.startMs - s.t <= SAMPLE_WINDOW_MS);
  const visibleAtStart = !hiddenAt(period.startMs, hidden) && (before?.visible ?? true);

  let cause: OfflineCause;
  if (!visibleAtStart || hiddenShare(period, hidden) >= BACKGROUND_SHARE) cause = 'app_in_background';
  else if (weakBefore(usable)) cause = 'weak_signal';
  else if (before?.battery !== undefined && before.battery <= SAVER_LEVEL && before.charging === false) cause = 'battery_saver';
  else if (period.reason === 'browser') cause = 'no_network';
  else cause = 'unknown';
  return { cause, before, visibleAtStart };
}

/** Event metrics: numbers and short text only. */
export function offlineMetrics(period: OfflinePeriod, assessment: OfflineAssessment): Record<string, number | string> {
  const { before, cause, visibleAtStart } = assessment;
  const metrics: Record<string, number | string> = {
    reason: cause,
    detected: period.reason === 'browser' ? 'browser_offline' : 'server_unreachable',
    visible: visibleAtStart ? 1 : 0,
  };
  if (before?.connection) metrics.connection = before.connection;
  if (before?.effectiveType) metrics.effectiveType = before.effectiveType;
  if (before?.downlink !== undefined) metrics.downlink = Math.round(before.downlink * 100) / 100;
  if (before?.battery !== undefined) metrics.battery = Math.round(before.battery * 100);
  if (before?.charging !== undefined) metrics.charging = before.charging ? 1 : 0;
  return metrics;
}

/** The subset of navigator.connection that is read. */
export interface ConnectionLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
}

/** Keeps the recent samples and the hidden spans of a trip, and builds the assessment when a period ends. */
export class NetworkHistory {
  private samples: NetSample[] = [];
  private hidden: HiddenSpan[] = [];
  private lastSampleAt = Number.NEGATIVE_INFINITY;

  /** Adds a sample unless one was taken very recently. `force` takes it anyway, for example on a connection change. */
  sample(t: number, input: Omit<NetSample, 't'>, force = false): void {
    if (!force && t - this.lastSampleAt < SAMPLE_EVERY_MS) return;
    this.lastSampleAt = t;
    this.samples.push({ t, ...input });
    const cutoff = t - SAMPLE_WINDOW_MS * 2;
    this.samples = this.samples.filter((s) => s.t >= cutoff);
  }

  hide(t: number): void {
    if (this.hidden[this.hidden.length - 1]?.endMs === null) return;
    this.hidden.push({ startMs: t, endMs: null });
  }

  show(t: number): void {
    const last = this.hidden[this.hidden.length - 1];
    if (last && last.endMs === null) last.endMs = t;
  }

  assess(period: OfflinePeriod): OfflineAssessment {
    const result = assessOffline({ period, samples: this.samples, hidden: this.hidden });
    // Spans that ended before the period cannot matter for later ones either.
    this.hidden = this.hidden.filter((span) => span.endMs === null || span.endMs >= period.startMs - SAMPLE_WINDOW_MS);
    return result;
  }
}

/** Reads the connection fields that exist, leaving out the rest. */
export function readConnection(connection: ConnectionLike | undefined): Pick<NetSample, 'connection' | 'effectiveType' | 'downlink'> {
  const out: Pick<NetSample, 'connection' | 'effectiveType' | 'downlink'> = {};
  if (!connection) return out;
  if (typeof connection.type === 'string') out.connection = connection.type;
  if (typeof connection.effectiveType === 'string') out.effectiveType = connection.effectiveType;
  if (typeof connection.downlink === 'number' && Number.isFinite(connection.downlink)) out.downlink = connection.downlink;
  return out;
}
