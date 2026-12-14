import { SampleRing } from './sampleRing';

export const SPARKLINE_SPAN_MS = 10_000;
const CAPACITY = 900;

const LINE = '#1d4ed8';
const DIP = '#dc2626';
const THRESHOLD = '#d97706';

/**
 * Scrolling plot of the eye aspect ratio over the last ten seconds with the
 * closed-eye threshold. Every frame is kept, so a single-frame dip is drawn.
 */
export class Sparkline {
  readonly element: HTMLCanvasElement;
  private readonly ring = new SampleRing(CAPACITY);
  private readonly context: CanvasRenderingContext2D | null;
  private cssWidth = 0;
  private cssHeight = 0;
  private resizeObserver: ResizeObserver | null = null;

  // State for the visitor callbacks, kept as fields so drawing allocates nothing.
  private now = 0;
  private yMax = 0.5;
  private threshold = 0;
  private prevX = 0;
  private prevY = 0;
  private prevLow = false;
  private started = false;

  constructor() {
    this.element = document.createElement('canvas');
    this.element.className = 'mon-spark';
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'Eye aspect ratio over the last 10 seconds');
    this.context = this.element.getContext('2d');
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.element);
    }
  }

  push(t: number, ear: number): void {
    this.ring.push(t, ear);
  }

  clear(): void {
    this.ring.clear();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  draw(now: number, threshold: number): void {
    const ctx = this.context;
    if (!ctx) return;
    // The size is kept up to date by the resize observer; a hidden canvas has none and is not drawn.
    if (this.cssWidth === 0) return;
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    this.now = now;
    this.threshold = threshold;
    this.yMax = Math.max(0.2, threshold * 2.2);

    // Threshold line.
    const ty = this.y(threshold);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = THRESHOLD;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(this.cssWidth, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    // Trace: blue above the threshold, red where the eye was closed.
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    this.started = false;
    this.ring.forEachSince(now, SPARKLINE_SPAN_MS, this.visit);
  }

  private y(value: number): number {
    const pad = 3;
    const usable = Math.max(1, this.cssHeight - pad * 2);
    return pad + (1 - Math.min(1, Math.max(0, value / this.yMax))) * usable;
  }

  private readonly visit = (t: number, value: number): void => {
    const ctx = this.context;
    if (!ctx) return;
    const x = ((t - (this.now - SPARKLINE_SPAN_MS)) / SPARKLINE_SPAN_MS) * this.cssWidth;
    const y = this.y(value);
    const low = value < this.threshold;
    if (this.started) {
      ctx.strokeStyle = low || this.prevLow ? DIP : LINE;
      ctx.beginPath();
      ctx.moveTo(this.prevX, this.prevY);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    this.started = true;
    this.prevX = x;
    this.prevY = y;
    this.prevLow = low;
  };

  private resize(): void {
    const rect = this.element.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width === 0 || height === 0) return;
    this.cssWidth = width;
    this.cssHeight = height;
    this.element.width = Math.round(width * ratio);
    this.element.height = Math.round(height * ratio);
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
}
