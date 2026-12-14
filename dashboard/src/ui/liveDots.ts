import { el } from '../../../src/ui/dom';
import { classifyLive } from '../../../src/shared/liveStatus';
import type { DashContext } from '../context';
import { LiveFeed } from '../data/liveFeed';
import { hrefFor } from '../router';

/**
 * Small "Live" markers next to drivers who are on the road. One feed serves every marker on the page: Realtime
 * changes and a five second poll keep it current, and the markers are re-checked every second so a driver whose
 * updates stop loses the marker after fifteen seconds.
 */
export class LiveDots {
  private feed: LiveFeed | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void) | null = null;
  private markers = new Map<string, HTMLElement[]>();
  private readonly created = new WeakMap<HTMLElement, number>();

  constructor(private readonly ctx: DashContext) {}

  /** Forgets the markers of an earlier render. Call it before drawing a table again. */
  reset(): void {
    this.markers = new Map();
  }

  /** A hidden marker for the driver that shows itself while the driver is live. */
  dot(driverId: string, kind: 'dot' | 'badge' = 'dot'): HTMLElement {
    const marker =
      kind === 'dot'
        ? el('a', { className: 'lv-dot', text: '', attrs: { href: hrefFor({ name: 'liveDriver', param: driverId }), title: 'Live now', 'aria-label': 'Live now', hidden: '' } })
        : el('a', { className: 'badge badge-low lv-badge', text: 'Live', attrs: { href: hrefFor({ name: 'liveDriver', param: driverId }), title: 'This driver is on the road. Open the live view.', hidden: '' } });
    const list = this.markers.get(driverId) ?? [];
    this.created.set(marker, Date.now());
    list.push(marker);
    this.markers.set(driverId, list);
    this.ensureStarted();
    this.refresh();
    return marker;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.feed?.dispose();
    if (this.timer) clearInterval(this.timer);
    this.feed = null;
    this.timer = null;
    this.unsubscribe = null;
    this.markers = new Map();
  }

  private ensureStarted(): void {
    if (this.feed) return;
    this.feed = new LiveFeed(this.ctx.liveSource());
    this.unsubscribe = this.feed.onChange(() => this.refresh());
    this.feed.start();
    this.timer = setInterval(() => this.refresh(), 1000);
  }

  private refresh(): void {
    const now = Date.now();
    for (const [driverId, list] of this.markers) {
      // A table that sorts or redraws leaves old markers behind; they are dropped once they are off the page.
      const kept = list.filter((m) => m.isConnected || now - (this.created.get(m) ?? now) < 2000);
      if (kept.length !== list.length) this.markers.set(driverId, kept);
      const row = this.feed?.get(driverId);
      const live = row !== undefined && classifyLive(row, now) === 'live';
      for (const marker of kept) if (marker.hidden === live) marker.hidden = !live;
    }
  }
}
