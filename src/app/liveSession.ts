import type { Alarm } from '../alerts/alarm';
import { DemoAlerts } from '../alerts/demoAlerts';
import type { Flash } from '../alerts/flash';
import type { AlertLevel } from '../detection/types';
import { DetectionEngine } from '../detection/engine';
import { DetectionPipeline } from '../detection/pipeline';
import type { Baseline, DetectionEventType, Sensitivity } from '../detection/types';
import { AdaptiveQuality } from '../platform/performance';
import { MotionFeed, motionUsable } from '../sensors/motion';
import { MountMonitor } from '../sensors/mount';
import { getFaceDelegate } from '../vision/delegate';
import type { MonitorEnvironment, MonitorFeed, MonitorSource } from './monitorFeed';
import type { VisionRuntime } from './runtime';

export interface LiveSessionDeps {
  runtime: VisionRuntime;
  alarm: Alarm;
  flash: Flash;
  baseline: Baseline;
  sensitivity: Sensitivity;
  feed: MonitorFeed;
  /** Called when the level shown by the alerts changes. Level 1 is a silent hint. */
  onAlertLevel?: (level: AlertLevel) => void;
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
        for (const event of update.started) this.alerts.handleStart(event.id, event.type, event.level);
        for (const event of update.ended) this.alerts.handleEnd(event.id);
        feed.onEvents(update.started, update.ended);
      },
      onFrame: (ms, now) => this.quality.report(ms, now),
      onDebug: (frame) => feed.onFrame(frame, this.engine.getDebugState()),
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
  }

  stop(): void {
    this.running = false;
    this.pipeline?.stop();
    this.pipeline = null;
    this.motion?.stop();
    this.motion = null;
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
