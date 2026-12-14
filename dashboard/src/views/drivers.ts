import { button, el, formatDateTime } from '../../../src/ui/dom';
import { driversCsv } from '../analytics/driversCsv';
import { driverTable, type DriverStats } from '../analytics/metrics';
import { offlineStats, oftenOfflineDrivers, type OfflineStats } from '../analytics/offline';
import { loadWithOfflineWindow } from '../data/offlineWindow';
import { canSeeFleet, type ViewFactory } from '../context';
import { hrefFor } from '../router';
import { formatHours, formatPercent, loadInto, notice, offlineBadge, pageHead, riskBadge } from '../ui/components';
import { downloadText } from '../ui/download';
import { LiveDots } from '../ui/liveDots';
import { rangePicker } from '../ui/rangePicker';
import { sortableTable } from '../ui/table';

/** Sortable, searchable table of every driver with a CSV export. */
export const driversView: ViewFactory = (ctx) => {
  const body = el('div');
  const head = el('div');
  const element = el('div', {}, head, body);

  if (!canSeeFleet(ctx.access())) {
    body.append(notice('Fleet views need a manager role.', 'warn'));
    return { element };
  }

  const dots = new LiveDots(ctx);

  const render = (): void => {
    dots.reset();
    const days = ctx.range.get();
    head.replaceChildren(pageHead('Drivers', 'Risk, alerts and driving time for every driver, sorted by risk.', rangePicker(days, (next) => {
      ctx.range.set(next);
      render();
    })));
    loadInto(body, () => loadWithOfflineWindow(ctx, days), ({ data, window }) => {
      const rows = driverTable(data.members, data.trips, data.events);
      const often = oftenOfflineDrivers(window.trips, Date.now());
      const offline = new Map<string, OfflineStats>(rows.map((r) => [r.id, offlineStats(data.trips.filter((t) => t.driver_id === r.id))]));
      const table = sortableTable<DriverStats>({
        caption: `Drivers, last ${days} days`,
        emptyText: 'No drivers match.',
        initialSort: { key: 'risk', direction: 'descending' },
        columns: [
          {
            key: 'name',
            label: 'Driver',
            sortValue: (r) => r.name,
            render: (r) => el('span', { className: 'lv-name' }, el('a', { text: r.name, attrs: { href: hrefFor({ name: 'driver', param: r.id }) } }), dots.dot(r.id)),
          },
          { key: 'trips', label: 'Trips', numeric: true, sortValue: (r) => r.trips },
          { key: 'hours', label: 'Hours', numeric: true, sortValue: (r) => r.hours, render: (r) => formatHours(r.hours) },
          { key: 'aph', label: 'Alerts / hour', numeric: true, sortValue: (r) => r.alertsPerHour, render: (r) => r.alertsPerHour.toFixed(2) },
          { key: 'micro', label: 'Microsleeps', numeric: true, sortValue: (r) => r.microsleeps },
          { key: 'phone', label: 'Phone use', numeric: true, sortValue: (r) => r.phoneUse },
          { key: 'avg', label: 'Avg fatigue', numeric: true, sortValue: (r) => r.fatigueAvg, render: (r) => r.fatigueAvg.toFixed(0) },
          { key: 'max', label: 'Max fatigue', numeric: true, sortValue: (r) => r.fatigueMax },
          {
            key: 'offline',
            label: 'Offline %',
            numeric: true,
            sortValue: (r) => offline.get(r.id)?.share ?? -1,
            render: (r) => {
              const share = offline.get(r.id)?.share ?? null;
              return el('span', { className: 'cell-offline' }, formatPercent(share), often.has(r.id) ? offlineBadge() : null);
            },
          },
          { key: 'risk', label: 'Risk', sortValue: (r) => r.risk, render: (r) => riskBadge(r.risk, r.level) },
          { key: 'last', label: 'Last trip', sortValue: (r) => r.lastTrip, render: (r) => (r.lastTrip ? formatDateTime(r.lastTrip) : 'No trips') },
        ],
      });

      let visible = rows;
      const apply = (query: string): void => {
        const needle = query.trim().toLowerCase();
        visible = needle ? rows.filter((row) => row.name.toLowerCase().includes(needle)) : rows;
        table.setRows(visible);
      };
      const search = el('input', { className: 'search', attrs: { type: 'search', placeholder: 'Search drivers', 'aria-label': 'Search drivers by name', maxlength: '120' } });
      search.addEventListener('input', () => apply(search.value));
      apply('');

      const stamp = new Date().toISOString().slice(0, 10);
      return [
        data.truncated ? notice('Very large result: only the most recent records are included.', 'warn') : null,
        el('div', { className: 'toolbar page-head' }, search, button('Export CSV', () => downloadText(`drivers-${days}d-${stamp}.csv`, driversCsv(visible), 'text/csv;charset=utf-8'), 'button-secondary')),
        table.element,
        el('p', { className: 'fine-print truncate-note', text: 'Risk combines alerts, microsleeps, phone use and fatigue per driving hour. See the dashboard guide for the formula.' }),
      ];
    }, `Loading the last ${days} days`);
  };
  render();
  return { element, dispose: () => dots.dispose() };
};
