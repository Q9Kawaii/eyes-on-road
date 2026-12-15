import { el, eventLabel } from '../../../src/ui/dom';
import type { DbTripMinute } from '../../../src/shared/dbTypes';
import { formatElapsed, timeTicks } from '../analytics/timeline';
import type { ChartMarker, FatigueSeries, SeriesPoint } from '../analytics/fatigueTimeline';
import { linear } from './scale';
import { svg, titled } from './svg';

const GEOM = { width: 720, height: 300, left: 40, right: 16, top: 16, plotBottom: 214, laneHeight: 22, axisGap: 8 };
let counter = 0;

/** SVG path for runs of points. A single point becomes a dot of its own, so it is not lost. */
function pathFor(run: readonly SeriesPoint[], x: (m: number) => number, y: (v: number) => number): string {
  return run.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.minute).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
}

function marker(m: ChartMarker, cx: number, cy: number): SVGElement {
  const label = `${m.kind === 'yawn' ? 'Yawn' : eventLabel(m.type)} at ${formatElapsed(m.minute * 60_000)}`;
  // Different shapes as well as colours: a diamond for a yawn, a triangle for a drowsiness alert.
  const shape =
    m.kind === 'yawn'
      ? svg('path', { d: `M${cx} ${cy - 6} L${cx + 6} ${cy} L${cx} ${cy + 6} L${cx - 6} ${cy} Z`, class: `fc-marker t-${m.type}` })
      : svg('path', { d: `M${cx} ${cy - 7} L${cx + 7} ${cy + 6} L${cx - 7} ${cy + 6} Z`, class: `fc-marker t-${m.type}` });
  shape.append(titled(label));
  return shape;
}

function legendLine(className: string, text: string): HTMLElement {
  const sample = svg('svg', { width: 30, height: 10, viewBox: '0 0 30 10', 'aria-hidden': 'true', class: 'fc-legend-svg' }, svg('line', { x1: 1, x2: 29, y1: 5, y2: 5, class: className }));
  return el('li', {}, sample, text);
}

/**
 * Fatigue over a trip, one point per minute. The solid line is the current score; the dashed line is trip
 * fatigue, which builds over the whole trip and fades slowly. Yawns (diamonds) and drowsiness alerts
 * (triangles) are marked below. Missing minutes leave gaps. The same numbers are in a table for screen readers.
 */
export function fatigueChart(series: FatigueSeries, rows: readonly DbTripMinute[]): HTMLElement {
  const id = `fatigue-${(counter += 1)}`;
  const { width, height, left, right, top, plotBottom, laneHeight, axisGap } = GEOM;
  const x = linear(0, series.maxMinute, left, width - right);
  const y = linear(0, 100, plotBottom, top);

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg fc-svg',
    role: 'img',
    'aria-labelledby': `${id}-title ${id}-desc`,
  });
  const yawns = series.markers.filter((m) => m.kind === 'yawn').length;
  const alerts = series.markers.length - yawns;
  root.append(
    svg('title', { id: `${id}-title` }, 'Fatigue over the trip'),
    svg('desc', { id: `${id}-desc` }, `Current fatigue score and trip fatigue for each minute, 0 to 100, over ${formatElapsed(series.maxMinute * 60_000)}. ${yawns} yawns and ${alerts} drowsiness alerts are marked. The table below lists every minute.`),
  );

  for (const tick of [0, 25, 50, 75, 100]) {
    root.append(
      svg('line', { x1: left, x2: width - right, y1: y(tick), y2: y(tick), class: 'chart-grid' }),
      svg('text', { x: left - 6, y: y(tick) + 4, class: 'chart-axis', 'text-anchor': 'end' }, String(tick)),
    );
  }
  const laneY = (lane: number): number => plotBottom + axisGap + lane * laneHeight + laneHeight / 2;
  root.append(
    svg('text', { x: left + 4, y: laneY(0) + 4, class: 'chart-axis fc-lane-label' }, 'Yawns'),
    svg('text', { x: left + 4, y: laneY(1) + 4, class: 'chart-axis fc-lane-label' }, 'Alerts'),
  );
  const axisY = plotBottom + axisGap + 2 * laneHeight + 16;
  for (const tick of timeTicks(series.maxMinute * 60_000)) {
    root.append(
      svg('line', { x1: x(tick / 60_000), x2: x(tick / 60_000), y1: top, y2: plotBottom, class: 'chart-grid' }),
      svg('text', { x: x(tick / 60_000), y: axisY, class: 'chart-axis', 'text-anchor': 'middle' }, formatElapsed(tick)),
    );
  }

  // Trip fatigue first, so the current score stays on top where they meet.
  for (const run of series.trip) {
    if (run.length > 1) root.append(svg('path', { d: pathFor(run, x, y), class: 'fc-trip-line', fill: 'none' }));
    if (run.length === 1 && run[0]) root.append(svg('circle', { cx: x(run[0].minute), cy: y(run[0].value), r: 3, class: 'fc-trip-dot' }));
  }
  for (const run of series.current) {
    if (run.length > 1) root.append(svg('path', { d: pathFor(run, x, y), class: 'fc-line', fill: 'none' }));
    if (run.length === 1 && run[0]) root.append(svg('circle', { cx: x(run[0].minute), cy: y(run[0].value), r: 3, class: 'fc-dot' }));
  }
  for (const m of series.markers) root.append(marker(m, x(m.minute), laneY(m.kind === 'yawn' ? 0 : 1)));

  const legend = el(
    'ul',
    { className: 'legend' },
    legendLine('fc-line', 'Current fatigue score (solid)'),
    legendLine('fc-trip-line', 'Trip fatigue (dashed)'),
    el('li', {}, el('span', { className: 'fc-shape fc-shape-yawn', attrs: { 'aria-hidden': 'true' } }), 'Yawn'),
    el('li', {}, el('span', { className: 'fc-shape fc-shape-alert', attrs: { 'aria-hidden': 'true' } }), 'Drowsiness alert'),
    el('li', { className: 'muted', text: 'Gaps: no data, or too little of the face to judge.' }),
  );

  // Hidden tables go in a wrapper: a table ignores a fixed height and would stretch the page.
  const table = el(
    'div',
    { className: 'visually-hidden' },
    el(
      'table',
      {},
      el('caption', { text: 'Fatigue by minute' }),
      el('thead', {}, el('tr', {}, ...['Minute', 'Fatigue score', 'Trip fatigue', 'Yawns', 'Drowsiness alerts', 'Face visible'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })))),
      el(
        'tbody',
        {},
        ...rows.map((r) =>
          el(
            'tr',
            {},
            ...[String(r.minute), String(r.fatigue), String(r.trip_fatigue), String(r.yawns), String(r.drowsy_events), `${Math.round(r.face_share * 100)}%`].map((c) => el('td', { text: c })),
          ),
        ),
      ),
    ),
  );
  return el('figure', { className: 'chart' }, el('div', { className: 'chart-scroll' }, root), legend, table);
}
