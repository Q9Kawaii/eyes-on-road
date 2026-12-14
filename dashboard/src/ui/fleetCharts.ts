import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { dailySeries, typeBreakdown } from '../analytics/metrics';
import { barChart, lineChart } from './charts';
import { emptyState } from './components';

function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}

/** Alerts per driving hour by day. */
export function trendPanel(trips: readonly DbTrip[], events: readonly DbEvent[], days: number, heading: string): HTMLElement {
  const series = dailySeries(trips, events, new Date(), days);
  const hasData = series.some((point) => point.rate !== null);
  return el(
    'section',
    { className: 'panel' },
    el('h2', { text: heading }),
    hasData
      ? lineChart({
          title: heading,
          description: `Alerts per driving hour for each of the last ${days} days. Days without driving have no point.`,
          yLabel: 'Alerts per hour',
          points: series.map((point) => ({ label: shortDay(point.day), value: point.rate })),
        })
      : emptyState('No driving was recorded in this range.'),
  );
}

/** Alerts by event type. */
export function breakdownPanel(events: readonly DbEvent[], heading: string): HTMLElement {
  const data = typeBreakdown(events);
  return el(
    'section',
    { className: 'panel' },
    el('h2', { text: heading }),
    data.length > 0
      ? barChart({ title: heading, description: 'Number of alerts for each event type in the selected range, largest first.', data })
      : emptyState('No alerts were recorded in this range.'),
  );
}
