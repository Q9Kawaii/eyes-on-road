import { isBlocked, isLowLight } from '../vision/frameQuality';
import { COOLDOWN_MS, LOOK_PHONE, RULES, SENSITIVITY_FACTOR } from './config';
import { blinkLimit, earHardLimit, earSoftLimit, readEyes, type ClosedBy } from './eyes';
import { createEngineDebugState, type EngineDebugState } from './debug';
import { fatigueTarget } from './fatigueScore';
import { readLookAtPhone, type LookAtPhoneReading } from './lookAtPhone';
import { Perclos } from './perclos';
import { PhoneUseDetector } from './phoneUse';
import { Sustain } from './sustain';
import { EARLY_WARNING, TripFatigue } from './tripFatigue';
import type {
  FaceMetrics,
  AlertLevel,
  Baseline,
  DetectionEvent,
  DetectionEventType,
  EngineStatus,
  FrameLight,
  FrameSample,
  Sensitivity,
} from './types';

export interface EngineOptions {
  tripId: string;
  baseline: Baseline;
  sensitivity?: Sensitivity;
  /** Wall-clock epoch ms corresponding to sample time 0. Defaults to now at the first sample. */
  epochOffsetMs?: number;
  createId?: () => string;
  /** Trip fatigue evidence carried over from an earlier trip of the same driver, already decayed for the time off. */
  carriedEvidence?: number;
}

export interface EngineUpdate {
  /** Events that began during this update (alarms should fire for these). */
  started: readonly DetectionEvent[];
  /** Events that finished during this update, with final durationMs. Instant events appear in both lists. */
  ended: readonly DetectionEvent[];
}

export interface TripSummary {
  fatigueMax: number;
  fatigueAvg: number;
  alertCount: number;
}

interface ActiveEvent {
  event: DetectionEvent;
  onset: number;
}

const NO_EVENTS: readonly DetectionEvent[] = [];
const NO_UPDATE: EngineUpdate = { started: NO_EVENTS, ended: NO_EVENTS };

/** Contribution of each event type to the fatigue score's event term. */
const EVENT_WEIGHT: Partial<Record<DetectionEventType, number>> = {
  EYES_CLOSED: 1,
  MICROSLEEP: 3,
  HEAD_NOD: 1.5,
  FATIGUE: 1,
};

const SCORE_TIME_CONSTANT_MS = 4000;

interface DebugInputs {
  face: FrameSample['face'];
  eyesClosed: boolean;
  closedBy: ClosedBy;
  closedMs: number;
  earThreshold: number;
  marThreshold: number;
  mouthOpen: boolean;
  yawnMs: number;
  nodMs: number;
  away: boolean;
  awayMs: number;
  look: LookAtPhoneReading;
  lookMs: number;
  noFaceMs: number;
  blockedMs: number;
  blockedNow: boolean;
  lowNow: boolean;
}

/**
 * Pure, deterministic detection state machine. It performs no I/O and reads no
 * clock: every time value comes from the sample timestamps.
 */
export class DetectionEngine {
  private readonly tripId: string;
  private baseline: Baseline;
  private readonly createId: () => string;
  private epochOffsetMs: number | null;
  private factor: number;

  private readonly active = new Map<DetectionEventType, ActiveEvent>();
  private readonly lastEndedAt = new Map<DetectionEventType, number>();

  private readonly closed = new Sustain(RULES.releaseHoldMs);
  private readonly yawn = new Sustain(RULES.releaseHoldMs);
  private readonly nod = new Sustain(RULES.releaseHoldMs);
  private readonly lookAway = new Sustain(RULES.releaseHoldMs);
  private readonly lookPhone = new Sustain(RULES.releaseHoldMs);
  private readonly noFace = new Sustain(RULES.releaseHoldMs);
  private readonly blocked = new Sustain(RULES.releaseHoldMs);
  private readonly lowLight = new Sustain(RULES.releaseHoldMs);
  private readonly perclos = new Perclos();
  private phone: PhoneUseDetector;

  private lastLight: FrameLight | null = null;
  private lowLightFired = false;
  private readonly blinks: number[] = [];
  private readonly yawns: number[] = [];
  /** Yawns up to this time have already raised a FATIGUE alert; only later ones count towards the next. */
  private yawnsUsedUntil = Number.NEGATIVE_INFINITY;
  private readonly trip: TripFatigue;
  /** The open FATIGUE event began under the lowered early-warning thresholds. */
  private fatigueEarly = false;
  /** Yawn times kept for display; unlike `yawns` it is not cleared when fatigue fires. */
  private readonly yawnLog: number[] = [];
  private readonly weighted: { t: number; weight: number }[] = [];
  private weightSum = 0;

  private lastT: number | null = null;
  private score = 0;
  private scoreMax = 0;
  private scoreTimeSum = 0;
  private timeSum = 0;
  private alerts = 0;
  private latest: DetectionEvent | null = null;

  /** Smoothed time between frames, 0 before the second frame. */
  private frameMs = 0;
  /** Time in the current head drop with the eyes closing or blinking, for the nod rule. */
  private nodEyesMs = 0;
  private bobState: 'up' | 'down' | 'long' = 'up';
  private bobSince = 0;
  private readonly bobs: number[] = [];

  private blinkTotal = 0;
  private lastBlinkMs = 0;
  private lastClosureMs = 0;
  private blinkLatchUntil = Number.NEGATIVE_INFINITY;
  private closedLatchUntil = Number.NEGATIVE_INFINITY;
  private readonly dbg: EngineDebugState = createEngineDebugState();

  private started: DetectionEvent[] | null = null;
  private ended: DetectionEvent[] | null = null;

  constructor(options: EngineOptions) {
    this.tripId = options.tripId;
    this.baseline = options.baseline;
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.epochOffsetMs = options.epochOffsetMs ?? null;
    this.factor = SENSITIVITY_FACTOR[options.sensitivity ?? 'medium'];
    this.trip = new TripFatigue(options.carriedEvidence ?? 0);
    this.phone = new PhoneUseDetector(RULES.phoneMs * this.factor, RULES.phoneWindowMs);
  }

  /** Swaps the calibration in place, for example after the driver recalibrated during a trip. */
  setBaseline(baseline: Baseline): void {
    this.baseline = baseline;
  }

  setSensitivity(sensitivity: Sensitivity): void {
    this.factor = SENSITIVITY_FACTOR[sensitivity];
    this.phone = new PhoneUseDetector(RULES.phoneMs * this.factor, RULES.phoneWindowMs);
  }

  /** Processes one frame and reports events that started or ended. */
  update(sample: FrameSample): EngineUpdate {
    const t = sample.t;
    this.epochOffsetMs ??= Date.now() - t;
    this.started = null;
    this.ended = null;

    if (this.lastT !== null && t - this.lastT > RULES.gapResetMs) this.restart(this.lastT);
    const dt = this.lastT === null ? 0 : Math.max(0, t - this.lastT);
    this.lastT = t;

    if (sample.light) this.lastLight = sample.light;
    const blockedNow = this.lastLight !== null && isBlocked(this.lastLight);
    const lowNow = this.lastLight !== null && !blockedNow && isLowLight(this.lastLight);
    const face = sample.face;
    const f = this.factor;

    if (dt > 0) this.frameMs = this.frameMs === 0 ? dt : this.frameMs + (dt - this.frameMs) * 0.1;

    // Looking at the phone: its screen on the windscreen, or a phone in the lap or hand. A glance
    // at the phone is not also reported as looking away. While the driver looks at the phone, lowered
    // lids and a dropped head are not drowsiness, so those events are held off for that stretch.
    const eyes = readEyes(face, this.baseline);
    const phoneActive = this.phone.update(t, sample.phoneDetected);
    const look = readLookAtPhone({ face, baseline: this.baseline, eyesClosed: eyes.closed, phoneActive });
    const lookMs = this.lookPhone.update(t, look.state !== 'no');
    const lookStretch = this.active.has('LOOKING_AT_PHONE') && lookMs > 0;
    this.drive('LOOKING_AT_PHONE', t, lookMs >= LOOK_PHONE.ms * f ? 2 : null, this.lookPhone, sample);

    // Eyes closed, blinks, microsleep. At low frame rates one open frame ends a closure.
    const eyesClosed = eyes.closed && !lookStretch;
    const closedBy = eyesClosed ? eyes.by : null;
    this.closed.setReleaseHold(this.frameMs > 1000 / RULES.lowFps ? 0 : RULES.releaseHoldMs);
    const earThreshold = earHardLimit(this.baseline);
    const wasClosed = this.closed.onset !== null;
    const closedMs = this.closed.update(t, eyesClosed);
    const episode = this.closed.endedDurationMs;
    if (wasClosed && this.closed.onset === null) this.lastClosureMs = episode;
    if (eyesClosed) this.closedLatchUntil = t + RULES.blinkLatchMs;
    if (episode >= RULES.blinkMinMs && episode < RULES.blinkMaxMs) {
      this.blinks.push(t);
      this.blinkTotal += 1;
      this.lastBlinkMs = episode;
      this.blinkLatchUntil = t + RULES.blinkLatchMs;
    }
    this.perclos.add(t, eyesClosed);

    if (closedMs >= RULES.microsleepMs * f) {
      this.drive('EYES_CLOSED', t, null, this.closed, sample);
      this.drive('MICROSLEEP', t, 3, this.closed, sample);
    } else if (closedMs >= RULES.eyesClosedMs * f) {
      this.drive('MICROSLEEP', t, null, this.closed, sample);
      this.drive('EYES_CLOSED', t, 2, this.closed, sample);
    } else {
      this.drive('MICROSLEEP', t, null, this.closed, sample);
      this.drive('EYES_CLOSED', t, null, this.closed, sample);
    }

    // Yawn.
    const marThreshold = Math.max(RULES.yawnMar, this.baseline.marRest + RULES.yawnMarAboveRest);
    const mouthOpen = face !== null && (face.mar > marThreshold || face.jawOpen > RULES.yawnJaw);
    const yawnMs = this.yawn.update(t, mouthOpen);
    if (this.drive('YAWN', t, yawnMs >= RULES.yawnMs * f ? 0 : null, this.yawn, sample)) {
      this.yawns.push(t);
      this.yawnLog.push(t);
    }

    // Head nod: a drowsy nod, not looking down. Pitch is negative when the head tips down. The drop must
    // come with eyes closing or a raised blink score for part of the time, or be a quick drop and recovery
    // repeated. A sustained head-down with open eyes is looking at something, not a nod.
    const pitchDelta = face ? face.pitch - this.baseline.pitch : 0;
    const nodding = face !== null && pitchDelta <= -RULES.nodPitchDeg && !lookStretch;
    const nodMs = this.nod.update(t, nodding);
    if (nodMs === 0) this.nodEyesMs = 0;
    else if (nodding && face && (eyesClosed || face.blink >= RULES.nodBlink)) this.nodEyesMs += dt;
    const nodLevel: AlertLevel | null = nodMs >= RULES.nodMs * f && this.nodEyesMs >= RULES.nodEyesMinMs ? 2 : null;
    this.drive('HEAD_NOD', t, nodLevel, this.nod, sample);
    if (this.trackBobs(t, face ? pitchDelta : null, lookStretch)) {
      this.instant('HEAD_NOD', 2, t, { pitchDelta: round(pitchDelta) });
    }

    // Looking away from the road.
    const away =
      face !== null &&
      look.state === 'no' &&
      !lookStretch &&
      (Math.abs(face.yaw - this.baseline.yaw) > RULES.lookAwayYawDeg || this.gazeDeviation(face) >= RULES.lookAwayGaze);
    const awayMs = this.lookAway.update(t, away);
    let awayLevel: AlertLevel | null = null;
    if (awayMs >= RULES.lookAwayLevel2Ms * f) awayLevel = 2;
    else if (awayMs >= RULES.lookAwayMs * f) awayLevel = 1;
    this.drive('LOOK_AWAY', t, awayLevel, this.lookAway, sample);

    // Phone use.
    this.drive('PHONE_USE', t, phoneActive ? 2 : null, null, sample);

    // Missing face versus covered camera.
    const noFaceMs = this.noFace.update(t, face === null && !blockedNow);
    this.drive('NO_FACE', t, noFaceMs >= RULES.noFaceMs * f ? 1 : null, this.noFace, sample);
    const blockedMs = this.blocked.update(t, face === null && blockedNow);
    this.drive('CAMERA_BLOCKED', t, blockedMs >= RULES.blockedMs * f ? 1 : null, this.blocked, sample);

    // Low light: a one-time warning per trip.
    const lowMs = this.lowLight.update(t, lowNow);
    const lowActive = this.active.has('LOW_LIGHT');
    const lowWanted = lowMs >= RULES.lowLightMs && (lowActive || !this.lowLightFired);
    if (this.drive('LOW_LIGHT', t, lowWanted ? 0 : null, this.lowLight, sample)) this.lowLightFired = true;

    // Fatigue from PERCLOS and from repeated yawns. Trip fatigue is updated first: it sets the thresholds.
    this.trip.update(t, this.perclos.coverageMs() >= RULES.perclosWarmupMs ? this.perclos.value() : null);
    this.evaluateFatigue(t, sample);

    this.updateScore(t, dt);
    this.captureDebug(t, {
      face,
      eyesClosed,
      closedBy,
      closedMs,
      earThreshold,
      marThreshold,
      mouthOpen,
      yawnMs,
      nodMs,
      away,
      awayMs,
      look,
      lookMs,
      noFaceMs,
      blockedMs,
      blockedNow,
      lowNow,
    });

    if (!this.started && !this.ended) return NO_UPDATE;
    return { started: this.started ?? NO_EVENTS, ended: this.ended ?? NO_EVENTS };
  }

  /** Records an event produced outside the frame loop (for example app hidden or camera lost). */
  recordEvent(
    type: DetectionEventType,
    level: AlertLevel,
    t: number,
    durationMs = 0,
    metrics: Record<string, number | string> = {},
  ): DetectionEvent {
    this.epochOffsetMs ??= Date.now() - t;
    const event = this.createEvent(type, level, t, metrics);
    event.durationMs = durationMs;
    this.register(event);
    return event;
  }

  /** Finalises every open event, for example when the trip stops. */
  finish(t: number): readonly DetectionEvent[] {
    const out: DetectionEvent[] = [];
    for (const [type, entry] of this.active) {
      out.push({ ...entry.event, durationMs: Math.max(0, t - entry.onset) });
      this.lastEndedAt.set(type, t);
    }
    this.active.clear();
    return out;
  }

  getStatus(): EngineStatus {
    const now = this.lastT ?? 0;
    let maxLevel = 0;
    for (const { event } of this.active.values()) maxLevel = Math.max(maxLevel, event.level);
    let state: EngineStatus['state'] = 'ok';
    if (maxLevel >= 2 || this.score >= 70) state = 'danger';
    else if (maxLevel >= 1 || this.score >= 40) state = 'caution';
    return {
      state,
      fatigueScore: Math.round(this.score),
      tripFatigue: Math.round(this.trip.score(now)),
      perclos: this.perclos.value(),
      blinkRate: this.blinkRate(now) ?? 0,
      lastEvent: this.latest,
    };
  }

  /** The driver flagged an event as a false alarm: what remains of its trip fatigue evidence is removed. */
  markFalseAlarm(eventId: string): void {
    this.trip.markFalseAlarm(eventId);
  }

  /** Trip fatigue evidence at time t, for carrying over to the next trip. */
  tripEvidence(t: number): number {
    return this.trip.evidence(t);
  }

  /** True while an event of this type is open. */
  isActive(type: DetectionEventType): boolean {
    return this.active.has(type);
  }

  /**
   * Live detector values for a monitoring view. The same object is returned and
   * refreshed on every update, so nothing is allocated per frame.
   */
  getDebugState(): Readonly<EngineDebugState> {
    return this.dbg;
  }

  summary(): TripSummary {
    return {
      fatigueMax: Math.round(this.scoreMax),
      fatigueAvg: this.timeSum > 0 ? Math.round(this.scoreTimeSum / this.timeSum) : 0,
      alertCount: this.alerts,
    };
  }

  /** Blinks per minute, or null while there is not enough data. */
  private blinkRate(now: number): number | null {
    const cutoff = now - RULES.blinkWindowMs;
    while (this.blinks.length > 0 && (this.blinks[0] ?? now) < cutoff) this.blinks.shift();
    const coverage = Math.min(RULES.blinkWindowMs, this.perclos.coverageMs());
    if (coverage < RULES.blinkRateWarmupMs) return null;
    return (this.blinks.length * 60_000) / coverage;
  }

  private captureDebug(t: number, v: DebugInputs): void {
    const d = this.dbg;
    const f = this.factor;
    const face = v.face;
    d.t = t;
    d.faceVisible = face !== null;
    d.earThreshold = v.earThreshold;
    d.earSoftThreshold = earSoftLimit(this.baseline);
    d.blink = face ? face.blink : 0;
    d.blinkThreshold = blinkLimit(this.baseline);
    d.closedBy = v.closedBy;
    d.eyesClosed = v.eyesClosed;
    d.eyesClosedLatched = t < this.closedLatchUntil;
    d.closedMs = v.closedMs;
    d.lastClosureMs = this.lastClosureMs;
    d.eyesClosedLimitMs = RULES.eyesClosedMs * f;
    d.microsleepLimitMs = RULES.microsleepMs * f;
    d.blinkCount = this.blinkTotal;
    d.blinkRate = this.blinkRate(t);
    d.blinkLatched = t < this.blinkLatchUntil;
    d.lastBlinkMs = this.lastBlinkMs;
    d.perclos = this.perclos.value();
    d.perclosWarm = this.perclos.coverageMs() >= RULES.perclosWarmupMs;

    d.marThreshold = v.marThreshold;
    d.mouthOpen = v.mouthOpen;
    d.yawnMs = v.yawnMs;
    d.yawnLimitMs = RULES.yawnMs * f;
    const yawnCutoff = t - RULES.yawnWindowMs;
    while (this.yawnLog.length > 0 && (this.yawnLog[0] ?? t) < yawnCutoff) this.yawnLog.shift();
    d.yawnsRecent = this.yawnLog.length;

    d.gazeDelta = face ? this.gazeDeviation(face) : 0;
    d.yawDelta = face ? face.yaw - this.baseline.yaw : 0;
    d.pitchDelta = face ? face.pitch - this.baseline.pitch : 0;
    d.nodMs = v.nodMs;
    d.nodLimitMs = RULES.nodMs * f;

    d.lookingAway = v.away;
    d.awayMs = v.awayMs;
    d.awayLimitMs = RULES.lookAwayMs * f;
    d.awayLevel2LimitMs = RULES.lookAwayLevel2Ms * f;

    d.phoneMs = this.phone.detectedMs(t);
    d.phoneLimitMs = RULES.phoneMs * f;
    d.phoneActive = this.active.has('PHONE_USE');

    d.lookPhone = v.look.state;
    d.lookPhoneMs = v.lookMs;
    d.lookPhoneLimitMs = LOOK_PHONE.ms * f;
    d.lookPhoneActive = this.active.has('LOOKING_AT_PHONE');
    d.lookPhoneScreenAvailable = v.look.screenAvailable;
    d.gazeDownDelta = v.look.gazeDownDelta;
    d.phoneGazeDown = v.look.phoneGazeDown;

    d.faceLostMs = Math.max(v.noFaceMs, v.blockedMs);
    d.faceLostLimitMs = RULES.noFaceMs * f;
    d.luminance = this.lastLight ? this.lastLight.mean : null;
    d.lowLight = v.lowNow;
    d.blocked = v.blockedNow;

    d.fatigueScore = this.score;
    d.tripFatigue = this.trip.score(t);
    let maxLevel = 0;
    for (const { event } of this.active.values()) maxLevel = Math.max(maxLevel, event.level);
    d.maxLevel = maxLevel;
  }

  private evaluateFatigue(t: number, sample: FrameSample): void {
    const p = this.perclos.value();
    const warmedUp = this.perclos.coverageMs() >= RULES.perclosWarmupMs;
    const elevated = this.trip.elevated(t);
    const current = this.active.get('FATIGUE');
    // An open event keeps the thresholds it started under, so trip fatigue crossing 50 does not make it flicker.
    const early = current ? this.fatigueEarly : elevated;
    const level1 = early ? EARLY_WARNING.perclosLevel1 : RULES.perclosLevel1;
    const release = early ? EARLY_WARNING.perclosRelease : RULES.perclosRelease;
    let level: AlertLevel | null = null;
    if (warmedUp) {
      if (p >= RULES.perclosLevel2) level = 2;
      else if (p >= level1) level = 1;
      else if (current && p >= release) level = 1;
    }
    if (this.drive('FATIGUE', t, level, null, sample) && !current) this.fatigueEarly = elevated;
    if (!this.active.has('FATIGUE')) this.fatigueEarly = false;

    // Yawns stay in the score for their whole window. Those that already raised an alert are not counted again.
    const cutoff = t - RULES.yawnWindowMs;
    while (this.yawns.length > 0 && (this.yawns[0] ?? t) < cutoff) this.yawns.shift();
    const needed = elevated ? EARLY_WARNING.yawnsForFatigue : RULES.yawnsForFatigue;
    const fresh = this.yawns.filter((at) => at > this.yawnsUsedUntil).length;
    if (fresh >= needed && !this.active.has('FATIGUE') && this.cooledDown('FATIGUE', t)) {
      const event = this.createEvent('FATIGUE', 1, t, { yawns: fresh, perclos: round(p) });
      this.register(event);
      this.lastEndedAt.set('FATIGUE', t);
      this.started = [...(this.started ?? []), event];
      this.ended = [...(this.ended ?? []), event];
      this.yawnsUsedUntil = t;
    }
  }

  private updateScore(t: number, dt: number): void {
    const cutoff = t - RULES.eventWindowMs;
    while (this.weighted.length > 0 && (this.weighted[0]?.t ?? t) < cutoff) {
      this.weightSum -= this.weighted[0]?.weight ?? 0;
      this.weighted.shift();
    }
    const target = fatigueTarget({
      perclos: this.perclos.value(),
      yawns: this.yawns.length,
      eventWeight: Math.max(0, this.weightSum),
      blinkRate: this.blinkRate(t),
    });
    const alpha = dt === 0 ? 1 : 1 - Math.exp(-dt / SCORE_TIME_CONSTANT_MS);
    this.score = Math.min(100, Math.max(0, this.score + (target - this.score) * alpha));
    this.scoreMax = Math.max(this.scoreMax, this.score);
    this.scoreTimeSum += this.score * dt;
    this.timeSum += dt;
  }

  /**
   * Starts, escalates or ends the event of a type so that it matches the wanted
   * level (null = condition not met). Returns true when a new event started.
   * The sustain provides the true onset and last-true times; without one the
   * event is timed from the current sample.
   */
  private drive(
    type: DetectionEventType,
    t: number,
    wanted: AlertLevel | null,
    sustain: Sustain | null,
    sample: FrameSample,
  ): boolean {
    const current = this.active.get(type);
    if (wanted === null) {
      if (current) this.end(type, current, sustain?.lastTrueAt ?? t);
      return false;
    }
    if (current) {
      if (wanted <= current.event.level) return false;
      this.end(type, current, t);
    } else if (!this.cooledDown(type, t)) {
      return false;
    }
    const onset = sustain?.onset ?? t;
    const event = this.createEvent(type, wanted, onset, this.metricsFor(type, sample));
    this.active.set(type, { event, onset });
    this.register(event, onset);
    this.started = [...(this.started ?? []), event];
    return true;
  }

  private end(type: DetectionEventType, entry: ActiveEvent, endT: number): void {
    this.active.delete(type);
    this.lastEndedAt.set(type, endT);
    this.ended = [...(this.ended ?? []), { ...entry.event, durationMs: Math.max(0, endT - entry.onset) }];
  }

  private cooledDown(type: DetectionEventType, t: number): boolean {
    const last = this.lastEndedAt.get(type);
    return last === undefined || t - last >= (COOLDOWN_MS[type] ?? 0);
  }

  /** `onset` ties EYES_CLOSED and the MICROSLEEP it escalates to into one closure for trip fatigue. */
  private register(event: DetectionEvent, onset?: number): void {
    this.latest = event;
    const closure = event.type === 'EYES_CLOSED' || event.type === 'MICROSLEEP' ? `closure:${onset ?? event.id}` : undefined;
    this.trip.addEvent(event.id, event.type, this.lastT ?? 0, closure);
    if (event.level >= 1) this.alerts += 1;
    const weight = EVENT_WEIGHT[event.type];
    if (weight) {
      this.weighted.push({ t: this.lastT ?? 0, weight });
      this.weightSum += weight;
    }
  }

  private createEvent(
    type: DetectionEventType,
    level: AlertLevel,
    t: number,
    metrics: Record<string, number | string>,
  ): DetectionEvent {
    return {
      id: this.createId(),
      tripId: this.tripId,
      type,
      level,
      startedAt: new Date((this.epochOffsetMs ?? 0) + t).toISOString(),
      durationMs: 0,
      metrics,
    };
  }

  private metricsFor(type: DetectionEventType, sample: FrameSample): Record<string, number> {
    const face = sample.face;
    const light = this.lastLight;
    switch (type) {
      case 'EYES_CLOSED':
      case 'MICROSLEEP':
        return { ear: round(face?.ear ?? 0), baselineEar: round(this.baseline.earOpen), blink: round(face?.blink ?? 0) };
      case 'YAWN':
        return { mar: round(face?.mar ?? 0), jawOpen: round(face?.jawOpen ?? 0) };
      case 'HEAD_NOD':
        return { pitchDelta: round((face?.pitch ?? 0) - this.baseline.pitch) };
      case 'LOOK_AWAY':
        return { yawDelta: round((face?.yaw ?? 0) - this.baseline.yaw), gazeOff: round(face ? this.gazeDeviation(face) : 0) };
      case 'FATIGUE':
        return { perclos: round(this.perclos.value()), score: Math.round(this.score) };
      case 'LOOKING_AT_PHONE':
        return {
          screen: face && readLookAtPhone({ face, baseline: this.baseline, eyesClosed: false, phoneActive: false }).state === 'screen' ? 1 : 0,
          gazeDown: round(face ? this.baseline.gazeV - face.gazeV : 0),
          pitchDelta: round((face?.pitch ?? 0) - this.baseline.pitch),
        };
      case 'PHONE_USE':
        return { detectedMs: Math.round(this.phone.detectedMs(this.lastT ?? 0)) };
      case 'CAMERA_BLOCKED':
        return { luminance: round(light?.mean ?? 0), stdDev: round(light?.stdDev ?? 0) };
      case 'LOW_LIGHT':
        return { luminance: round(light?.mean ?? 0) };
      default:
        return {};
    }
  }

  /** How far the eyes point from where they pointed during calibration, 0 to 2. Independent of where the camera is mounted. */
  private gazeDeviation(face: FaceMetrics): number {
    return Math.max(Math.abs(face.gazeH - this.baseline.gazeH), Math.abs(face.gazeV - this.baseline.gazeV));
  }

  /**
   * Follows quick head drops: down past the nod angle, then back near the baseline within a short time.
   * Returns true when enough of them happened close together. Drops while looking at the phone, and long
   * drops, do not count.
   */
  private trackBobs(t: number, pitchDelta: number | null, lookStretch: boolean): boolean {
    if (pitchDelta === null || lookStretch) {
      this.bobState = pitchDelta === null ? 'up' : this.bobState === 'down' ? 'long' : this.bobState;
      return false;
    }
    const recovered = pitchDelta >= -RULES.nodRecoverDeg;
    if (this.bobState === 'up') {
      if (pitchDelta <= -RULES.nodPitchDeg) {
        this.bobState = 'down';
        this.bobSince = t;
      }
      return false;
    }
    if (this.bobState === 'long') {
      if (recovered) this.bobState = 'up';
      return false;
    }
    if (t - this.bobSince > RULES.nodBobMaxMs) {
      this.bobState = 'long';
      return false;
    }
    if (!recovered) return false;
    this.bobState = 'up';
    if (t - this.bobSince < RULES.nodBobMinMs) return false;
    this.bobs.push(t);
    while (this.bobs.length > 0 && t - (this.bobs[0] ?? t) > RULES.nodBobWindowMs) this.bobs.shift();
    if (this.bobs.length < RULES.nodBobs) return false;
    this.bobs.length = 0;
    return true;
  }

  /** Starts and ends an event in one step, honouring the cooldown. */
  private instant(type: DetectionEventType, level: AlertLevel, t: number, metrics: Record<string, number>): void {
    if (this.active.has(type) || !this.cooledDown(type, t)) return;
    const event = this.createEvent(type, level, t, metrics);
    this.register(event);
    this.lastEndedAt.set(type, t);
    this.started = [...(this.started ?? []), event];
    this.ended = [...(this.ended ?? []), event];
  }

  /** Closes open events and clears timers after a long gap (for example the app was suspended). */
  private restart(lastT: number): void {
    for (const [type, entry] of [...this.active]) this.end(type, entry, lastT);
    for (const s of [this.closed, this.yawn, this.nod, this.lookAway, this.lookPhone, this.noFace, this.blocked, this.lowLight]) {
      s.reset();
    }
    this.perclos.reset();
    this.phone.reset();
    this.nodEyesMs = 0;
    this.bobState = 'up';
    this.bobs.length = 0;
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
