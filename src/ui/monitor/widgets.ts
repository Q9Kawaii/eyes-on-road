import { el } from '../dom';

export type Light = 'idle' | 'ok' | 'building' | 'triggered';
export type Tone = 'ok' | 'warn' | 'bad' | 'info';

const RANK: Record<Light, number> = { idle: 0, ok: 1, building: 2, triggered: 3 };
const LIGHT_TEXT: Record<Light, string> = { idle: 'IDLE', ok: 'OK', building: 'BUILDING', triggered: 'TRIGGERED' };

/** A text node that is written only when its value changes. */
export class TextSlot {
  readonly element: HTMLElement;
  private last = '';

  constructor(className = '', initial = '') {
    this.element = el('span', { className, text: initial });
    this.last = initial;
  }

  set(text: string): void {
    if (text === this.last) return;
    this.last = text;
    this.element.textContent = text;
  }

  /** Sets a data attribute used by the styles, again only on change. */
  tone(tone: Tone | 'idle'): void {
    if (this.element.dataset.tone !== tone) this.element.dataset.tone = tone;
  }
}

/** A horizontal meter with optional fixed markers. Drawn with a transform, so no layout work. */
export class Bar {
  readonly element: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly peak: HTMLElement;
  private lastFill = -1;
  private lastPeak = -1;
  private lastTone = '';

  constructor(markers: readonly { at: number; label?: string }[] = [], className = '') {
    this.fill = el('div', { className: 'mon-bar-fill' });
    this.peak = el('i', { className: 'mon-bar-peak' });
    this.element = el('div', { className: `mon-bar ${className}`.trim() }, this.fill, this.peak);
    for (const marker of markers) this.addMarker(marker.at, marker.label);
  }

  addMarker(at: number, label?: string): HTMLElement {
    // Set through the style object: the content security policy blocks a style attribute.
    const mark = el('i', { className: 'mon-bar-mark' });
    mark.style.left = `${(clamp01(at) * 100).toFixed(2)}%`;
    if (label) mark.dataset.label = label;
    this.element.append(mark);
    return mark;
  }

  moveMarker(mark: HTMLElement, at: number): void {
    const left = `${(clamp01(at) * 100).toFixed(2)}%`;
    if (mark.style.left !== left) mark.style.left = left;
  }

  /** Fill from 0 to 1. */
  set(fraction: number, tone: Tone = 'ok'): void {
    const value = Math.round(clamp01(fraction) * 1000) / 1000;
    if (value !== this.lastFill) {
      this.lastFill = value;
      this.fill.style.transform = `scaleX(${value})`;
    }
    if (tone !== this.lastTone) {
      this.lastTone = tone;
      this.element.dataset.tone = tone;
    }
  }

  /** A thin marker that remembers the highest recent value, from 0 to 1. Negative hides it. */
  setPeak(fraction: number): void {
    const value = fraction < 0 ? -1 : Math.round(clamp01(fraction) * 1000) / 1000;
    if (value === this.lastPeak) return;
    this.lastPeak = value;
    this.peak.style.opacity = value < 0 ? '0' : '1';
    if (value >= 0) this.peak.style.left = `${(value * 100).toFixed(1)}%`;
  }
}

/**
 * Keeps a building or triggered light on for a minimum time so a very short
 * condition is still visible. Lower states pass through unchanged.
 */
export class LightLatch {
  private held: Light = 'idle';
  private until = Number.NEGATIVE_INFINITY;

  constructor(private readonly holdMs = 400) {}

  apply(now: number, light: Light): Light {
    if (RANK[light] >= RANK.building && RANK[light] >= RANK[this.held]) {
      this.held = light;
      this.until = now + this.holdMs;
      return light;
    }
    if (RANK[this.held] >= RANK.building && now < this.until) return this.held;
    this.held = 'idle';
    return light;
  }

  reset(): void {
    this.held = 'idle';
    this.until = Number.NEGATIVE_INFINITY;
  }
}

/** A detector card: header with a status light and a body for the detector's numbers. */
export class Card {
  readonly element: HTMLElement;
  readonly body: HTMLElement;
  private readonly status: HTMLElement;
  private readonly latch = new LightLatch();
  private lastLight: Light | '' = '';

  constructor(readonly id: string, title: string, options: { wide?: boolean } = {}) {
    this.status = el('span', { className: 'mon-status' });
    this.body = el('div', { className: 'mon-body' });
    const heading = el('h3', { className: 'mon-title', text: title });
    this.element = el(
      'section',
      { className: 'mon-card', attrs: { 'data-detector': id, 'aria-label': title } },
      el('header', { className: 'mon-head' }, el('span', { className: 'mon-light', attrs: { 'aria-hidden': 'true' } }), heading, this.status),
      this.body,
    );
    if (options.wide) this.element.dataset.wide = 'true';
    this.setLight('idle');
  }

  /** Applies the minimum hold time, then shows the light. */
  light(now: number, light: Light): void {
    this.setLight(this.latch.apply(now, light));
  }

  reset(): void {
    this.latch.reset();
    this.setLight('idle');
  }

  private setLight(light: Light): void {
    if (light === this.lastLight) return;
    this.lastLight = light;
    this.element.dataset.light = light;
    this.status.textContent = LIGHT_TEXT[light];
  }
}

/** A labelled row: small caption on the left, value on the right, optional bar beneath. */
export function metricRow(label: string, value: TextSlot, bar?: Bar): HTMLElement {
  return el(
    'div',
    { className: 'mon-row' },
    el('span', { className: 'mon-label', text: label }),
    value.element,
    bar ? bar.element : null,
  );
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}
