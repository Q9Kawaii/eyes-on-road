import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { el, eventLabel } from '../../../src/ui/dom';
import { formatElapsed, timelineLayout, timeTicks } from '../analytics/timeline';
import { linear } from './scale';
import { svg, titled } from './svg';

const GEOM = { width: 900, left: 150, right: 20, top: 12, lane: 34, axis: 30, minBar: 4 };
let counter = 0;

/**
 * Events on a time axis, one lane per event type. False alarms are drawn with a
 * dashed outline and a faint fill, and are listed in the legend and the title text.
 */
export function timelineChart(trip: DbTrip, events: readonly DbEvent[]): HTMLElement {
  const id = `timeline-${(counter += 1)}`;
  const layout = timelineLayout(trip, events);
  const { width, left, right, top, lane, axis, minBar } = GEOM;
  const plotHeight = Math.max(1, layout.lanes.length) * lane;
  const height = top + plotHeight + axis;
  const x = linear(0, layout.durationMs, left, width - right);

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg',
    role: 'img',
    'aria-labelledby': `${id}-title ${id}-desc`,
  });
  const falseCount = events.filter((e) => e.false_alarm).length;
  root.append(
    svg('title', { id: `${id}-title` }, 'Event timeline'),
    svg('desc', { id: `${id}-desc` }, `${events.length} events over ${formatElapsed(layout.durationMs)}. ${falseCount} reported as false alarms. The table below lists every event.`),
  );

  layout.lanes.forEach((type, index) => {
    const y = top + index * lane;
    root.append(
      svg('rect', { x: left, y, width: width - left - right, height: lane - 4, class: 'tl-lane-bg' }),
      svg('text', { x: left - 10, y: y + lane / 2 + 1, class: 'chart-axis', 'text-anchor': 'end' }, eventLabel(type)),
    );
  });
  for (const tick of timeTicks(layout.durationMs)) {
    root.append(
      svg('line', { x1: x(tick), x2: x(tick), y1: top, y2: top + plotHeight, class: 'chart-grid' }),
      svg('text', { x: x(tick), y: top + plotHeight + 18, class: 'chart-axis', 'text-anchor': 'middle' }, formatElapsed(tick)),
    );
  }
  for (const item of layout.items) {
    const barWidth = Math.max(minBar, x(item.endMs) - x(item.startMs));
    const label = `${eventLabel(item.event.type)} at ${formatElapsed(item.startMs)}, ${(item.event.duration_ms / 1000).toFixed(1)} s${item.event.false_alarm ? ', reported as a false alarm' : ''}`;
    root.append(
      svg(
        'rect',
        {
          x: Math.min(x(item.startMs), width - right - barWidth),
          y: top + item.lane * lane + 4,
          width: barWidth,
          height: lane - 12,
          rx: 2,
          class: `tl-bar t-${item.event.type}${item.event.false_alarm ? ' is-false' : ''}`,
        },
        titled(label),
      ),
    );
  }

  const legend = el(
    'ul',
    { className: 'legend' },
    ...layout.lanes.map((type) => el('li', { className: `t-${type}` }, el('span', { className: 'swatch', attrs: { 'aria-hidden': 'true' } }), eventLabel(type))),
    el('li', {}, el('span', { className: 'swatch swatch-false', attrs: { 'aria-hidden': 'true' } }), 'Dashed outline: reported as a false alarm'),
  );
  return el('figure', { className: 'chart' }, root, legend);
}
