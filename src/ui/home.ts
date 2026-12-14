import { button, el } from './dom';
import { icon, type IconName } from './icons';
import { inAppBanner } from './inAppBanner';
import { page, statusPills, type ScreenFactory } from './screen';

function navRow(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  const row = button('', onClick, 'nav-row');
  row.append(icon(name), el('span', { className: 'nav-row-label', text: label }), icon('chevronRight', 'nav-row-chevron'));
  return row;
}

export const homeScreen: ScreenFactory = (ctx) => {
  const pills = statusPills(ctx);
  const summary = el('p', { className: 'muted' });
  const render = () => {
    renderRecalibrate();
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
  const recalibrate = el(
    'section',
    { className: 'recalibrate', attrs: { 'aria-label': 'Recalibrate' } },
    button('Recalibrate', () => ctx.navigate({ name: 'setup', param: 'recalibrate' }), 'button-secondary'),
    el('p', { className: 'field-hint', text: 'Use after moving the phone, changing glasses or seat' }),
  );
  const renderRecalibrate = () => {
    recalibrate.hidden = ctx.store.state.baseline === null;
  };
  renderRecalibrate();
  render();
  const unsubscribe = ctx.store.subscribe(render);

  const element = page(
    'Ready to drive',
    pills.element,
    inAppBanner(),
    el(
      'section',
      { className: 'start-card', attrs: { 'aria-label': 'Start a trip' } },
      summary,
      button('Start trip', () => ctx.navigate({ name: 'setup' }), 'button-primary button-large'),
      recalibrate,
    ),
    el(
      'nav',
      { className: 'nav-list', attrs: { 'aria-label': 'More' } },
      navRow('monitor', 'Live detection monitor', () => {
        // Audio can only start inside a tap.
        void ctx.alarm.unlock();
        ctx.navigate({ name: 'live' });
      }),
      navRow('history', 'Trip history', () => ctx.navigate({ name: 'history' })),
      navRow('settings', 'Settings', () => ctx.navigate({ name: 'settings' })),
      navRow('user', 'Account', () => ctx.navigate({ name: 'account' })),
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
