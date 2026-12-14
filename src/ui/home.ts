import { button, el } from './dom';
import { inAppBanner } from './inAppBanner';
import { page, statusPills, type ScreenFactory } from './screen';

export const homeScreen: ScreenFactory = (ctx) => {
  const pills = statusPills(ctx);
  const summary = el('p');
  const render = () => {
    const { account, baseline, baselineOutdated } = ctx.store.state;
    const who = account.signedIn
      ? account.companyId
        ? 'Signed in. Trip summaries are shared with your company.'
        : 'Signed in. Join a company to share trip summaries.'
      : 'Using the app on this device only.';
    const calibration = baseline
      ? 'Calibrated for you.'
      : baselineOutdated
        ? 'The app was improved, so your calibration needs to be repeated before your next trip.'
        : 'You will calibrate before your first trip.';
    summary.textContent = `${who} ${calibration}`;
  };
  render();
  const unsubscribe = ctx.store.subscribe(render);

  const element = page(
    'EyesOnRoad',
    pills.element,
    inAppBanner(),
    summary,
    button('Start trip', () => ctx.navigate({ name: 'setup' }), 'button-primary button-large'),
    button(
      'Live detection monitor',
      () => {
        // Audio can only start inside a tap.
        void ctx.alarm.unlock();
        ctx.navigate({ name: 'live' });
      },
      'button-secondary button-large',
    ),
    el(
      'div',
      { className: 'button-row' },
      button('Trip history', () => ctx.navigate({ name: 'history' })),
      button('Settings', () => ctx.navigate({ name: 'settings' })),
      button('Account', () => ctx.navigate({ name: 'account' })),
    ),
    el('p', {
      className: 'fine-print',
      text: 'Assistive tool only. It does not replace your attention. Stop and rest if you feel tired.',
    }),
  );
  return {
    element,
    dispose: () => {
      unsubscribe();
      pills.dispose();
    },
  };
};
