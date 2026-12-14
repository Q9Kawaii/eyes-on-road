/**
 * Tells whether an element can be seen: it is inside the viewport, not hidden
 * with display none, and the page itself is in the foreground. Drawing for a
 * view nobody can see is wasted work on a phone, so the monitor skips it.
 */
export class Presence {
  private onScreen = true;
  private observer: IntersectionObserver | null = null;

  constructor(target: Element) {
    if (typeof IntersectionObserver !== 'function') return;
    this.observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) this.onScreen = last.isIntersecting;
    });
    this.observer.observe(target);
  }

  get visible(): boolean {
    return this.onScreen && !document.hidden;
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
  }
}
