import type { DbEvent } from '../../../src/shared/dbTypes';
import { el, formatDateTime, formatDurationShort } from '../../../src/ui/dom';
import { labelOf } from '../analytics/eventCategories';
import { hrefFor } from '../router';
import { sortableTable } from './table';

export function typeChip(type: DbEvent['type']): HTMLElement {
  return el('span', { className: `type-chip t-${type}` }, el('span', { className: 'swatch', attrs: { 'aria-hidden': 'true' } }), labelOf(type));
}

/** Events with type, severity and false alarm status. Optionally links each row to its trip. */
export function eventsTable(events: readonly DbEvent[], caption: string, linkTrips: boolean): HTMLElement {
  const table = sortableTable<DbEvent>({
    caption,
    emptyText: 'No events in this range.',
    initialSort: { key: 'time', direction: 'descending' },
    rowClass: (e) => (e.false_alarm ? 'row-false' : ''),
    columns: [
      { key: 'time', label: 'Time', sortValue: (e) => e.started_at, render: (e) => formatDateTime(e.started_at) },
      { key: 'type', label: 'Event', sortValue: (e) => labelOf(e.type), render: (e) => typeChip(e.type) },
      { key: 'level', label: 'Level', numeric: true, sortValue: (e) => e.level },
      { key: 'duration', label: 'Duration', numeric: true, sortValue: (e) => e.duration_ms, render: (e) => formatDurationShort(e.duration_ms) },
      {
        key: 'false',
        label: 'Status',
        sortValue: (e) => (e.false_alarm ? 'False alarm' : e.level === 0 ? 'Info' : 'Confirmed'),
        render: (e) => (e.false_alarm ? el('span', { className: 'pill-false', text: 'False alarm' }) : e.level === 0 ? 'Info' : 'Confirmed'),
      },
      ...(linkTrips
        ? [{ key: 'trip', label: 'Trip', sortValue: () => null, render: (e: DbEvent) => el('a', { text: 'Open', attrs: { href: hrefFor({ name: 'trip', param: e.trip_id }) } }) }]
        : []),
    ],
  });
  table.setRows(events);
  return table.element;
}
