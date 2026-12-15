import { compareFatigue, trendLabel, type WindowStats } from '../../../src/shared/fatigueTrend';
import type { TrendMinute } from '../../../src/shared/fatigueTrend';
import { el } from '../../../src/ui/dom';

const pct = (value: number | null): string => (value === null ? 'No data' : `${Math.round(value * 100)}%`);

function cells(stats: WindowStats): string[] {
  return [
    String(Math.round(stats.fatigue)),
    pct(stats.perclos),
    stats.blinkRate === null ? 'No data' : String(Math.round(stats.blinkRate)),
    String(stats.yawns),
  ];
}

/**
 * The start of a trip, 30 minutes before the end and the end side by side, with a plain sentence.
 * `ended` makes the last row read "End of trip" instead of "Now".
 */
export function comparisonTable(minutes: readonly TrendMinute[], ended: boolean): HTMLElement {
  const result = compareFatigue(minutes);
  const row = (label: string, stats: WindowStats | null): HTMLElement =>
    el(
      'tr',
      {},
      el('th', { text: label, attrs: { scope: 'row' } }),
      ...(stats ? cells(stats).map((text) => el('td', { className: 'num', text })) : [el('td', { className: 'muted', text: 'Not enough data', attrs: { colspan: '4' } })]),
    );
  const head = ['Window', 'Fatigue score', 'PERCLOS', 'Blinks / min', 'Yawns'];
  return el(
    'div',
    { className: 'fc-compare' },
    el('p', { className: 'fc-sentence', text: result.sentence }),
    el(
      'div',
      { className: 'table-wrap' },
      el(
        'table',
        { className: 'table' },
        el('caption', { className: 'visually-hidden', text: 'Mean values over 10 minute windows: the first 10 minutes, the 10 minutes ending 30 minutes before the latest, and the latest 10' }),
        el('thead', {}, el('tr', {}, ...head.map((h, i) => el('th', { className: i > 0 ? 'num' : '', text: h, attrs: { scope: 'col' } })))),
        el('tbody', {}, row('Start', result.start), row('30 min ago', result.earlier), row(ended ? 'End of trip' : 'Now', result.now)),
      ),
    ),
    el('p', { className: 'fine-print', text: `${result.tripFatigue === null ? '' : `Trip fatigue ${ended ? 'at the end' : 'now'}: ${result.tripFatigue}. `}Trend: ${trendLabel(result.trend).toLowerCase()}. Each window is 10 minutes; minutes with little of the face visible are left out.` }),
  );
}
