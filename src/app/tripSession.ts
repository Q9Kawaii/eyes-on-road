import type { Alarm } from '../alerts/alarm';
import { EscalationController, type EscalationState } from '../alerts/escalation';
import type { Flash } from '../alerts/flash';
import type { Haptics } from '../alerts/haptics';
import type { Voice } from '../alerts/voice';
import type { CameraState } from '../camera/CameraManager';
import { DetectionEngine } from '../detection/engine';
import type { DebugFrame, EngineDebugState } from '../detection/debug';
import { DetectionPipeline } from '../detection/pipeline';
import { isAttentive } from '../detection/debug';
import { MinuteAggregator, type MinuteRecord } from '../detection/minuteAggregator';
import type { Baseline, DetectionEvent, DetectionEventType, EngineStatus } from '../detection/types';
import { clearBackgroundNotification, notifyBackgrounded } from '../platform/notifications';
import { BatteryMonitor, type BatteryInfo } from '../platform/battery';
import { AdaptiveQuality } from '../platform/performance';
import { VisibilityMonitor } from '../platform/visibility';
import { WakeLockManager } from '../platform/wakeLock';
import { MotionFeed, motionUsable } from '../sensors/motion';
import { MountMonitor, type MountTransition } from '../sensors/mount';
import { Emitter } from '../shared/emitter';
import { compareFatigue, type FatigueComparison, type TrendMinute } from '../shared/fatigueTrend';
import type { AppSettings, TripRecord } from '../storage/db';
import { saveMinutes } from '../storage/minutes';
import { listEventsForTrip, saveEvent, saveTrip } from '../storage/trips';
import { getFaceDelegate } from '../vision/delegate';
import { ConnectivityTracker, type OfflinePeriod } from './connectivity';
import { storeCarriedEvidence } from './carryOver';
import { flagFalseAlarm } from './feedback';
import { LivePublisher, type LivePushConfig } from './livePublisher';
import { snapshotFromMonitor } from './liveSnapshot';
import type { LiveReadings, LiveState } from '../shared/liveStatus';
import type { MonitorEnvironment, MonitorFeed, MonitorSource } from './monitorFeed';
import type { Outbox } from '../sync/outbox';
import type { VisionRuntime } from './runtime';
import { buildTripRecord } from './tripSummary';

export type WakeLockStatus = 'held' | 'lost' | 'unsupported';

export interface HudState {
  status: EngineStatus;
  elapsedMs: number;
  alert: EscalationState;
  wakeLock: WakeLockStatus;
  camera: CameraState;
  reducedQuality: boolean;
  /** Set after the app returned from the background; cleared by the driver. */
  resume: { hiddenMs: number } | null;
  /** The phone has no connection, so the live view is unavailable. */
  offline: boolean;
  /** Latest past versus present comparison, refreshed once a minute. Null before the first minute is complete. */
  comparison: FatigueComparison | null;
}

export interface TripSessionDeps {
  runtime: VisionRuntime;
  alarm: Alarm;
  voice: Voice;
  haptics: Haptics;
  flash: Flash;
  /** Null in local-only mode: nothing is queued for synchronisation. */
  outbox: Outbox | null;
  settings: AppSettings;
  baseline: Baseline;
  /** Where to publish the live status for the fleet dashboard. Null when signed out or without a backend. */
  live?: LivePushConfig | null;
  /** The signed in driver. Trip fatigue is carried over and minutes are sent for this driver only. */
  driverId?: string | null;
  /** Trip fatigue evidence carried over from the driver's earlier trip, already decayed for the time off. */
  carriedEvidence?: number;
}

const HUD_INTERVAL_MS = 500;
const HEARTBEAT_MS = 60_000;
const IDLE_STATUS: EngineStatus = { state: 'ok', fatigueScore: 0, tripFatigue: 0, perclos: 0, blinkRate: 0, lastEvent: null };

/** Runs one trip: detection, alerts, persistence and platform safeguards. */
export class TripSession extends Emitter<{ hud: HudState; error: Error }> implements MonitorSource {
  readonly tripId = crypto.randomUUID();

  private readonly engine: DetectionEngine;
  private readonly escalation: EscalationController;
  private readonly wakeLock: WakeLockManager;
  private readonly battery = new BatteryMonitor();
  private readonly quality: AdaptiveQuality;
  private readonly visibility: VisibilityMonitor;
  private pipeline: DetectionPipeline | null = null;
  private readonly unsubscribers: (() => void)[] = [];
  private hudTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private startedPerf = 0;
  private startedAtIso = '';
  private running = false;
  private resume: HudState['resume'] = null;
  private cameraLostAt: number | null = null;
  private cameraLostEvent: DetectionEvent | null = null;
  private readonly mount = new MountMonitor();
  private motion: MotionFeed | null = null;
  /** The open DEVICE_REMOVED event, while the phone is out of its stand. */
  private mountEvent: DetectionEvent | null = null;
  /** Not tracked for webcams, which have no motion sensors to speak of. */
  private mountMode: 'active' | 'unavailable' | 'off' = 'off';
  private lastHud: HudState | null = null;
  private publisher: LivePublisher | null = null;
  private lastFrame: DebugFrame | null = null;
  private batteryInfo: BatteryInfo | null = null;
  private detectionPaused = false;
  private tracker: ConnectivityTracker | null = null;
  private readonly offlineSaves: Promise<void>[] = [];
  private readonly onBrowserOnline = (): void => this.setBrowserOnline(true);
  private readonly onBrowserOffline = (): void => this.setBrowserOnline(false);
  /** Optional live view of the detectors, for the monitor panel on the drive screen. */
  private feed: MonitorFeed | null = null;
  /** Alerts flagged while their event was still open and not yet stored. */
  private readonly pendingFalseAlarms = new Set<string>();
  private minutes: MinuteAggregator | null = null;
  /** Finished minutes of this trip, for the comparison. */
  private readonly minuteLog: TrendMinute[] = [];
  private comparison: FatigueComparison | null = null;
  private readonly minuteSaves: Promise<void>[] = [];

  constructor(private readonly deps: TripSessionDeps) {
    super();
    const { settings, alarm, voice, haptics, flash } = deps;
    this.engine = new DetectionEngine({
      tripId: this.tripId,
      baseline: deps.baseline,
      sensitivity: settings.sensitivity,
      ...(deps.carriedEvidence ? { carriedEvidence: deps.carriedEvidence } : {}),
    });
    this.escalation = new EscalationController(
      { alarm, voice, haptics, flash },
      {
        settings: {
          voiceEnabled: settings.voiceEnabled,
          volume: settings.volume,
          vibrationEnabled: settings.vibrationEnabled,
        },
        onChange: () => this.publish(),
      },
    );
    this.wakeLock = new WakeLockManager(() => this.publish());
    this.quality = new AdaptiveQuality((profile) => {
      this.pipeline?.setTargetFps(profile.fps);
      void deps.runtime.applyProfile(profile);
      this.publish();
    });
    this.visibility = new VisibilityMonitor({
      onHidden: () => void notifyBackgrounded(),
      onVisible: (at, hiddenMs) => this.handleReturn(at, hiddenMs),
    });
  }

  get active(): boolean {
    return this.running;
  }

  get wakeLockSupported(): boolean {
    return this.wakeLock.supported;
  }

  /** Starts monitoring. The camera must already be running. */
  async start(): Promise<void> {
    const { runtime } = this.deps;
    const models = await runtime.loadModels();
    this.startedPerf = performance.now();
    this.startedAtIso = new Date().toISOString();
    this.running = true;
    this.minutes = new MinuteAggregator(this.startedPerf, Date.parse(this.startedAtIso));
    this.tracker = new ConnectivityTracker({
      online: navigator.onLine,
      startMs: this.startedPerf,
      onPeriod: (period) => this.recordOffline(period),
    });
    window.addEventListener('online', this.onBrowserOnline);
    window.addEventListener('offline', this.onBrowserOffline);

    await this.saveProvisional();
    this.wakeLock.request().catch(() => undefined);

    this.pipeline = new DetectionPipeline({
      video: runtime.video,
      vision: models.landmarker,
      engine: this.engine,
      onUpdate: (update) => this.handleUpdate(update.started, update.ended),
      onFrame: (ms, now) => this.quality.report(ms, now),
      onDebug: (frame) => {
        this.lastFrame = frame;
        const state = this.engine.getDebugState();
        this.escalation.observe(isAttentive(state));
        this.recordMinute(frame.t, state);
        this.feed?.onFrame(frame, state);
      },
    });
    this.pipeline.start();

    this.visibility.start();
    void this.battery.start((info) => {
      this.batteryInfo = info;
      this.quality.setBattery(info, performance.now());
    });
    this.startLivePublishing();
    this.unsubscribers.push(
      runtime.camera.on('state', (state) => this.handleCameraState(state)),
      runtime.camera.on('unrecovered', () => this.handleCameraLost()),
    );

    this.startMountDetection();
    this.hudTimer = setInterval(() => {
      this.mount.tick(performance.now());
      this.publish();
    }, HUD_INTERVAL_MS);
    this.heartbeatTimer = setInterval(() => void this.heartbeat(), HEARTBEAT_MS);
    this.publish();
  }

  /** True while any alert is showing or sounding. */
  isAlerting(): boolean {
    return this.escalation.state.level > 0;
  }

  /** Stops analysing frames, for example while the driver recalibrates. The trip clock and the camera keep running. */
  pauseDetection(): void {
    this.detectionPaused = true;
    this.pipeline?.stop();
    this.escalation.reset();
    this.deps.alarm.stop();
    this.deps.flash.hide();
    this.deps.voice.cancel();
    this.deps.haptics.cancel();
    this.publish();
  }

  /** Continues detection, optionally with a new baseline. Passing none keeps the current one. */
  resumeDetection(baseline?: Baseline): void {
    this.detectionPaused = false;
    if (baseline) {
      this.engine.setBaseline(baseline);
      // The phone may have been moved to a new position, so the stand reference is taken again.
      if (this.mountMode === 'active') this.handleMountTransition(this.mount.captureReference(performance.now()));
    }
    if (this.running) this.pipeline?.start();
    this.publish();
  }

  /** Attaches or detaches a live view. Detectors keep running either way. */
  setFeed(feed: MonitorFeed | null): void {
    this.feed = feed;
  }

  isActive(type: DetectionEventType): boolean {
    if (type === 'DEVICE_REMOVED') return this.mountEvent !== null;
    return this.engine.isActive(type);
  }

  environment(): MonitorEnvironment {
    return {
      profile: this.quality.profile.label,
      delegate: getFaceDelegate() ?? '--',
      ...(this.currentMountMode() === 'off' ? {} : { mount: this.currentMountMode() === 'unavailable' ? { status: 'unavailable' as const, angleDeg: null } : this.mount.state }),
    };
  }

  /** Re-emits the HUD state, for example after connection or sync status changed. */
  refresh(): void {
    this.publish();
  }

  /** The driver tapped the level 3 banner: the siren pauses for a short time. */
  silence(): void {
    this.escalation.silence();
    this.publish();
  }

  /** The driver reports that an alert was unwarranted. Safe to call while the event is still open. */
  async markFalseAlarm(eventId: string): Promise<void> {
    this.pendingFalseAlarms.add(eventId);
    try {
      this.engine.markFalseAlarm(eventId);
      await flagFalseAlarm(eventId, this.deps.outbox);
    } catch (error) {
      this.emit('error', error instanceof Error ? error : new Error('Could not save the feedback'));
    }
  }

  dismissResume(): void {
    this.resume = null;
    this.publish();
  }

  /** Ends the trip, saves it and returns the final record. */
  async stop(): Promise<TripRecord> {
    const endPerf = performance.now();
    this.running = false;
    this.pipeline?.stop();
    this.visibility.stop();
    // Marks the driver as no longer live. The attempt runs on its own and never holds up ending the trip.
    void this.publisher?.stop();
    this.publisher = null;
    window.removeEventListener('online', this.onBrowserOnline);
    window.removeEventListener('offline', this.onBrowserOffline);
    this.motion?.stop();
    this.battery.stop();
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    if (this.hudTimer) clearInterval(this.hudTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.hudTimer = null;
    this.heartbeatTimer = null;

    this.tracker?.finish(endPerf);
    await Promise.all(this.offlineSaves.splice(0));
    for (const event of this.engine.finish(endPerf)) await this.persist(event);
    if (this.cameraLostEvent) {
      await this.persist({ ...this.cameraLostEvent, durationMs: Math.max(0, endPerf - (this.cameraLostAt ?? endPerf)) });
    }
    if (this.mountEvent) await this.persist({ ...this.mountEvent, durationMs: Math.max(0, endPerf - this.mountStartedAt) });
    this.mountEvent = null;
    this.escalation.reset();
    this.deps.alarm.stop();
    this.deps.flash.hide();
    this.deps.voice.cancel();
    this.deps.haptics.cancel();
    await this.wakeLock.release();
    this.wakeLock.dispose();
    void clearBackgroundNotification();
    this.deps.runtime.stopCamera();

    if (this.minutes) this.collectMinutes(this.minutes.finish(endPerf));
    await Promise.all(this.minuteSaves.splice(0));
    await this.carryOn(endPerf);

    const record = await this.buildRecord(new Date().toISOString(), endPerf - this.startedPerf);
    await saveTrip(record);
    await this.deps.outbox?.enqueueTrip(record.id);
    await this.deps.outbox?.enqueueMinutes(record.id);
    this.clear();
    return record;
  }

  private handleUpdate(started: readonly DetectionEvent[], ended: readonly DetectionEvent[]): void {
    const now = performance.now();
    for (const event of started) {
      this.minutes?.noteEvent(event.type, now);
      this.escalation.handleStart(event);
      this.noteLive(event);
    }
    for (const event of ended) {
      this.escalation.handleEnd(event);
      void this.persist(event);
    }
    this.feed?.onEvents(started, ended);
    this.publish();
  }

  private handleReturn(at: number, hiddenMs: number): void {
    void clearBackgroundNotification();
    if (!this.running) return;
    const event = this.engine.recordEvent('TAMPER_APP_HIDDEN', 1, at - hiddenMs, hiddenMs);
    this.noteLive(event);
    void this.persist(event);
    this.resume = { hiddenMs };
    this.publish();
  }

  private handleCameraState(state: CameraState): void {
    if (state === 'reconnecting') this.cameraLostAt ??= performance.now();
    if (state === 'failed') this.handleCameraLost();
    if (state === 'active') this.finishCameraLoss();
    this.publish();
  }

  /** The camera did not come back in time: record the event and sound the alarm. */
  private handleCameraLost(): void {
    if (!this.running || this.cameraLostEvent) return;
    const lostAt = this.cameraLostAt ?? performance.now();
    this.cameraLostAt = lostAt;
    this.cameraLostEvent = this.engine.recordEvent('CAMERA_LOST', 2, lostAt);
    this.noteLive(this.cameraLostEvent);
    this.escalation.handleStart(this.cameraLostEvent);
  }

  private finishCameraLoss(): void {
    const event = this.cameraLostEvent;
    const lostAt = this.cameraLostAt;
    this.cameraLostEvent = null;
    this.cameraLostAt = null;
    if (!event || lostAt === null) return;
    const finished = { ...event, durationMs: Math.max(0, performance.now() - lostAt) };
    this.escalation.handleEnd(finished);
    void this.persist(finished);
  }

  /** Starts the stand detection. Skipped without a word for webcams; recorded as unavailable when the sensors are missing or denied. */
  private startMountDetection(): void {
    if (this.deps.runtime.device?.source === 'webcam') return;
    if (!motionUsable() || typeof window === 'undefined' || !('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window)) {
      this.mountMode = 'unavailable';
      return;
    }
    this.mountMode = 'active';
    this.mount.captureReference(performance.now());
    this.motion = new MotionFeed(this.mount, (transition) => this.handleMountTransition(transition));
    this.motion.start();
  }

  private mountStartedAt = 0;

  /** Active, unless the sensors never delivered a sample (a desktop browser reports empty events). */
  private currentMountMode(): 'active' | 'unavailable' | 'off' {
    return this.mountMode === 'active' && this.mount.state.status === 'unavailable' ? 'unavailable' : this.mountMode;
  }

  private handleMountTransition(transition: MountTransition | null): void {
    if (!transition || !this.running) return;
    if (transition.kind === 'removed') {
      if (this.mountEvent) return;
      this.mountStartedAt = transition.at;
      // Losing the face at the same time makes it more certain, but the sensors alone are enough.
      const faceLost = this.engine.isActive('NO_FACE') ? 1 : 0;
      this.mountEvent = this.engine.recordEvent('DEVICE_REMOVED', 2, transition.at, 0, {
        angleDeg: Math.round(transition.angleDeg),
        handling: transition.handling ? 1 : 0,
        faceLost,
      });
      this.escalation.handleStart(this.mountEvent);
      this.noteLive(this.mountEvent);
    } else if (this.mountEvent) {
      const finished = { ...this.mountEvent, durationMs: Math.max(0, transition.durationMs) };
      this.mountEvent = null;
      this.escalation.handleEnd(finished);
      void this.persist(finished);
    }
    this.publish();
  }

  private setBrowserOnline(online: boolean): void {
    this.tracker?.setBrowserOnline(online, performance.now());
    this.publish();
  }

  /** Writes a finished offline stretch as an informational event. It reaches the server with the next sync. */
  private recordOffline(period: OfflinePeriod): void {
    const epochStart = Date.parse(this.startedAtIso) + (period.startMs - this.startedPerf);
    const event: DetectionEvent = {
      id: crypto.randomUUID(),
      tripId: this.tripId,
      type: 'OFFLINE',
      level: 0,
      startedAt: new Date(epochStart).toISOString(),
      durationMs: Math.round(period.durationMs),
      metrics: { reason: period.reason },
    };
    this.offlineSaves.push(this.persist(event));
  }

  private startLivePublishing(): void {
    const live = this.deps.live;
    if (!live) return;
    this.publisher = new LivePublisher({
      ...live,
      tripId: this.tripId,
      startedAt: this.startedAtIso,
      readings: () => this.liveReadings(),
      state: () => this.liveState(),
      isOnline: () => navigator.onLine,
      onResult: (ok) => {
        this.tracker?.reportPush(ok, performance.now());
        this.publish();
      },
    });
    this.publisher.start();
  }

  private liveState(): LiveState {
    if (this.detectionPaused) return 'calibrating';
    const camera = this.deps.runtime.camera.state;
    return camera === 'reconnecting' || camera === 'failed' ? 'paused' : 'driving';
  }

  private liveReadings(): Partial<LiveReadings> {
    if (!this.lastFrame) return {};
    return snapshotFromMonitor({
      source: this,
      s: this.engine.getDebugState(),
      frame: this.lastFrame,
      battery: this.batteryInfo,
      events: this.publisher?.events ?? [],
      comparison: this.comparison,
    });
  }

  private noteLive(event: DetectionEvent): void {
    this.publisher?.noteEvent({ type: event.type, level: event.level, at: event.startedAt });
  }

  private async persist(event: DetectionEvent): Promise<void> {
    const flagged = this.pendingFalseAlarms.has(event.id);
    try {
      await saveEvent(flagged ? { ...event, falseAlarm: true } : event);
      await this.deps.outbox?.enqueueEvent(event);
      if (flagged) await this.deps.outbox?.enqueueFalseAlarm(event.id, event.tripId);
    } catch (error) {
      this.emit('error', error instanceof Error ? error : new Error('Could not save an event'));
    }
  }

  private async buildRecord(endedAt: string | null, durationMs: number): Promise<TripRecord> {
    const device = this.deps.runtime.device;
    const record = buildTripRecord({
      id: this.tripId,
      startedAt: this.startedAtIso,
      endedAt,
      source: device?.source ?? 'webcam',
      device: device?.label ?? 'Camera',
      durationMs,
      summary: this.engine.summary(),
      events: await listEventsForTrip(this.tripId),
    });
    const mode = this.currentMountMode();
    const withMount = mode === 'off' ? record : { ...record, mountDetection: mode };
    const net = this.tracker?.summary(performance.now());
    return net ? { ...withMount, ...net } : withMount;
  }

  /** Feeds one frame to the minute history and stores each minute as it completes. */
  private recordMinute(t: number, state: Readonly<EngineDebugState>): void {
    if (!this.minutes || !this.running) return;
    this.minutes.add({
      t,
      fatigue: state.fatigueScore,
      tripFatigue: state.tripFatigue,
      faceVisible: state.faceVisible,
      eyesClosed: state.eyesClosed,
      blinkRate: state.blinkRate,
    });
    const done = this.minutes.take();
    if (done.length > 0) this.collectMinutes(done);
  }

  private collectMinutes(records: readonly MinuteRecord[]): void {
    if (records.length === 0) return;
    for (const m of records) this.minuteLog.push(m);
    this.comparison = compareFatigue(this.minuteLog);
    const driverId = this.deps.driverId ?? '';
    const stored = records.map((m) => ({ ...m, tripId: this.tripId, driverId }));
    this.minuteSaves.push(
      saveMinutes(stored)
        .then(() => (this.running ? this.deps.outbox?.enqueueMinutes(this.tripId) : undefined))
        .catch((error: unknown) => this.emit('error', error instanceof Error ? error : new Error('Could not save the minute history'))),
    );
  }

  /** Remembers the trip fatigue for the next trip of this driver. A failure here never disturbs the trip. */
  private async carryOn(t: number): Promise<void> {
    try {
      await storeCarriedEvidence(this.deps.driverId ?? null, this.engine.tripEvidence(t));
    } catch {
      // The next heartbeat tries again.
    }
  }

  private async heartbeat(): Promise<void> {
    await Promise.all([this.saveProvisional(), this.carryOn(performance.now())]);
  }

  /** Writes the in-progress trip so an interrupted session still leaves a record. */
  private async saveProvisional(): Promise<void> {
    try {
      const record = await this.buildRecord(null, performance.now() - this.startedPerf);
      await saveTrip(record);
      await this.deps.outbox?.enqueueTrip(record.id);
    } catch (error) {
      this.emit('error', error instanceof Error ? error : new Error('Could not save the trip'));
    }
  }

  private publish(): void {
    if (!this.running && this.lastHud === null) return;
    const hud: HudState = {
      status: this.running ? this.engine.getStatus() : IDLE_STATUS,
      elapsedMs: this.running ? performance.now() - this.startedPerf : (this.lastHud?.elapsedMs ?? 0),
      alert: this.escalation.state,
      wakeLock: !this.wakeLock.supported ? 'unsupported' : this.wakeLock.held ? 'held' : 'lost',
      camera: this.deps.runtime.camera.state,
      reducedQuality: this.quality.profile.label === 'reduced',
      resume: this.resume,
      offline: this.tracker?.offline ?? false,
      comparison: this.comparison,
    };
    this.lastHud = hud;
    this.emit('hud', hud);
  }
}
