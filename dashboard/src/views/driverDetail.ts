import { el } from '../../../src/ui/dom';
import { displayName, statsFor } from '../analytics/metrics';
import { offlineStats, oftenOfflineDrivers } from '../analytics/offline';
import { loadWithOfflineWindow } from '../data/offlineWindow';
import { canSeeFleet, type ViewFactory } from '../context';
import { alertSettingsCard } from './alertSettings';
import { signInDetailsCard } from './signInDetails';
import { hrefFor } from '../router';
import { backLink, formatHours, formatPercent, kpi, loadInto, notice, offlineBadge, pageHead, riskBadge } from '../ui/components';
import { filteredEventsTable } from '../ui/eventExplorer';
import { breakdownPanel, trendPanel } from '../ui/fleetCharts';
import { LiveDots } from '../ui/liveDots';
import { rangePicker } from '../ui/rangePicker';
import { tripsTable } from '../ui/tripsTable';

const RECENT_EVENT_LIMIT = 100;

/** One driver: trends, trips and recent events for the selected range. */
export const driverDetailView: ViewFactory = (ctx, route) => {
  const driverId = route.param ?? '';
  const head = el('div');
  const body = el('div');
  const element = el('div', {}, backLink('All drivers', hrefFor({ name: 'drivers', param: null })), head, body);

  if (!canSeeFleet(ctx.access())) {
    body.append(notice('Fleet views need a manager role.', 'warn'));
    return { element };
  }

  const dots = new LiveDots(ctx);

  const render = (): void => {
    dots.reset();
    const days = ctx.range.get();
    head.replaceChildren(pageHead('Driver', null, rangePicker(days, (next) => {
      ctx.range.set(next);
      render();
    })));
    loadInto(body, () => loadWithOfflineWindow(ctx, days), ({ data, window }) => {
      const member = data.members.find((m) => m.id === driverId);
      const trips = data.trips.filter((t) => t.driver_id === driverId);
      const events = data.events.filter((e) => e.driver_id === driverId);
      if (!member && trips.length === 0) return [notice('This driver was not found in your company.', 'warn')];
      const name = member ? displayName(member) : 'Former member';
      const stats = statsFor(driverId, name, trips, events);
      const offline = offlineStats(trips);
      const often = oftenOfflineDrivers(window.trips, Date.now()).has(driverId);
      head.replaceChildren(pageHead(name, `Driver activity for the last ${days} days.`, riskBadge(stats.risk, stats.level), often ? offlineBadge() : null, dots.dot(driverId, 'badge'), rangePicker(days, (next) => {
        ctx.range.set(next);
        render();
      })));
      return [
        el(
          'div',
          { className: 'grid grid-kpi' },
          kpi('Trips', String(stats.trips)),
          kpi('Driving hours', formatHours(stats.hours)),
          kpi('Alerts per hour', stats.alertsPerHour.toFixed(2), `${stats.alerts} alerts`),
          kpi('Microsleeps', String(stats.microsleeps)),
          kpi('Phone use events', String(stats.phoneUse)),
          kpi('Looking at phone', String(stats.lookingAtPhone)),
          kpi('Phone removed from stand', String(stats.deviceRemoved)),
          kpi('Fatigue average / max', `${stats.fatigueAvg.toFixed(0)} / ${stats.fatigueMax}`),
        ),
        el(
          'section',
          { className: 'panel' },
          el('h2', { text: 'Offline driving' }),
          el(
            'div',
            { className: 'grid grid-kpi' },
            kpi('Trip time offline', formatPercent(offline.share), 'share of finished trips'),
            kpi('Trips started offline', String(offline.tripsStartedOffline), `of ${stats.trips}`),
            kpi('Offline stretches', String(offline.stretches), `${offline.tripsAffected} ${offline.tripsAffected === 1 ? 'trip' : 'trips'}`),
          ),
          el('p', { className: 'fine-print', text: 'While a phone has no connection the live view is unavailable. Trips are still recorded and sent later. A stretch counts from 10 seconds.' }),
        ),
        member && member.role === 'driver' ? signInDetailsCard(ctx, driverId, member.driver_code ?? null, name) : null,
        member && member.role === 'driver' ? alertSettingsCard(ctx, driverId, name) : null,
        el('div', { className: 'grid grid-two' }, trendPanel(trips, events, days, 'Alerts per hour by day'), breakdownPanel(events, 'Alerts by type')),
        el('section', { className: 'panel' }, el('h2', { text: 'Trips' }), tripsTable(trips, `Trips of ${name}`)),
        el(
          'section',
          { className: 'panel' },
          el('h2', { text: 'Recent events' }),
          filteredEventsTable(events.filter((e) => e.level >= 1).slice(0, RECENT_EVENT_LIMIT), `Recent events of ${name}`),
        ),
      ];
    }, `Loading the last ${days} days`);
  };
  render();
  return { element, dispose: () => dots.dispose() };
};
