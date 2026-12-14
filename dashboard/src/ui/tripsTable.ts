import type { DbTrip } from '../../../src/shared/dbTypes';
import { el, formatDateTime } from '../../../src/ui/dom';
import { tripHours } from '../analytics/metrics';
import { hrefFor } from '../router';
import { formatHours } from './components';
import { sortableTable } from './table';

/** Trips with a link to each trip's detail page. */
export function tripsTable(trips: readonly DbTrip[], caption: string): HTMLElement {
  const table = sortableTable<DbTrip>({
    caption,
    emptyText: 'No trips in this range.',
    initialSort: { key: 'started', direction: 'descending' },
    columns: [
      {
        key: 'started',
        label: 'Started',
        sortValue: (t) => t.started_at,
        render: (t) => el('a', { text: formatDateTime(t.started_at), attrs: { href: hrefFor({ name: 'trip', param: t.id }) } }),
      },
      { key: 'hours', label: 'Hours', numeric: true, sortValue: (t) => tripHours(t), render: (t) => (t.ended_at ? formatHours(tripHours(t)) : 'In progress') },
      { key: 'source', label: 'Source', sortValue: (t) => t.source },
      { key: 'alerts', label: 'Alerts', numeric: true, sortValue: (t) => t.alert_count },
      { key: 'avg', label: 'Avg fatigue', numeric: true, sortValue: (t) => t.fatigue_score_avg },
      { key: 'max', label: 'Max fatigue', numeric: true, sortValue: (t) => t.fatigue_score_max },
    ],
  });
  table.setRows(trips);
  return table.element;
}
