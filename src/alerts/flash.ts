import type { AlertLevel } from '../detection/types';

const COLORS: Record<AlertLevel, string> = {
  0: 'transparent',
  1: 'rgba(245, 158, 11, 0.55)',
  2: 'rgba(220, 38, 38, 0.65)',
  3: 'rgba(220, 38, 38, 0.9)',
};

const FLASH_MS: Record<AlertLevel, number> = { 0: 0, 1: 800, 2: 450, 3: 250 };

/**
 * Full-screen overlay controller. Flashes by toggling opacity; when the user
 * prefers reduced motion it shows a steady colour instead.
 */
export class Flash {
  private readonly element: HTMLElement;
  private animation: Animation | null = null;
  private readonly reducedMotion: MediaQueryList | null;

  constructor(element?: HTMLElement) {
    this.element = element ?? Flash.createOverlay();
    this.reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  }

  private static createOverlay(): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '1000',
      opacity: '0',
    });
    document.body.append(el);
    return el;
  }

  show(level: AlertLevel): void {
    this.hide();
    if (level === 0) return;
    this.element.style.backgroundColor = COLORS[level];
    if (this.reducedMotion?.matches || typeof this.element.animate !== 'function') {
      this.element.style.opacity = '1';
      return;
    }
    this.animation = this.element.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], {
      duration: FLASH_MS[level] * 2,
      iterations: Infinity,
      easing: 'steps(2, jump-none)',
    });
  }

  hide(): void {
    this.animation?.cancel();
    this.animation = null;
    this.element.style.opacity = '0';
  }
}
