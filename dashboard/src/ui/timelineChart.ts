import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { CATEGORIES, categoryOf, DURATION_TYPES, labelOf } from '../analytics/eventCategories';
import { describeEvent, formatClock, formatSpan, levelText } from '../analytics/eventReading';
import { formatElapsed, timelineLayout, timeTicks, type TimelineItem } from '../analytics/timeline';
import { markIcon, markPath } from './marks';
import { linear } from './scale';
import { svg } from './svg';

const GEOM = { width: 1000, left: 214, right: 24, top: 12, lane: 38, axis: 46, minBar: 5, hit: 24 };
let counter = 0;

function tooltipContent(trip: DbTrip, event: DbEvent): HTMLElement {
  const elapsed = Date.parse(event.started_at) - Date.parse(trip.started_at);
  return el(
    'div',
    {},
    el('strong', { text: labelOf(event.type) }),
    el('p', { className: 'tl-tip-line', text: `${formatClock(event.started_at)}  (+${formatElapsed(elapsed)} into the trip)` }),
    el('p', { className: 'tl-tip-line', text: `Duration ${formatSpan(event.duration_ms)}  |  ${levelText(event.level)}${event.false_alarm ? '  |  reported as a false alarm' : ''}` }),
    el('p', { className: 'tl-tip-reading', text: describeEvent(event) }),
  );
}

/**
 * Events on a time axis, one lane per event type, grouped by category. Each event is a mark in its category's
 * shape and colour, with a bar for its duration. Hover, focus or a tap opens a tooltip. False alarms are drawn
 * dashed and faint. The axis shows clock time above elapsed time. The chart scrolls sideways inside its box.
 *
 * `events` are the ones to draw; `all` keeps the time axis steady when a filter hides some.
 */
export function timelineChart(trip: DbTrip, events: readonly DbEvent[], all: readonly DbEvent[] = events): HTMLElement {
  const id = `timeline-${(counter += 1)}`;
  const layout = timelineLayout(trip, events, all);
  const { width, left, right, top, lane, axis, minBar, hit } = GEOM;
  const plotHeight = Math.max(1, layout.lanes.length) * lane;
  const height = top + plotHeight + axis;
  const x = linear(0, layout.durationMs, left, width - right);
  const origin = Date.parse(trip.started_at);

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg tl-svg',
    role: 'group',
    'aria-labelledby': `${id}-title ${id}-desc`,
  });
  const falseCount = events.filter((e) => e.false_alarm).length;
  root.append(
    svg('title', { id: `${id}-title` }, 'Event timeline'),
    svg('desc', { id: `${id}-desc` }, `${events.length} events over ${formatElapsed(layout.durationMs)}, ${falseCount} reported as false alarms. Each event can be focused for details. The list view and the events table show the same events.`),
  );

  layout.lanes.forEach((type, index) => {
    const y = top + index * lane;
    const category = categoryOf(type);
    root.append(
      svg('rect', { x: left, y, width: width - left - right, height: lane - 4, class: 'tl-lane-bg' }),
      svg('text', { x: left - 10, y: y + lane / 2 + 1, class: 'chart-axis', 'text-anchor': 'end' }, labelOf(type)),
    );
    if (category) root.append(svg('path', { d: markPath(category.shape, left - 204, y + lane / 2 - 2, 5), class: `tl-lane-mark c-${category.id}` }));
  });
  for (const tick of timeTicks(layout.durationMs)) {
    root.append(
      svg('line', { x1: x(tick), x2: x(tick), y1: top, y2: top + plotHeight, class: 'chart-grid' }),
      svg('text', { x: x(tick), y: top + plotHeight + 17, class: 'chart-axis tl-clock', 'text-anchor': 'middle' }, formatClock(origin + tick)),
      svg('text', { x: x(tick), y: top + plotHeight + 33, class: 'chart-axis tl-elapsed-axis', 'text-anchor': 'middle' }, formatElapsed(tick)),
    );
  }

  const tip = el('div', { className: 'tl-tip', attrs: { role: 'status', hidden: '' } });
  const scroll = el('div', { className: 'tl-scroll', attrs: { tabindex: '-1' } }, root);
  const figure = el('figure', { className: 'chart tl-chart' }, scroll, tip);
  let shown: Element | null = null;

  const hideTip = (): void => {
    tip.hidden = true;
    shown = null;
  };
  const place = (target: Element): void => {
    const box = figure.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const tipBox = tip.getBoundingClientRect();
    const centre = rect.left + rect.width / 2 - box.left;
    const leftPos = Math.min(Math.max(0, centre - tipBox.width / 2), Math.max(0, box.width - tipBox.width));
    const above = rect.top - box.top - tipBox.height - 8;
    tip.style.left = `${leftPos}px`;
    tip.style.top = `${above >= 0 ? above : rect.bottom - box.top + 8}px`;
  };
  const showTip = (target: Element, item: TimelineItem): void => {
    shown = target;
    tip.replaceChildren(tooltipContent(trip, item.event));
    tip.hidden = false;
    place(target);
  };

  for (const item of layout.items) {
    const { event } = item;
    const category = categoryOf(event.type);
    const shape = category?.shape ?? 'circle';
    const cy = top + item.lane * lane + (lane - 4) / 2;
    const startX = x(item.startMs);
    const barWidth = Math.min(width - right - startX, x(item.endMs) - startX);
    const asBar = barWidth >= minBar * 2 || (DURATION_TYPES.has(event.type) && barWidth >= minBar);
    const label = `${labelOf(event.type)} at ${formatClock(event.started_at)}, ${formatSpan(event.duration_ms)}, ${levelText(event.level)}${event.false_alarm ? ', reported as a false alarm' : ''}. ${describeEvent(event)}`;
    const group = svg('g', {
      class: `tl-event c-${category?.id ?? 'none'}${event.false_alarm ? ' is-false' : ''}`,
      tabindex: 0,
      role: 'button',
      'aria-label': label,
    });
    group.append(svg('rect', { x: startX - hit / 2, y: cy - lane / 2 + 2, width: Math.max(hit, barWidth + hit / 2), height: lane - 6, class: 'tl-hit' }));
    if (asBar) group.append(svg('rect', { x: startX, y: cy - 6, width: Math.max(minBar, barWidth), height: 12, rx: 2, class: 'tl-bar' }));
    group.append(svg('path', { d: markPath(shape, startX, cy, 7), class: 'tl-mark-shape' }));
    group.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') showTip(group, item);
    });
    group.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && document.activeElement !== group) hideTip();
    });
    group.addEventListener('focus', () => showTip(group, item));
    group.addEventListener('blur', hideTip);
    group.addEventListener('click', () => showTip(group, item));
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hideTip();
    });
    root.append(group);
  }

  // A tap on empty chart space closes the tooltip. Scrolling the chart keeps it attached to its event.
  root.addEventListener('pointerdown', (e) => {
    if (shown && !(e.target instanceof Element && e.target.closest('.tl-event'))) hideTip();
  });
  scroll.addEventListener('scroll', () => shown && place(shown), { passive: true });

  const usedCategories = CATEGORIES.filter((c) => c.types.some((t) => layout.lanes.includes(t)));
  const legend = el(
    'ul',
    { className: 'legend' },
    ...usedCategories.map((c) => el('li', { className: `c-${c.id}` }, markIcon(c.shape), c.label)),
    el('li', {}, el('span', { className: 'swatch swatch-false', attrs: { 'aria-hidden': 'true' } }), 'Dashed and faint: reported as a false alarm'),
    el('li', {}, 'A bar shows how long the event lasted. A mark alone is a short event.'),
  );
  figure.append(legend);
  return figure;
}
