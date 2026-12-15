import type { DetectionEventType } from './types';

/**
 * Trip fatigue: evidence of tiredness that builds up over a drive and fades slowly, so a driver who
 * yawned four times and then stopped is still recognised as tired.
 *
 * All weights and thresholds below are STARTING VALUES. They are plausible but not validated against
 * real drives and should be tuned once data from real trips exists.
 */
export const TRIP_FATIGUE = {
  /** Evidence halves every 30 minutes while driving. */
  halfLifeMs: 30 * 60_000,
  /** score = 100 * (1 - exp(-evidence / scale)). */
  scale: 60,
  /** Evidence added once per event. FATIGUE adds nothing because its causes are counted already. */
  yawn: 8,
  eyesClosed: 15,
  microsleep: 30,
  headNod: 12,
  /** PERCLOS above `perclosStart` adds evidence, linearly up to `perclosMaxPerMin` points per minute at `perclosFull`. */
  perclosStart: 0.12,
  perclosFull: 0.3,
  perclosMaxPerMin: 6,
  /** A gap between samples longer than this adds no PERCLOS evidence (the engine restarts its timers too). */
  maxSampleGapMs: 2000,
  /** Trip fatigue at or above this lowers the FATIGUE thresholds. */
  elevatedAt: 50,
  /** Time away from driving counts faster than driving does: rest helps. */
  carryHalfLifeMs: 15 * 60_000,
  /** Stored evidence above this is treated as corrupt. */
  maxStoredEvidence: 5000,
  /** Event contributions older than this have decayed below 0.5 % and are forgotten. */
  forgetAfterMs: 8 * 30 * 60_000,
} as const;

/** Lowered FATIGUE thresholds that apply while trip fatigue is elevated. Level 2 does not change. */
export const EARLY_WARNING = {
  perclosLevel1: 0.15,
  perclosRelease: 0.12,
  yawnsForFatigue: 2,
} as const;

const EVENT_EVIDENCE: Partial<Record<DetectionEventType, number>> = {
  YAWN: TRIP_FATIGUE.yawn,
  EYES_CLOSED: TRIP_FATIGUE.eyesClosed,
  MICROSLEEP: TRIP_FATIGUE.microsleep,
  HEAD_NOD: TRIP_FATIGUE.headNod,
};

/** Evidence one event of this type adds, 0 for types that add none. */
export function evidenceFor(type: DetectionEventType): number {
  return EVENT_EVIDENCE[type] ?? 0;
}

/** Evidence per minute for a PERCLOS value: 0 up to the start, then linear to the maximum. */
export function perclosEvidencePerMin(perclos: number): number {
  const { perclosStart, perclosFull, perclosMaxPerMin } = TRIP_FATIGUE;
  const share = (perclos - perclosStart) / (perclosFull - perclosStart);
  return perclosMaxPerMin * Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0));
}

/** 0 to 100 from accumulated evidence. */
export function scoreFromEvidence(evidence: number): number {
  if (!Number.isFinite(evidence) || evidence <= 0) return 0;
  return Math.min(100, 100 * (1 - Math.exp(-evidence / TRIP_FATIGUE.scale)));
}

function decay(elapsedMs: number, halfLifeMs: number): number {
  return elapsedMs > 0 ? 2 ** (-elapsedMs / halfLifeMs) : 1;
}

interface Member {
  weight: number;
  flagged: boolean;
}

/** Events that belong to one closure of the eyes count once, at the weight of the most serious one. */
interface Group {
  at: number;
  members: Map<string, Member>;
}

/** Accumulating, decaying trip fatigue. Pure: every time comes from the caller. */
export class TripFatigue {
  /** Evidence not tied to an event: carried over from earlier and from PERCLOS. */
  private base: number;
  private baseT: number | null = null;
  private lastT: number | null = null;
  private readonly groups = new Map<string, Group>();
  private readonly groupOf = new Map<string, string>();

  constructor(carried = 0) {
    this.base = Number.isFinite(carried) && carried > 0 ? carried : 0;
  }

  /**
   * Advances to time t. `perclos` is the current value, or null before the PERCLOS warm-up is complete.
   * Decay follows the elapsed time, gaps included; a gap never adds PERCLOS evidence.
   */
  update(t: number, perclos: number | null): void {
    if (this.baseT === null) {
      this.baseT = t;
      this.lastT = t;
      return;
    }
    const dt = Math.max(0, t - (this.lastT ?? t));
    this.advanceBase(t);
    if (perclos !== null && dt > 0 && dt <= TRIP_FATIGUE.maxSampleGapMs) {
      this.base += (perclosEvidencePerMin(perclos) * dt) / 60_000;
    }
    this.lastT = t;
  }

  /**
   * Counts an event once. `group` joins events of one closure of the eyes: an EYES_CLOSED that escalates
   * to MICROSLEEP totals 30, not 45. Without a group the event stands alone.
   */
  addEvent(id: string, type: DetectionEventType, t: number, group?: string): void {
    const weight = evidenceFor(type);
    if (weight <= 0 || this.groupOf.has(id)) return;
    const key = group ?? id;
    let entry = this.groups.get(key);
    if (!entry) {
      entry = { at: t, members: new Map() };
      this.groups.set(key, entry);
    }
    entry.members.set(id, { weight, flagged: false });
    this.groupOf.set(id, key);
    this.forgetOld(t);
  }

  /** Removes what remains of the event's contribution. Returns false for an event that added nothing. */
  markFalseAlarm(id: string): boolean {
    const key = this.groupOf.get(id);
    const member = key === undefined ? undefined : this.groups.get(key)?.members.get(id);
    if (!member) return false;
    member.flagged = true;
    return true;
  }

  /** Accumulated evidence at time t. */
  evidence(t: number): number {
    let total = this.base > 0 ? this.base * decay(t - (this.baseT ?? t), TRIP_FATIGUE.halfLifeMs) : 0;
    for (const group of this.groups.values()) {
      total += groupAmount(group) * decay(t - group.at, TRIP_FATIGUE.halfLifeMs);
    }
    return total;
  }

  /** Trip fatigue at time t, 0 to 100. */
  score(t: number): number {
    return scoreFromEvidence(this.evidence(t));
  }

  /** True at or above the level that lowers the FATIGUE thresholds. */
  elevated(t: number): boolean {
    return this.score(t) >= TRIP_FATIGUE.elevatedAt;
  }

  private advanceBase(t: number): void {
    if (this.baseT !== null && t > this.baseT) {
      this.base *= decay(t - this.baseT, TRIP_FATIGUE.halfLifeMs);
      this.baseT = t;
    }
  }

  private forgetOld(t: number): void {
    if (this.groups.size < 64) return;
    for (const [key, group] of this.groups) {
      if (t - group.at <= TRIP_FATIGUE.forgetAfterMs) continue;
      for (const id of group.members.keys()) this.groupOf.delete(id);
      this.groups.delete(key);
    }
  }
}

function groupAmount(group: Group): number {
  let amount = 0;
  for (const member of group.members.values()) if (!member.flagged) amount = Math.max(amount, member.weight);
  return amount;
}

/** What is kept on the device between trips. */
export interface CarryOver {
  driverId: string;
  evidence: number;
  /** Epoch milliseconds when the evidence was measured. */
  at: number;
}

export function makeCarryOver(driverId: string, evidence: number, nowEpochMs: number): CarryOver {
  return { driverId, evidence: Number.isFinite(evidence) ? Math.max(0, evidence) : 0, at: nowEpochMs };
}

/**
 * Evidence to start a trip with. Only the same driver's earlier evidence counts, decayed for the time
 * since at the faster rest rate. Missing, malformed or future-dated data gives 0.
 */
export function restoreCarryOver(raw: unknown, driverId: string | null, nowEpochMs: number): number {
  if (!driverId || typeof raw !== 'object' || raw === null) return 0;
  const { driverId: owner, evidence, at } = raw as Record<string, unknown>;
  if (owner !== driverId) return 0;
  if (typeof evidence !== 'number' || !Number.isFinite(evidence) || evidence <= 0 || evidence > TRIP_FATIGUE.maxStoredEvidence) return 0;
  if (typeof at !== 'number' || !Number.isFinite(at) || !Number.isFinite(nowEpochMs) || at > nowEpochMs) return 0;
  const left = evidence * decay(nowEpochMs - at, TRIP_FATIGUE.carryHalfLifeMs);
  return left < 0.01 ? 0 : left;
}
