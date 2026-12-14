import { getTrip, listEventsForTrip, listTrips } from '../storage/trips';
import { button, el, formatDateTime, formatDuration, replace } from './dom';
import { page, type ScreenFactory } from './screen';
import { eventTimeline, tripOverview } from './tripView';

export const historyScreen: ScreenFactory = (ctx) => {
  const list = el('div', { className: 'stack' }, el('p', { text: 'Loading' }));
  const element = page('Trip history', list, button('Back', () => ctx.navigate({ name: 'home' }), 'button-quiet'));
  let disposed = false;

  void listTrips().then((trips) => {
    if (disposed) return;
    if (trips.length === 0) {
      replace(list, el('p', { text: 'No trips have been recorded on this device yet.' }));
      return;
    }
    replace(list, 
      el(
        'ul',
        { className: 'list list-cards' },
        ...trips.map((trip) =>
          el(
            'li',
            {},
            el(
              'button',
              {
                className: 'trip-row',
                attrs: { type: 'button' },
                on: { click: () => ctx.navigate({ name: 'trip', param: trip.id }) },
              },
              el('span', { className: 'trip-row-main', text: formatDateTime(trip.startedAt) }),
              el('span', {
                className: 'muted',
                text: `${formatDuration(trip.durationMs)}  |  ${trip.alertCount} alerts  |  peak ${trip.fatigueMax}`,
              }),
            ),
          ),
        ),
      ),
    );
  });
  return { element, dispose: () => { disposed = true; } };
};

export const tripDetailScreen: ScreenFactory = (ctx, route) => {
  const body = el('div', { className: 'stack' }, el('p', { text: 'Loading' }));
  const element = page('Trip details', body);
  let disposed = false;

  void Promise.all([getTrip(route.param ?? ''), listEventsForTrip(route.param ?? '')]).then(([trip, events]) => {
    if (disposed) return;
    replace(body, 
      trip ? tripOverview(trip) : el('p', { text: 'This trip was not found on this device.' }),
      trip ? eventTimeline(trip, events) : null,
      button('Back to history', () => ctx.navigate({ name: 'history' }), 'button-quiet'),
    );
  });
  return { element, dispose: () => { disposed = true; } };
};
