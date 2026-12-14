import { el, formatDateTime } from '../../../src/ui/dom';
import { displayName, tripHours } from '../analytics/metrics';
import { type ViewFactory } from '../context';
import { hrefFor } from '../router';
import { backLink, formatHours, kpi, loadInto, notice, pageHead } from '../ui/components';
import { formatElapsed } from '../analytics/timeline';
import { eventsTable } from '../ui/eventsTable';
import { timelineChart } from '../ui/timelineChart';

/** One trip with its events on a time axis. */
export const tripDetailView: ViewFactory = (ctx, route) => {
  const body = el('div');
  const element = el('div', {}, backLink('Back to overview', hrefFor({ name: 'overview', param: null })), pageHead('Trip', 'Every event on this trip, on a time axis.'), body);

  loadInto(
    body,
    () => ctx.api.loadTrip(route.param ?? ''),
    (detail) => {
      if (!detail) return [notice('This trip was not found, or you do not have access to it.', 'warn')];
      const { trip, events, driver } = detail;
      const confirmed = events.filter((e) => e.level >= 1 && !e.false_alarm).length;
      const flagged = events.filter((e) => e.false_alarm).length;
      return [
        el('p', { text: `${driver ? displayName(driver) : 'Driver'}  |  ${formatDateTime(trip.started_at)}  |  ${trip.source === 'phone' ? 'Phone' : 'Webcam'}` }),
        el(
          'div',
          { className: 'grid grid-kpi' },
          kpi('Driving hours', trip.ended_at ? formatHours(tripHours(trip)) : 'In progress'),
          kpi('Confirmed alerts', String(confirmed)),
          kpi('False alarms', String(flagged)),
          kpi('Time offline', trip.offline_ms > 0 ? formatElapsed(trip.offline_ms) : 'None', trip.started_offline ? 'started offline' : undefined),
          kpi('Fatigue average / max', `${trip.fatigue_score_avg ?? 0} / ${trip.fatigue_score_max ?? 0}`),
        ),
        el('section', { className: 'panel' }, el('h2', { text: 'Timeline' }), events.length === 0 ? el('p', { text: 'No events were recorded on this trip.' }) : timelineChart(trip, events)),
        el('section', { className: 'panel' }, el('h2', { text: 'Events' }), eventsTable(events, 'Events of this trip', false)),
      ];
    },
    'Loading the trip',
  );
  return { element };
};
