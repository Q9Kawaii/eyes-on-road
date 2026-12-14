import type { MonitorFeed, MonitorSource } from '../../app/monitorFeed';
import type { VisionRuntime } from '../../app/runtime';
import type { DetectionEventType } from '../../detection/types';
import { el } from '../dom';
import { OverlayRenderer } from './overlay';
import { MonitorPanel } from './panel';

const ENVIRONMENT_EVERY_FRAMES = 30;

/**
 * The shared live monitor layout: a large mirrored camera preview with an
 * overlay canvas, the detector cards and the event log. Screens add their own
 * controls to `controls` and connect a detection session through `attach`.
 */
export class MonitorView {
  readonly element: HTMLElement;
  /** Container for the video and overlay. Pass it to `VisionRuntime.mount`. */
  readonly preview: HTMLElement;
  /** Slot under the preview for buttons and toggles. */
  readonly controls: HTMLElement;
  readonly panel: MonitorPanel;
  readonly feed: MonitorFeed;

  private readonly overlay: OverlayRenderer;
  private source: MonitorSource | null = null;
  private frames = 0;

  constructor(private readonly runtime: VisionRuntime) {
    const canvas = el('canvas', { className: 'mon-canvas', attrs: { 'aria-hidden': 'true' } });
    this.preview = el('div', { className: 'mon-preview' }, canvas);
    this.controls = el('div', { className: 'mon-controls' });
    this.overlay = new OverlayRenderer(canvas);
    this.panel = new MonitorPanel({
      isActive: (type: DetectionEventType) => this.source?.isActive(type) ?? false,
      mirrored: () => this.runtime.mirrored,
    });
    this.feed = {
      onFrame: (frame, state) => {
        this.overlay.mirrored = this.runtime.mirrored;
        this.overlay.draw(frame, state);
        if (this.source && this.frames % ENVIRONMENT_EVERY_FRAMES === 0) this.panel.setEnvironment(this.source.environment());
        this.frames += 1;
        this.panel.push(frame, state);
      },
      onEvents: (started, ended) => this.panel.noteEvents(started, ended),
    };
    this.element = el(
      'div',
      { className: 'mon-layout' },
      el('div', { className: 'mon-stage' }, this.preview, this.controls),
      this.panel.cardsElement,
      this.panel.logElement,
    );
  }

  /** Connects the session whose detectors this view shows, or disconnects with null. */
  attach(source: MonitorSource | null): void {
    this.source = source;
    this.frames = 0;
    if (source === null) this.overlay.clear();
  }

  setOverlayVisible(visible: boolean): void {
    this.overlay.enabled = visible;
    if (!visible) this.overlay.clear();
  }

  /** Puts the camera video into the preview. */
  mountVideo(): void {
    this.runtime.mount(this.preview, true);
  }

  reset(): void {
    this.panel.reset();
    this.overlay.clear();
  }

  dispose(): void {
    this.overlay.dispose();
    this.panel.dispose();
  }
}
