import type { DetectionEventType } from '../../../src/detection/types';
import { el } from '../../../src/ui/dom';
import { labelOf } from '../analytics/eventCategories';
import { formatNumber, linear, niceMax, ticks } from './scale';
import { svg, titled } from './svg';

export interface LinePoint {
  label: string;
  /** Null leaves a gap, for example a day without driving. */
  value: number | null;
}

export interface LineChartOptions {
  title: string;
  description: string;
  yLabel: string;
  points: readonly LinePoint[];
}

export interface BarDatum {
  type: DetectionEventType;
  count: number;
}

export interface BarChartOptions {
  title: string;
  description: string;
  data: readonly BarDatum[];
}

let chartCounter = 0;

/**
 * Table with the same data as a chart, hidden visually but available to assistive technology.
 * A table ignores a fixed height, so the hiding is done on a wrapper: otherwise the hidden rows
 * stretch the page below the content.
 */
function dataTable(caption: string, headers: readonly string[], rows: readonly (readonly string[])[]): HTMLElement {
  return el('div', { className: 'visually-hidden' }, el(
    'table',
    {},
    el('caption', { text: caption }),
    el('thead', {}, el('tr', {}, ...headers.map((h) => el('th', { text: h, attrs: { scope: 'col' } })))),
    el('tbody', {}, ...rows.map((row) => el('tr', {}, ...row.map((cell) => el('td', { text: cell }))))),
  ));
}

function figure(title: string, chart: SVGSVGElement, table: HTMLElement): HTMLElement {
  return el(
    'figure',
    { className: 'chart' },
    el('figcaption', { className: 'chart-title', text: title }),
    chart,
    table,
  );
}

const LINE = { width: 720, height: 288, left: 48, right: 16, top: 32, bottom: 36 };

/** Responsive line chart. The viewBox scales to the container width. */
export function lineChart(options: LineChartOptions): HTMLElement {
  const id = `chart-${(chartCounter += 1)}`;
  const { width, height, left, right, top, bottom } = LINE;
  const values = options.points.map((p) => p.value).filter((v): v is number => v !== null);
  const max = niceMax(Math.max(0, ...values));
  const x = linear(0, Math.max(1, options.points.length - 1), left, width - right);
  const y = linear(0, max, height - bottom, top);

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg',
    role: 'img',
    'aria-labelledby': `${id}-title ${id}-desc`,
    preserveAspectRatio: 'xMidYMid meet',
  });
  const titleNode = svg('title', { id: `${id}-title` }, options.title);
  const descNode = svg('desc', { id: `${id}-desc` }, options.description);
  root.append(titleNode, descNode);

  for (const tick of ticks(max, 4)) {
    const py = y(tick);
    root.append(
      svg('line', { x1: left, x2: width - right, y1: py, y2: py, class: 'chart-grid' }),
      svg('text', { x: left - 8, y: py + 4, class: 'chart-axis chart-axis-y', 'text-anchor': 'end' }, formatNumber(tick)),
    );
  }
  const last = options.points.length - 1;
  const labelIndexes = [...new Set([0, Math.floor(last / 2), last])].filter((i) => i >= 0);
  for (const index of labelIndexes) {
    const point = options.points[index];
    if (!point) continue;
    const anchor = index === 0 ? 'start' : index === last ? 'end' : 'middle';
    root.append(svg('text', { x: x(index), y: height - 12, class: 'chart-axis', 'text-anchor': anchor }, point.label));
  }
  root.append(svg('text', { x: 12, y: 12, class: 'chart-axis chart-axis-label', 'text-anchor': 'start' }, options.yLabel));

  // One path segment per run of consecutive values so gaps stay visible.
  let segment: string[] = [];
  const flush = () => {
    if (segment.length > 1) root.append(svg('path', { d: segment.join(' '), class: 'chart-line', fill: 'none' }));
    segment = [];
  };
  options.points.forEach((point, index) => {
    if (point.value === null) {
      flush();
      return;
    }
    segment.push(`${segment.length === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`);
  });
  flush();
  options.points.forEach((point, index) => {
    if (point.value === null) return;
    root.append(
      svg('circle', { cx: x(index), cy: y(point.value), r: 3.5, class: 'chart-dot' }, titled(`${point.label}: ${formatNumber(point.value)}`)),
    );
  });

  const table = dataTable(
    options.title,
    ['Day', options.yLabel],
    options.points.map((p) => [p.label, p.value === null ? 'No driving' : formatNumber(p.value)]),
  );
  return figure(options.title, root, table);
}

const BAR = { width: 720, row: 32, left: 150, right: 56, top: 8, bottom: 8 };

/** Horizontal bars, one per event type, coloured by type through CSS classes. */
export function barChart(options: BarChartOptions): HTMLElement {
  const id = `chart-${(chartCounter += 1)}`;
  const { width, row, left, right, top, bottom } = BAR;
  const height = top + bottom + Math.max(1, options.data.length) * row;
  const max = Math.max(1, ...options.data.map((d) => d.count));
  const x = linear(0, max, 0, width - left - right);

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg',
    role: 'img',
    'aria-labelledby': `${id}-title ${id}-desc`,
    preserveAspectRatio: 'xMidYMin meet',
  });
  root.append(svg('title', { id: `${id}-title` }, options.title), svg('desc', { id: `${id}-desc` }, options.description));

  options.data.forEach((datum, index) => {
    const py = top + index * row;
    const barWidth = Math.max(2, x(datum.count));
    root.append(
      svg('text', { x: left - 10, y: py + row / 2 + 4, class: 'chart-axis', 'text-anchor': 'end' }, labelOf(datum.type)),
      svg('rect', { x: left, y: py + 6, width: barWidth, height: row - 12, rx: 3, class: `chart-bar t-${datum.type}` }, titled(`${labelOf(datum.type)}: ${datum.count}`)),
      svg('text', { x: left + barWidth + 8, y: py + row / 2 + 4, class: 'chart-value' }, String(datum.count)),
    );
  });

  const table = dataTable(options.title, ['Event type', 'Alerts'], options.data.map((d) => [labelOf(d.type), String(d.count)]));
  return figure(options.title, root, table);
}
