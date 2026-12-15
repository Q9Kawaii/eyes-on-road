import { listMinutes } from '../storage/minutes';
import { getTrip } from '../storage/trips';
import { button, el, replace } from './dom';
import { page, type ScreenFactory } from './screen';
import { pastVersusPresent, tripOverview } from './tripView';

export const summaryScreen: ScreenFactory = (ctx, route) => {
  const body = el('div', { className: 'stack' }, el('p', { text: 'Loading' }));
  const element = page('Trip summary', body);
  let disposed = false;

  void Promise.all([getTrip(route.param ?? ''), listMinutes(route.param ?? '')]).then(([trip, minutes]) => {
    if (disposed) return;
    replace(body, 
      trip ? tripOverview(trip) : el('p', { text: 'This trip was not found on this device.' }),
      trip ? pastVersusPresent(minutes, trip.endedAt !== null) : null,
      button('Done', () => ctx.navigate({ name: 'home' }), 'button-primary button-large'),
      button('Trip history', () => ctx.navigate({ name: 'history' }), 'button-quiet'),
    );
  });
  return { element, dispose: () => { disposed = true; } };
};
