import { el, replace } from '../../../src/ui/dom';
import { computeKpis, driverTable } from '../analytics/metrics';
import { canSeeFleet, type ViewFactory } from '../context';
import { hrefFor } from '../router';
import { formatHours, formatPercent, kpi, loadInto, notice, pageHead, riskBadge } from '../ui/components';
import { breakdownPanel, trendPanel } from '../ui/fleetCharts';
import { rangePicker } from '../ui/rangePicker';
import { tripsTable } from '../ui/tripsTable';

/** Fleet overview for managers; the same figures limited to the driver's own trips for drivers. */
export const overviewView: ViewFactory = (ctx) => {
  const fleet = canSeeFleet(ctx.access());
  const body = el('div');
  const title = fleet ? 'Fleet overview' : 'My driving';
  const heading = el('div');
  const element = el('div', {}, heading, body);
  const description = fleet
    ? 'Safety across all drivers in your company for the selected range.'
    : 'Your own trips and alerts for the selected range.';

  const render = (): void => {
    const days = ctx.range.get();
    replace(heading, pageHead(title, description, rangePicker(days, (next) => {
      ctx.range.set(next);
      render();
    })));
    loadInto(
      body,
      () => ctx.data.get(days),
      (data) => {
        const kpis = computeKpis(data.trips, data.events);
        const sections: (HTMLElement | null)[] = [
          fleet
            ? null
            : notice('Fleet views need a manager role. Ask your company administrator if you need access. The figures below cover only your own trips.', 'info'),
          data.truncated ? notice('Very large result: only the most recent records are included in these figures.', 'warn') : null,
          el(
            'div',
            { className: 'grid grid-kpi grid-kpi-nine' },
            kpi('Active drivers', String(kpis.activeDrivers), `last ${days} days`),
            kpi('Trips', String(kpis.trips)),
            kpi('Driving hours', formatHours(kpis.hours)),
            kpi('Alerts per hour', kpis.alertsPerHour.toFixed(2), `${kpis.alerts} alerts`),
            kpi('Microsleeps', String(kpis.microsleeps)),
            kpi('Phone use events', String(kpis.phoneUse)),
            kpi('Looking at phone', String(kpis.lookingAtPhone)),
            kpi('Phone removed from stand', String(kpis.deviceRemoved)),
            kpi('False alarm rate', formatPercent(kpis.falseAlarmRate), 'reported by drivers'),
          ),
          el(
            'div',
            { className: 'grid grid-two' },
            trendPanel(data.trips, data.events, days, fleet ? 'Fleet trend' : 'My trend'),
            breakdownPanel(data.events, 'Alerts by type'),
          ),
        ];
        if (fleet) {
          const risky = driverTable(data.members, data.trips, data.events)
            .filter((row) => row.trips > 0)
            .sort((a, b) => b.risk - a.risk)
            .slice(0, 5);
          sections.push(
            el(
              'section',
              { className: 'panel' },
              el('h2', { text: 'Drivers with the highest risk' }),
              risky.length === 0
                ? el('p', { text: 'No trips in this range.' })
                : el(
                    'ul',
                    { className: 'list' },
                    ...risky.map((row) =>
                      el(
                        'li',
                        { className: 'list-row' },
                        el('a', { text: row.name, attrs: { href: hrefFor({ name: 'driver', param: row.id }) } }),
                        riskBadge(row.risk, row.level),
                      ),
                    ),
                  ),
              el('p', { className: 'fine-print' }, el('a', { text: 'View all drivers', attrs: { href: hrefFor({ name: 'drivers', param: null }) } })),
            ),
          );
        } else {
          sections.push(el('section', { className: 'panel' }, el('h2', { text: 'My trips' }), tripsTable(data.trips, 'My trips')));
        }
        return sections;
      },
      `Loading the last ${days} days`,
    );
  };
  render();
  return { element };
};
