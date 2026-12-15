import type { DbEvent, DbTrip, DbTripMinute } from '../../../src/shared/dbTypes';
import { el, formatDateTime } from '../../../src/ui/dom';
import { displayName, tripHours } from '../analytics/metrics';
import { type ViewFactory } from '../context';
import { hrefFor } from '../router';
import { backLink, formatHours, kpi, loadInto, notice, pageHead } from '../ui/components';
import { formatElapsed } from '../analytics/timeline';
import { eventsTable } from '../ui/eventsTable';
import { timelineChart } from '../ui/timelineChart';
import { buildFatigueSeries, toTrendMinutes } from '../analytics/fatigueTimeline';
import { comparisonTable } from '../ui/comparisonTable';
import { fatigueChart } from '../ui/fatigueChart';

function fatiguePanel(trip: DbTrip, events: readonly DbEvent[], minutes: readonly DbTripMinute[] | null): HTMLElement {
  const title = el('h2', { text: 'Fatigue over the trip' });
  if (minutes === null) return el('section', { className: 'panel' }, title, notice('The minute history could not be loaded. The rest of the trip is shown below.', 'warn'));
  // Trips recorded before the minute history existed have no rows. That is expected, not an error.
  if (minutes.length === 0) return el('section', { className: 'panel' }, title, el('p', { className: 'muted', text: 'Minute history was not recorded for this trip.' }));
  return el(
    'section',
    { className: 'panel' },
    title,
    el('p', { className: 'fine-print', text: 'One point per minute. Trip fatigue builds over the whole trip and fades slowly, so it stays high after the current score calms down.' }),
    fatigueChart(buildFatigueSeries(trip, minutes, events), minutes),
    el('h3', { text: 'Then and now' }),
    comparisonTable(toTrendMinutes(minutes), trip.ended_at !== null),
  );
}

/** One trip with its events on a time axis. */
export const tripDetailView: ViewFactory = (ctx, route) => {
  const body = el('div');
  const element = el('div', {}, backLink('Back to overview', hrefFor({ name: 'overview', param: null })), pageHead('Trip', 'Every event on this trip, on a time axis.'), body);

  loadInto(
    body,
    () => ctx.api.loadTrip(route.param ?? ''),
    (detail) => {
      if (!detail) return [notice('This trip was not found, or you do not have access to it.', 'warn')];
      const { trip, events, driver, minutes } = detail;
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
        fatiguePanel(trip, events, minutes),
        el('section', { className: 'panel' }, el('h2', { text: 'Timeline' }), events.length === 0 ? el('p', { text: 'No events were recorded on this trip.' }) : timelineChart(trip, events)),
        el('section', { className: 'panel' }, el('h2', { text: 'Events' }), eventsTable(events, 'Events of this trip', false)),
      ];
    },
    'Loading the trip',
  );
  return { element };
};
