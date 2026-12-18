import type { Alarm } from '../alerts/alarm';
import { DemoAlerts } from '../alerts/demoAlerts';
import type { Flash } from '../alerts/flash';
import type { AlertLevel } from '../detection/types';
import { DetectionEngine } from '../detection/engine';
import { DetectionPipeline } from '../detection/pipeline';
import type { Baseline, DetectionEventType, Sensitivity } from '../detection/types';
import { BatteryMonitor, type BatteryInfo } from '../platform/battery';
import { AdaptiveQuality } from '../platform/performance';
import type { DebugFrame } from '../detection/debug';
import { MotionFeed, motionUsable } from '../sensors/motion';
import { MountMonitor } from '../sensors/mount';
import { getFaceDelegate } from '../vision/delegate';
import type { MonitorEnvironment, MonitorFeed, MonitorSource } from './monitorFeed';
import { LivePublisher, type LivePushConfig } from './livePublisher';
import { snapshotFromMonitor } from './liveSnapshot';
import type { VisionRuntime } from './runtime';
import type { LiveReadings } from '../shared/liveStatus';

export interface LiveSessionDeps {
  runtime: VisionRuntime;
  alarm: Alarm;
  flash: Flash;
  baseline: Baseline;
  sensitivity: Sensitivity;
  feed: MonitorFeed;
  /** Called when the level shown by the alerts changes. Level 1 is a silent hint. */
  onAlertLevel?: (level: AlertLevel) => void;
  /** Publishes the readouts to the fleet dashboard while the driver is signed in. Null otherwise. */
  live?: LivePushConfig | null;
}

const ALERT_TICK_MS = 100;

/**
 * Camera, pipeline and engine for the live monitor. Nothing is saved or queued
 * for synchronisation: events only reach the screen and the demo alerts.
 */
export class LiveSession implements MonitorSource {
  private readonly engine: DetectionEngine;
  private readonly alerts: DemoAlerts;
  private readonly quality: AdaptiveQuality;
  private pipeline: DetectionPipeline | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly mount = new MountMonitor();
  private motion: MotionFeed | null = null;
  private mountTracked = false;
  private publisher: LivePublisher | null = null;
  private lastFrame: DebugFrame | null = null;
  private batteryInfo: BatteryInfo | null = null;
  private readonly battery = new BatteryMonitor();

  constructor(private readonly deps: LiveSessionDeps) {
    this.engine = new DetectionEngine({ tripId: 'live-monitor', baseline: deps.baseline, sensitivity: deps.sensitivity });
    this.alerts = new DemoAlerts({ alarm: deps.alarm, flash: deps.flash }, undefined, (level) => deps.onAlertLevel?.(level));
    this.quality = new AdaptiveQuality((profile) => {
      this.pipeline?.setTargetFps(profile.fps);
      void deps.runtime.applyProfile(profile);
    });
  }

  get active(): boolean {
    return this.running;
  }

  /** Starts the pipeline. The camera must already be running. */
  async start(): Promise<void> {
    const { runtime, feed } = this.deps;
    const models = await runtime.loadModels();
    if (this.running) return;
    this.running = true;
    this.pipeline = new DetectionPipeline({
      video: runtime.video,
      vision: models.landmarker,
      engine: this.engine,
      onUpdate: (update) => {
        for (const event of update.started) {
          this.alerts.handleStart(event.id, event.type, event.level);
          this.publisher?.noteEvent({ type: event.type, level: event.level, at: event.startedAt });
        }
        for (const event of update.ended) this.alerts.handleEnd(event.id);
        feed.onEvents(update.started, update.ended);
      },
      onFrame: (ms, now) => this.quality.report(ms, now),
      onDebug: (frame) => {
        this.lastFrame = frame;
        feed.onFrame(frame, this.engine.getDebugState());
      },
    });
    this.pipeline.start();
    // The Stand card shows the angle from the orientation at the start. Nothing is logged or sounded here.
    if (runtime.device?.source !== 'webcam') {
      this.mountTracked = true;
      if (motionUsable()) {
        this.mount.captureReference(performance.now());
        this.motion = new MotionFeed(this.mount, () => undefined);
        this.motion.start();
      }
    }
    this.timer = setInterval(() => this.alerts.tick(), ALERT_TICK_MS);
    void this.battery.start((info) => {
      this.batteryInfo = info;
    });
    const { live } = this.deps;
    if (live) {
      this.publisher = new LivePublisher({
        ...live,
        tripId: null,
        startedAt: new Date().toISOString(),
        readings: () => this.readings(),
        state: () => (document.visibilityState === 'hidden' ? 'background' : 'driving'),
        isOnline: () => navigator.onLine,
      });
      this.publisher.start();
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  /** Tells the dashboard at once when the page hides or returns, because timers are throttled while hidden. */
  private readonly onVisibility = (): void => {
    void this.publisher?.sendNow(document.visibilityState === 'hidden' ? 'background' : 'driving', true);
  };

  private readings(): Partial<LiveReadings> {
    if (!this.lastFrame) return {};
    return snapshotFromMonitor({
      source: this,
      s: this.engine.getDebugState(),
      frame: this.lastFrame,
      battery: this.batteryInfo,
      events: this.publisher?.events ?? [],
    });
  }

  stop(): void {
    this.running = false;
    this.pipeline?.stop();
    this.pipeline = null;
    this.motion?.stop();
    this.motion = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
    void this.publisher?.stop();
    this.publisher = null;
    this.battery.stop();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.alerts.reset();
  }

  setSound(enabled: boolean): void {
    this.alerts.setSound(enabled);
  }

  isActive(type: DetectionEventType): boolean {
    return this.engine.isActive(type);
  }

  environment(): MonitorEnvironment {
    this.mount.tick(performance.now());
    const base = { profile: this.quality.profile.label, delegate: getFaceDelegate() ?? '--' };
    if (!this.mountTracked) return base;
    return { ...base, mount: this.motion ? this.mount.state : { status: 'unavailable', angleDeg: null } };
  }
}
