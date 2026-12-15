import { flagFalseAlarm } from '../app/feedback';
import { listMinutes } from '../storage/minutes';
import { getTrip, listEventsForTrip, listTrips } from '../storage/trips';
import type { DetectionEvent } from '../detection/types';
import { button, el, formatDateTime, formatDuration, replace } from './dom';
import { page, type ScreenFactory } from './screen';
import { eventTimeline, pastVersusPresent, tripOverview } from './tripView';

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
  const tripId = route.param ?? '';
  let disposed = false;

  const load = async (): Promise<void> => {
    const [trip, events, minutes] = await Promise.all([getTrip(tripId), listEventsForTrip(tripId), listMinutes(tripId)]);
    if (disposed) return;
    const report = async (event: DetectionEvent): Promise<void> => {
      await flagFalseAlarm(event.id, ctx.syncEnabled() ? ctx.outbox : null);
      await load();
    };
    replace(body, 
      trip ? tripOverview(trip) : el('p', { text: 'This trip was not found on this device.' }),
      trip ? pastVersusPresent(minutes, trip.endedAt !== null) : null,
      trip ? eventTimeline(trip, events, (event) => void report(event)) : null,
      button('Back to history', () => ctx.navigate({ name: 'history' }), 'button-quiet'),
    );
  };
  void load();
  return { element, dispose: () => { disposed = true; } };
};
