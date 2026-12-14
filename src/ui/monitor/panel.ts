import type { DebugFrame, EngineDebugState } from '../../detection/debug';
import type { DetectionEvent, DetectionEventType } from '../../detection/types';
import { el, eventLabel, formatDurationShort } from '../dom';
import type { MonitorEnvironment } from '../../app/monitorFeed';
import { createCards, type CardContext, type CardView } from './cards';
import { EventLog, type LogEntry } from './eventLog';
import { Presence } from './presence';
import { Sparkline } from './sparkline';

/** DOM writes happen at most about nine times a second, however fast frames arrive. */
export const RENDER_INTERVAL_MS = 110;

export interface PanelOptions {
  isActive: (type: DetectionEventType) => boolean;
  mirrored: () => boolean;
}

const EMPTY_TEXT = 'No events yet. Blink, yawn or look away and detections appear here.';

function clockTime(epochMs: number): string {
  const d = new Date(epochMs);
  const pair = (n: number) => String(n).padStart(2, '0');
  return `${pair(d.getHours())}:${pair(d.getMinutes())}:${pair(d.getSeconds())}`;
}

/**
 * The detector cards and the live event log. Feed it every frame with
 * `push()`; it records samples each time but touches the DOM and the canvas only
 * about nine times a second, and not at all while the cards are out of sight. Short conditions are latched so they stay visible.
 */
export class MonitorPanel {
  /** Grid of detector cards. */
  readonly cardsElement: HTMLElement;
  /** Live event list. */
  readonly logElement: HTMLElement;
  readonly log = new EventLog();

  private readonly spark = new Sparkline();
  private readonly cards: CardView[];
  private readonly list = el('ol', { className: 'mon-log-list', attrs: { 'aria-label': 'Detected events, newest first' } });
  private readonly empty = el('p', { className: 'mon-empty', text: EMPTY_TEXT });
  private readonly context: CardContext;
  private readonly presence: Presence;
  private lastRenderT = Number.NEGATIVE_INFINITY;
  private lastLogRevision = -1;
  private blinkCount = 0;
  private blinkSeq = 0;
  private environment: MonitorEnvironment = { profile: '--', delegate: '--' };

  constructor(private readonly options: PanelOptions) {
    this.cards = createCards(this.spark);
    this.cardsElement = el('div', { className: 'mon-grid' }, ...this.cards.map((c) => c.card.element));
    this.logElement = el(
      'section',
      { className: 'mon-log', attrs: { 'aria-label': 'Live event log' } },
      el('h2', { className: 'mon-log-title', text: 'Live event log' }),
      this.empty,
      this.list,
    );
    this.context = {
      frame: undefined as unknown as DebugFrame,
      s: undefined as unknown as EngineDebugState,
      env: this.environment,
      mirrored: true,
      isActive: options.isActive,
    };
    this.presence = new Presence(this.cardsElement);
    this.renderLog();
  }

  setEnvironment(env: MonitorEnvironment): void {
    this.environment = env;
    this.context.env = env;
  }

  /** Called for every processed frame. */
  push(frame: DebugFrame, s: Readonly<EngineDebugState>): void {
    if (frame.face) this.spark.push(s.t, frame.face.ear);
    if (s.blinkCount !== this.blinkCount) {
      if (s.blinkCount > this.blinkCount) this.addBlink(s.lastBlinkMs);
      this.blinkCount = s.blinkCount;
    }
    if (s.t - this.lastRenderT < RENDER_INTERVAL_MS || !this.presence.visible) return;
    this.lastRenderT = s.t;
    this.render(frame, s);
  }

  /** Records engine events in the log. Pass the lists from the pipeline update. */
  noteEvents(started: readonly DetectionEvent[], ended: readonly DetectionEvent[]): void {
    for (const event of started) {
      this.log.add({ key: event.id, at: Date.parse(event.startedAt), type: event.type, level: event.level, durationMs: null });
    }
    for (const event of ended) {
      this.log.finish(event.id, event.durationMs, {
        key: event.id,
        at: Date.parse(event.startedAt),
        type: event.type,
        level: event.level,
      });
    }
  }

  /** Clears history, for example when monitoring restarts. */
  reset(): void {
    this.spark.clear();
    this.log.clear();
    this.blinkCount = 0;
    this.lastRenderT = Number.NEGATIVE_INFINITY;
    for (const view of this.cards) {
      view.reset?.();
      view.card.reset();
    }
    this.renderLog();
  }

  dispose(): void {
    this.spark.dispose();
    this.presence.dispose();
  }

  private addBlink(durationMs: number): void {
    this.blinkSeq += 1;
    this.log.add({ key: `blink-${this.blinkSeq}`, at: Date.now(), type: 'BLINK', level: 0, durationMs });
  }

  private render(frame: DebugFrame, s: Readonly<EngineDebugState>): void {
    const ctx = this.context;
    ctx.frame = frame;
    ctx.s = s;
    ctx.mirrored = this.options.mirrored();
    for (const view of this.cards) view.update(ctx);
    this.spark.draw(s.t, s.earThreshold);
    if (this.log.revision !== this.lastLogRevision) this.renderLog();
  }

  private renderLog(): void {
    this.lastLogRevision = this.log.revision;
    this.empty.hidden = this.log.items.length > 0;
    this.list.replaceChildren(...this.log.items.map(logRow));
  }
}

function logRow(entry: LogEntry): HTMLElement {
  const level = entry.level === 0 ? 'info' : `L${entry.level}`;
  return el(
    'li',
    { className: 'mon-log-row', attrs: { 'data-level': String(entry.level) } },
    el('time', { className: 'mon-log-time', text: clockTime(entry.at) }),
    el('span', { className: 'mon-log-type', text: entry.type === 'BLINK' ? 'Blink' : eventLabel(entry.type) }),
    el('span', { className: 'mon-log-level', text: level }),
    el('span', { className: 'mon-log-duration', text: entry.durationMs === null ? 'ongoing' : formatDurationShort(entry.durationMs) }),
  );
}
