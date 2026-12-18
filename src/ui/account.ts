import { DRIVER_SESSION_MESSAGE, driverSessionProblem } from '../sync/access';
import { MAX_PIN_LENGTH } from '../sync/identity';
import { syncConfigured } from '../sync/supabase';
import { button, clear, el, field, input } from './dom';
import { page, type ScreenFactory } from './screen';

type Ctx = Parameters<ScreenFactory>[0];

/** The sign-in screen: the landing page of the app until a driver is signed in. */
export const accountScreen: ScreenFactory = (ctx) => {
  const body = el('div', { className: 'stack' });

  const render = () => {
    clear(body);
    const { account, signInNotice } = ctx.store.state;
    if (!syncConfigured) body.append(unavailableNotice());
    else if (account.signedIn) body.append(blockedView(ctx));
    else body.append(driverSignInForm(ctx, signInNotice));
  };
  render();
  const unsubscribe = ctx.store.subscribe((state, previous) => {
    if (state.account.signedIn !== previous.account.signedIn || state.account.role !== previous.account.role) render();
  });

  return { element: page('Driver sign in', body), dispose: unsubscribe };
};

function unavailableNotice(): HTMLElement {
  return el('p', {
    className: 'notice notice-warn',
    text: 'This build is not connected to a backend, so drivers cannot sign in. Ask your employer for the current app address.',
  });
}

function driverSignInForm(ctx: Ctx, notice: string | null): HTMLElement {
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' }, text: notice ?? '' });
  const company = input({ name: 'company', autocomplete: 'off', required: true, maxLength: 16 });
  company.setAttribute('autocapitalize', 'characters');
  company.setAttribute('autocorrect', 'off');
  company.setAttribute('spellcheck', 'false');
  const driverId = input({ name: 'driver-id', autocomplete: 'off', required: true, maxLength: 32 });
  driverId.setAttribute('autocapitalize', 'off');
  driverId.setAttribute('autocorrect', 'off');
  driverId.setAttribute('spellcheck', 'false');
  const pin = input({ type: 'password', name: 'pin', autocomplete: 'off', required: true, maxLength: MAX_PIN_LENGTH });
  pin.setAttribute('inputmode', 'numeric');
  pin.setAttribute('pattern', '[0-9]*');
  const submit = el('button', { className: 'button-primary button-large', text: 'Sign in', attrs: { type: 'submit' } });

  const form = el(
    'form',
    { className: 'stack', attrs: { novalidate: '' } },
    field('Company code', company, 'Given to you by your employer.'),
    field('Driver ID', driverId),
    field('PIN', pin, '6 to 12 digits.'),
    message,
    submit,
  );
  // Keep only digits in the PIN field, also for pasted text.
  pin.addEventListener('input', () => {
    const digits = pin.value.replace(/\D/g, '');
    if (digits !== pin.value) pin.value = digits;
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    message.textContent = '';
    ctx.store.set({ signInNotice: null });
    submit.disabled = true;
    void ctx.auth.driverSignIn(company.value, driverId.value, pin.value).then((error) => {
      submit.disabled = false;
      message.textContent = error ?? '';
      if (error) pin.value = '';
    });
  });

  return el(
    'section',
    { className: 'auth-panel' },
    el('h2', { text: 'Sign in to start' }),
    el('p', {
      text: 'Sign in with the company code, Driver ID and PIN from your employer. Your trip summaries and alerts are shared with your company. Video is analysed on this device and never uploaded. If your employer enables live pictures, one small still picture is sent every 5 seconds and only the latest is kept.',
    }),
    form,
  );
}

/** A session that exists but may not use the driver app, for example while the profile cannot be read offline. */
function blockedView(ctx: Ctx): HTMLElement {
  const problem = driverSessionProblem(ctx.store.state.account);
  return el(
    'section',
    { className: 'card stack' },
    el('p', { className: 'error-text', attrs: { role: 'alert' }, text: DRIVER_SESSION_MESSAGE[problem ?? 'unverified'] }),
    button('Sign out', () => void ctx.signOut(), 'button-primary'),
  );
}
