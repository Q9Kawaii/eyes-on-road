import type { DetectionEventType } from './types';

/** Longest minute number of a trip, matching the table check (48 hours). */
export const MAX_MINUTE = 2880;
export const MINUTE_MS = 60_000;
/** A gap between samples longer than this is not covered by either sample, like the engine's gap reset. */
export const MAX_HOLD_MS = 2000;
/** A final partial minute is kept only with at least this much sampled time. */
export const MIN_PARTIAL_MS = 20_000;
/** Blink rate needs at least this much sampled time with a rate available. */
export const MIN_BLINK_MS = 15_000;

/** Event types that count as a drowsiness alert in a minute. */
const DROWSY: ReadonlySet<DetectionEventType> = new Set(['EYES_CLOSED', 'MICROSLEEP', 'HEAD_NOD', 'FATIGUE']);

/** One row of the trip_minutes table, without the trip and driver ids. */
export interface MinuteRecord {
  /** Whole minutes since the trip started, 0 to 2880. */
  minute: number;
  /** ISO time the minute began. */
  at: string;
  /** Time weighted mean of the current fatigue score. */
  fatigue: number;
  /** Trip fatigue at the end of the minute. */
  tripFatigue: number;
  /** Closed share of the valid face frames, or null without a visible face. */
  perclos: number | null;
  /** Blinks per minute, or null while there was too little data. */
  blinkRate: number | null;
  yawns: number;
  /** EYES_CLOSED, MICROSLEEP, HEAD_NOD and FATIGUE events that started in the minute. */
  drowsyEvents: number;
  /** Share of the minute with a visible face, 0 to 1. */
  faceShare: number;
}

export interface MinuteSample {
  /** Monotonic milliseconds, the clock of the engine. */
  t: number;
  fatigue: number;
  tripFatigue: number;
  faceVisible: boolean;
  eyesClosed: boolean;
  blinkRate: number | null;
}

interface Acc {
  coveredMs: number;
  fatigueMs: number;
  faceMs: number;
  blinkMs: number;
  blinkSum: number;
  /** Every frame, with or without a face. */
  samples: number;
  /** Frames with a visible face. */
  frames: number;
  closedFrames: number;
  fatigueFrameSum: number;
  tripFatigue: number;
  yawns: number;
  drowsy: number;
}

function newAcc(): Acc {
  return { coveredMs: 0, fatigueMs: 0, faceMs: 0, blinkMs: 0, blinkSum: 0, samples: 0, frames: 0, closedFrames: 0, fatigueFrameSum: 0, tripFatigue: 0, yawns: 0, drowsy: 0 };
}

function num(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, num(value, min)));
}

/**
 * Turns the frame by frame readings of a trip into one record per whole minute. Pure: the caller supplies
 * the clock. Minutes are numbered from the trip start. A minute without samples gets no record.
 */
export class MinuteAggregator {
  private readonly accs = new Map<number, Acc>();
  private prev: MinuteSample | null = null;
  private readonly done = new Set<number>();
  private ready: MinuteRecord[] = [];

  /** `originMs` is the sample time of the trip start; `originEpochMs` the wall clock time of it. */
  constructor(
    private readonly originMs: number,
    private readonly originEpochMs: number,
  ) {}

  /** Adds the readings of one frame. They apply until the next frame, unless the gap is too long. */
  add(sample: MinuteSample): void {
    if (!Number.isFinite(sample.t)) return;
    const prev = this.prev;
    if (prev && sample.t > prev.t && sample.t - prev.t <= MAX_HOLD_MS) this.cover(prev, sample.t);
    const minute = this.minuteOf(sample.t);
    if (minute !== null) {
      const acc = this.acc(minute);
      acc.samples += 1;
      if (sample.faceVisible) {
        acc.frames += 1;
        if (sample.eyesClosed) acc.closedFrames += 1;
      }
      acc.fatigueFrameSum += clamp(sample.fatigue, 0, 100);
      acc.tripFatigue = clamp(sample.tripFatigue, 0, 100);
      this.release(minute);
    }
    this.prev = sample;
  }

  /** Counts an event that started at time t. Events outside any sampled minute are not recorded. */
  noteEvent(type: DetectionEventType, t: number): void {
    const isYawn = type === 'YAWN';
    if (!isYawn && !DROWSY.has(type)) return;
    const minute = this.minuteOf(t);
    if (minute === null) return;
    // A late report of a minute that is already closed is counted in the oldest minute still open.
    const target = this.done.has(minute) ? this.oldestOpen() : minute;
    if (target === null) return;
    const acc = this.acc(target);
    if (isYawn) acc.yawns += 1;
    else acc.drowsy += 1;
  }

  /** Records of the minutes that finished since the last call. */
  take(): MinuteRecord[] {
    const out = this.ready;
    this.ready = [];
    return out;
  }

  /**
   * Ends the trip at time t and returns everything not yet taken. The final partial minute is kept only
   * with at least 20 s of samples.
   */
  finish(endT: number): MinuteRecord[] {
    const endMinute = this.minuteOf(endT) ?? MAX_MINUTE + 1;
    for (const minute of [...this.accs.keys()].sort((a, b) => a - b)) {
      const acc = this.accs.get(minute);
      if (!acc) continue;
      if (minute < endMinute) this.emit(minute, acc, MINUTE_MS);
      else if (acc.coveredMs >= MIN_PARTIAL_MS) this.emit(minute, acc, Math.max(acc.coveredMs, Math.min(MINUTE_MS, endT - (this.originMs + minute * MINUTE_MS))));
    }
    this.accs.clear();
    return this.take();
  }

  private minuteOf(t: number): number | null {
    if (!Number.isFinite(t)) return null;
    const minute = Math.floor(Math.max(0, t - this.originMs) / MINUTE_MS);
    return minute > MAX_MINUTE ? null : minute;
  }

  private acc(minute: number): Acc {
    let acc = this.accs.get(minute);
    if (!acc) {
      acc = newAcc();
      this.accs.set(minute, acc);
    }
    return acc;
  }

  private oldestOpen(): number | null {
    let oldest = Number.POSITIVE_INFINITY;
    for (const minute of this.accs.keys()) if (!this.done.has(minute)) oldest = Math.min(oldest, minute);
    return Number.isFinite(oldest) ? oldest : null;
  }

  /** Spreads the interval from the previous sample to `to` over the minutes it spans. */
  private cover(prev: MinuteSample, to: number): void {
    let from = prev.t;
    while (from < to) {
      const minute = this.minuteOf(from);
      if (minute === null) return;
      const end = Math.min(to, this.originMs + (minute + 1) * MINUTE_MS);
      const span = end > from ? end - from : to - from;
      const acc = this.acc(minute);
      acc.coveredMs += span;
      acc.fatigueMs += clamp(prev.fatigue, 0, 100) * span;
      if (prev.faceVisible) acc.faceMs += span;
      if (prev.blinkRate !== null && Number.isFinite(prev.blinkRate)) {
        acc.blinkMs += span;
        acc.blinkSum += prev.blinkRate * span;
      }
      from = end;
    }
  }

  /** Closes every minute before the current one. */
  private release(current: number): void {
    for (const minute of [...this.accs.keys()].sort((a, b) => a - b)) {
      if (minute >= current) break;
      const acc = this.accs.get(minute);
      if (acc) this.emit(minute, acc, MINUTE_MS);
      this.accs.delete(minute);
    }
  }

  private emit(minute: number, acc: Acc, spanMs: number): void {
    // Events without a single sample in the minute do not make a row: no calm data is invented.
    if (this.done.has(minute) || acc.samples === 0) return;
    this.done.add(minute);
    const fatigue = acc.coveredMs > 0 ? acc.fatigueMs / acc.coveredMs : acc.fatigueFrameSum / acc.samples;
    this.ready.push({
      minute,
      at: new Date(this.originEpochMs + minute * MINUTE_MS).toISOString(),
      fatigue: Math.round(clamp(fatigue, 0, 100)),
      tripFatigue: Math.round(clamp(acc.tripFatigue, 0, 100)),
      perclos: acc.frames > 0 ? Math.round(clamp(acc.closedFrames / acc.frames, 0, 1) * 1000) / 1000 : null,
      blinkRate: acc.blinkMs >= MIN_BLINK_MS ? Math.round(clamp(acc.blinkSum / acc.blinkMs, 0, 200) * 10) / 10 : null,
      yawns: Math.round(clamp(acc.yawns, 0, 32767)),
      drowsyEvents: Math.round(clamp(acc.drowsy, 0, 32767)),
      faceShare: Math.round(clamp(acc.faceMs / Math.max(1, spanMs), 0, 1) * 1000) / 1000,
    });
  }
}
