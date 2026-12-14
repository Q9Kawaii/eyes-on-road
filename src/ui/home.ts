import { button, el } from './dom';
import { inAppBanner } from './inAppBanner';
import { page, statusPills, type ScreenFactory } from './screen';

export const homeScreen: ScreenFactory = (ctx) => {
  const pills = statusPills(ctx);
  const summary = el('p', { className: 'muted' });
  const render = () => {
    renderRecalibrate();
    const { account, baseline, baselineOutdated } = ctx.store.state;
    const who = `Signed in as ${account.fullName || account.driverCode || 'driver'}${account.companyName ? ` at ${account.companyName}` : ''}. Trip summaries are shared with your company.`;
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
