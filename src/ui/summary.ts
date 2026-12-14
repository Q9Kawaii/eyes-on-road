import { getTrip } from '../storage/trips';
import { button, el, replace } from './dom';
import { page, type ScreenFactory } from './screen';
import { tripOverview } from './tripView';

export const summaryScreen: ScreenFactory = (ctx, route) => {
  const body = el('div', { className: 'stack' }, el('p', { text: 'Loading' }));
  const element = page('Trip summary', body);
  let disposed = false;

  void getTrip(route.param ?? '').then((trip) => {
    if (disposed) return;
    replace(body, 
      trip ? tripOverview(trip) : el('p', { text: 'This trip was not found on this device.' }),
      button('Done', () => ctx.navigate({ name: 'home' }), 'button-primary button-large'),
      button('Trip history', () => ctx.navigate({ name: 'history' }), 'button-quiet'),
    );
  });
  return { element, dispose: () => { disposed = true; } };
};
