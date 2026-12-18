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
import { classifyHide, type HideCause } from '../platform/hideCause';
import { appUpdater } from '../platform/updater';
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
import { MonitoringWatchdog, pauseMetrics, type PauseCause, type PausePeriod, type RecoveryStep } from './monitoringWatchdog';
import { CallInference, callMetrics, hiddenTogetherWithAudio, type CallSignal, type CallTransition } from './callInference';
import { ConnectivityTracker, type OfflinePeriod } from './connectivity';
import type { LivePictureConfig } from './context';
import { createFrameCapture, LivePictureSender } from './livePictures';
import { NetworkHistory, offlineMetrics, readConnection, type ConnectionLike } from './offlineReason';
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
  /** Set for a few seconds after detection came back by itself from a pause. */
  resume: { pausedMs: number; cause: PauseCause } | null;
  /** The phone has no connection, so the live view is unavailable. */
  offline: boolean;
  /** Latest past versus present comparison, refreshed once a minute. Null before the first minute is complete. */
  comparison: FatigueComparison | null;
  /** The screen could not be held awake after several attempts: the driver has to change phone settings. */
  screenAtRisk: boolean;
  /** Live pictures are being shared with the employer. */
  sharingPictures: boolean;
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
  /** Where to send live pictures. Pictures are sent only while `livePictures` is on in the alert settings. */
  livePictures?: LivePictureConfig | null;
  /** Trip fatigue evidence carried over from the driver's earlier trip, already decayed for the time off. */
  carriedEvidence?: number;
}

const HUD_INTERVAL_MS = 500;
const HEARTBEAT_MS = 60_000;
const PICTURE_TICK_MS = 1000;
/** How long the notice that monitoring resumed stays on screen. */
const RESUME_NOTICE_MS = 8000;
/** A window losing focus for less than this, for example a notification glance, is not recorded. */
const UNFOCUS_MIN_MS = 3000;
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
  private resumeShownAt = 0;
  private watchdog: MonitoringWatchdog | null = null;
  /** A recovery step is running, so the next one waits for it. */
  private recovering = false;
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
  // Possible phone call: signals are combined by CallInference; the event is open while a call is suspected.
  private readonly calls = new CallInference();
  private callEvent: DetectionEvent | null = null;
  private cameraMuted = false;
  private audioRunning = true;
  private lastAudioInterruptionAt: number | null = null;
  // Page hide bookkeeping, for the TAMPER_APP_HIDDEN metrics and the hidden-with-audio call signal.
  private hiddenAt: number | null = null;
  private hideInfo: { wakeLock: boolean; cause: HideCause } | null = null;
  private readonly history = new NetworkHistory();
  private pictures: LivePictureSender | null = null;
  private pictureTimer: ReturnType<typeof setInterval> | null = null;
  /** The page is closing for good: the live state reads 'closed' until it comes back. */
  private closedSent = false;
  private connection: (ConnectionLike & EventTarget) | null = null;
  private readonly onConnectionChange = (): void => this.sampleNetwork(true);
  private readonly onPageHide = (event: PageTransitionEvent): void => {
    if (!this.running) return;
    if (event.persisted) {
      // The page may come back from the back-forward cache, so this is a pause and not a close.
      void this.publisher?.sendNow('background', true);
      return;
    }
    this.closedSent = true;
    void this.publisher?.sendNow('closed', true);
    this.pictures?.dropOnClose();
  };
  private readonly onPageShow = (): void => {
    if (!this.running) return;
    this.closedSent = false;
    void this.publisher?.sendNow(this.liveState(), true);
  };

  constructor(private readonly deps: TripSessionDeps) {
    super();
    const { settings, alarm, voice, haptics, flash } = deps;
    this.engine = new DetectionEngine({
      tripId: this.tripId,
      baseline: deps.baseline,
      // Every time in a trip comes from performance.now(). Fixing the offset here keeps an event recorded after the
      // fact, such as a background stretch before the first analysed frame, at its real start time.
      epochOffsetMs: Date.now() - performance.now(),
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
      onHidden: (at, blurAgoMs) => this.handleHidden(at, blurAgoMs),
      onVisible: (at, hiddenMs) => this.handleReturn(at, hiddenMs),
      onUnfocused: (at, durationMs) => this.handleUnfocused(at, durationMs),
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
    this.watchdog = new MonitoringWatchdog(this.startedPerf);
    appUpdater.setTripActive(true);
    this.minutes = new MinuteAggregator(this.startedPerf, Date.parse(this.startedAtIso));
    this.tracker = new ConnectivityTracker({
      online: navigator.onLine,
      startMs: this.startedPerf,
      onPeriod: (period) => this.recordOffline(period),
    });
    window.addEventListener('online', this.onBrowserOnline);
    window.addEventListener('offline', this.onBrowserOffline);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onPageShow);
    this.connection = (navigator as Navigator & { connection?: ConnectionLike & EventTarget }).connection ?? null;
    this.connection?.addEventListener?.('change', this.onConnectionChange);
    this.sampleNetwork(true);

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
        this.handleFrame(performance.now());
        const state = this.engine.getDebugState();
        this.escalation.observe(isAttentive(state));
        this.recordMinute(frame.t, state);
        this.feed?.onFrame(frame, state);
      },
    });
    this.pipeline.start();

    this.visibility.start();
    // The driver may have left the app while the models were loading: that counts as a pause from the start.
    if (this.visibility.hidden) this.watchdog.hidden(performance.now(), false);
    void this.battery.start((info) => {
      this.batteryInfo = info;
      this.quality.setBattery(info, performance.now());
    });
    this.startLivePublishing();
    this.startLivePictures();
    this.unsubscribers.push(
      runtime.camera.on('state', (state) => this.handleCameraState(state)),
      runtime.camera.on('unrecovered', () => this.handleCameraLost()),
      runtime.camera.on('muted', (muted) => this.handleCameraMuted(muted)),
      this.deps.alarm.onAudioState((state) => this.handleAudioState(state)),
    );

    this.startMountDetection();
    this.hudTimer = setInterval(() => {
      const now = performance.now();
      this.mount.tick(now);
      this.applyCall(this.calls.tick(now));
      this.checkDetection(now);
      this.sampleNetwork(false);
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
    this.watchdog?.rest(performance.now());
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
    this.watchdog?.rest(performance.now());
    if (baseline) {
      this.engine.setBaseline(baseline);
      // The phone may have been moved to a new position, so the stand reference is taken again.
      if (this.mountMode === 'active') this.handleMountTransition(this.mount.captureReference(performance.now()));
    }
    if (this.running) this.pipeline?.start();
    this.publish();
  }

  /** Turns live pictures on or off, for example when the employer changes the setting during the trip. */
  setLivePictures(enabled: boolean): void {
    this.pictures?.setEnabled(enabled);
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
    appUpdater.setTripActive(false);
    this.pipeline?.stop();
    this.visibility.stop();
    // Marks the driver as no longer live. The attempt runs on its own and never holds up ending the trip.
    void this.publisher?.stop();
    this.publisher = null;
    window.removeEventListener('online', this.onBrowserOnline);
    window.removeEventListener('offline', this.onBrowserOffline);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onPageShow);
    this.connection?.removeEventListener?.('change', this.onConnectionChange);
    if (this.pictureTimer) clearInterval(this.pictureTimer);
    this.pictureTimer = null;
    // The last picture is removed in the background; ending the trip never waits for the network.
    void this.pictures?.stop();
    this.pictures = null;
    this.motion?.stop();
    this.battery.stop();
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    if (this.hudTimer) clearInterval(this.hudTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.hudTimer = null;
    this.heartbeatTimer = null;

    this.tracker?.finish(endPerf);
    await Promise.all(this.offlineSaves.splice(0));
    const openPause = this.watchdog?.finish(endPerf);
    if (openPause) await this.persist(this.pauseEvent(openPause));
    this.watchdog = null;
    for (const event of this.engine.finish(endPerf)) await this.persist(event);
    if (this.cameraLostEvent) {
      await this.persist({ ...this.cameraLostEvent, durationMs: Math.max(0, endPerf - (this.cameraLostAt ?? endPerf)) });
    }
    const callEnd = this.calls.finish(endPerf);
    if (callEnd?.kind === 'end' && this.callEvent) {
      await this.persist({ ...this.callEvent, durationMs: callEnd.durationMs, metrics: callMetrics(callEnd.signals) });
      this.callEvent = null;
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

  /**
   * The page was hidden. Records why it probably was (a guess, see classifyHide) and what the screen lock did, then
   * tells the dashboard at once: timers are throttled while hidden, so the next regular write may be far off.
   */
  private handleHidden(at: number, blurAgoMs: number | null): void {
    void notifyBackgrounded();
    if (!this.running) return;
    const wakeLock = this.wakeLock.heldAtHide();
    const cause = classifyHide({ wakeLockHeld: wakeLock, blurAgoMs });
    this.hideInfo = { wakeLock, cause };
    this.hiddenAt = at;
    this.history.hide(at);
    // Camera and audio signals are not trusted while hidden: browsers mute and suspend things on their own then.
    this.applyCall(this.calls.clearAll(at));
    this.watchdog?.hidden(at, this.callEvent !== null);
    // A full-screen call screen hides the page and takes the audio; a screen timing out does too, so that case is left out.
    if (cause !== 'screen_off' && hiddenTogetherWithAudio(at, this.lastAudioInterruptionAt)) this.setCallSignal('hidden_with_audio', true);
    void this.publisher?.sendNow('background', true);
    this.publish();
  }

  private handleReturn(at: number, hiddenMs: number): void {
    void clearBackgroundNotification();
    if (!this.running) return;
    const info = this.hideInfo ?? { wakeLock: false, cause: 'unknown' as HideCause };
    this.hideInfo = null;
    this.hiddenAt = null;
    this.history.show(at);
    this.applyCall(this.calls.set('hidden_with_audio', false, at));
    this.refreshCallSignals();
    const event = this.engine.recordEvent('TAMPER_APP_HIDDEN', 1, at - hiddenMs, hiddenMs, { wakeLock: info.wakeLock ? 1 : 0, cause: info.cause });
    this.noteLive(event);
    void this.persist(event);
    this.wakeLock.request().catch(() => undefined);
    if (this.watchdog && !this.detectionPaused) void this.recover(this.watchdog.visible(at));
    void this.publisher?.sendNow(this.liveState(), true);
    this.publish();
  }

  /** The window lost focus for a while without the page being hidden: a call banner, the notification shade, split screen. */
  private handleUnfocused(at: number, durationMs: number): void {
    if (!this.running || durationMs < UNFOCUS_MIN_MS) return;
    const event = this.engine.recordEvent('APP_UNFOCUSED', 1, at - durationMs, durationMs, {});
    this.noteLive(event);
    void this.persist(event);
  }

  // Keeping detection going: see MonitoringWatchdog.

  private handleFrame(now: number): void {
    // A frame or two can still arrive just after the page is hidden; the pause ends only once the app is in front.
    if (this.visibility.hidden) return;
    const pause = this.watchdog?.frame(now);
    if (!pause) return;
    const event = this.pauseEvent(pause);
    this.noteLive(event);
    void this.persist(event);
    this.resume = { pausedMs: pause.endedAt - pause.startedAt, cause: pause.cause };
    this.resumeShownAt = now;
    void this.publisher?.sendNow(this.liveState(), true);
  }

  private checkDetection(now: number): void {
    const watchdog = this.watchdog;
    if (!watchdog || this.recovering) return;
    const camera = this.deps.runtime.camera.state;
    const step = watchdog.tick({
      now,
      visible: !this.visibility.hidden,
      expected: this.running && !this.detectionPaused,
      callSuspected: this.callEvent !== null,
      cameraActive: camera === 'active',
    });
    if (step) void this.recover(step);
  }

  private async recover(step: RecoveryStep): Promise<void> {
    const { runtime } = this.deps;
    this.recovering = true;
    try {
      if (step === 'restart_loop') {
        runtime.ensurePlaying();
        this.pipeline?.restart();
      } else if (step === 'reload_models') {
        const models = await runtime.reloadModels();
        if (this.running) this.pipeline?.setVision(models.landmarker);
      } else {
        // The camera reconnects by itself after a lost track; reopening it then would only get in the way.
        const camera = runtime.camera.state;
        if (camera === 'reconnecting' || camera === 'starting') return;
        await runtime.restartCamera();
        if (this.running) {
          runtime.ensurePlaying();
          this.pipeline?.restart();
        }
      }
    } catch (error) {
      console.warn('Detection recovery step failed', step, error);
    } finally {
      this.recovering = false;
    }
  }

  private pauseEvent(pause: PausePeriod): DetectionEvent {
    return this.engine.recordEvent('MONITORING_PAUSED', 1, pause.startedAt, pause.endedAt - pause.startedAt, pauseMetrics(pause));
  }

  // Possible phone call.

  private setCallSignal(signal: CallSignal, on: boolean): void {
    // A signal can only switch on while the page is visible: camera and audio behave oddly while hidden.
    if (on && this.visibility.hidden && signal !== 'hidden_with_audio') return;
    this.applyCall(this.calls.set(signal, on, performance.now()));
  }

  /** Re-reads the camera and audio state, for example when the page is visible again. */
  private refreshCallSignals(): void {
    const camera = this.deps.runtime.camera.state;
    this.setCallSignal('camera_muted', this.cameraMuted);
    this.setCallSignal('camera_ended', camera === 'reconnecting' || camera === 'failed');
    this.setCallSignal('audio_interrupted', !this.audioRunning);
  }

  private handleCameraMuted(muted: boolean): void {
    this.cameraMuted = muted;
    this.setCallSignal('camera_muted', muted);
  }

  private handleAudioState(state: string): void {
    const running = state === 'running';
    this.audioRunning = running;
    if (!running) this.lastAudioInterruptionAt = performance.now();
    if (this.visibility.hidden) {
      const cause = this.hideInfo?.cause;
      if (!running && cause !== 'screen_off' && hiddenTogetherWithAudio(this.hiddenAt, this.lastAudioInterruptionAt)) this.setCallSignal('hidden_with_audio', true);
      return;
    }
    this.setCallSignal('audio_interrupted', !running);
  }

  private applyCall(transition: CallTransition | null): void {
    if (!transition || !this.running) return;
    if (transition.kind === 'start') {
      this.callEvent = this.engine.recordEvent('PHONE_CALL', 1, transition.at, 0, callMetrics(transition.signals));
      this.noteLive(this.callEvent);
      return;
    }
    const event = this.callEvent;
    this.callEvent = null;
    if (event) void this.persist({ ...event, durationMs: transition.durationMs, metrics: callMetrics(transition.signals) });
  }

  private sampleNetwork(force: boolean): void {
    if (!navigator.onLine) return;
    const battery = this.batteryInfo;
    this.history.sample(
      performance.now(),
      {
        ...readConnection(this.connection ?? undefined),
        ...(battery ? { battery: battery.level, charging: battery.charging } : {}),
        visible: !this.visibility.hidden,
      },
      force,
    );
  }

  private handleCameraState(state: CameraState): void {
    if (state === 'reconnecting') this.cameraLostAt ??= performance.now();
    if (state === 'failed') this.handleCameraLost();
    if (state === 'active') this.finishCameraLoss();
    this.setCallSignal('camera_ended', state === 'reconnecting' || state === 'failed');
    this.publish();
  }

  /**
   * The camera did not come back in time: record the event and sound the alarm. While a possible phone call is
   * suspected, the same cause is already recorded as PHONE_CALL, so the event is marked and the alarm stays quiet:
   * one cause, one alert, and no siren in the middle of a call.
   */
  private handleCameraLost(): void {
    if (!this.running || this.cameraLostEvent) return;
    const lostAt = this.cameraLostAt ?? performance.now();
    this.cameraLostAt = lostAt;
    const duringCall = this.calls.suspected;
    this.cameraLostEvent = this.engine.recordEvent('CAMERA_LOST', 2, lostAt, 0, duringCall ? { duringCall: 1 } : {});
    this.noteLive(this.cameraLostEvent);
    if (!duringCall) this.escalation.handleStart(this.cameraLostEvent);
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
      metrics: offlineMetrics(period, this.history.assess(period)),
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

  /** Live pictures are sent only when the employer allows it for this driver. The setting can change during the trip. */
  private startLivePictures(): void {
    const config = this.deps.livePictures;
    if (!config) return;
    const { video } = this.deps.runtime;
    this.pictures = new LivePictureSender({
      sink: config.sink,
      identity: config.identity,
      tripId: this.tripId,
      capture: createFrameCapture(video, () => this.deps.runtime.camera.state === 'active'),
      isOnline: () => navigator.onLine,
      isVisible: () => !this.visibility.hidden,
    });
    this.pictures.setEnabled(this.deps.settings.livePictures);
    this.pictureTimer = setInterval(() => void this.pictures?.tick(), PICTURE_TICK_MS);
  }

  private liveState(): LiveState {
    if (this.closedSent) return 'closed';
    if (this.visibility.hidden) return 'background';
    if (this.detectionPaused) return 'calibrating';
    if (this.watchdog?.paused) return 'paused';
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
    if (this.resume && performance.now() - this.resumeShownAt > RESUME_NOTICE_MS) this.resume = null;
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
      screenAtRisk: this.wakeLock.atRisk,
      sharingPictures: this.pictures?.active ?? false,
    };
    this.lastHud = hud;
    this.emit('hud', hud);
  }
}
