import { MAX_PIN_LENGTH } from '../sync/identity';
import { syncConfigured } from '../sync/supabase';
import { button, clear, el, field, input } from './dom';
import { page, statusPills, type ScreenFactory } from './screen';

type Ctx = Parameters<ScreenFactory>[0];

export const accountScreen: ScreenFactory = (ctx) => {
  const body = el('div', { className: 'stack' });
  const pills = statusPills(ctx);

  const render = () => {
    clear(body);
    const { account } = ctx.store.state;
    if (!syncConfigured) body.append(localOnlyNotice(ctx));
    else if (account.signedIn) body.append(signedInView(ctx));
    else body.append(driverSignInForm(ctx));
  };
  render();
  const unsubscribe = ctx.store.subscribe((state, previous) => {
    if (state.account !== previous.account) render();
  });

  const element = page('Account', pills.element, body);
  return {
    element,
    dispose: () => {
      unsubscribe();
      pills.dispose();
    },
  };
};

function localOnlyNotice(ctx: Ctx): HTMLElement {
  return el(
    'section',
    { className: 'card stack' },
    el('p', { className: 'muted', text: 'Accounts are not available in this build. The app works fully on this device without one.' }),
    button('Continue', () => ctx.navigate({ name: 'home' }), 'button-primary'),
  );
}

function driverSignInForm(ctx: Ctx): HTMLElement {
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' } });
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
    submit.disabled = true;
    void ctx.auth.driverSignIn(company.value, driverId.value, pin.value).then((error) => {
      submit.disabled = false;
      message.textContent = error ?? '';
      if (error) pin.value = '';
    });
  });

  return el(
    'div',
    { className: 'stack' },
    el(
      'section',
      { className: 'auth-panel' },
      el('h2', { text: 'Driver sign in' }),
      el('p', {
        text: 'Sign in with the company code, Driver ID and PIN from your employer to share trip summaries and alerts. Video never leaves this device.',
      }),
      form,
    ),
    button('Continue without an account', () => ctx.navigate({ name: 'home' }), 'button-quiet'),
  );
}

function signedInView(ctx: Ctx): HTMLElement {
  const { account } = ctx.store.state;
  const status = !account.active
    ? 'This account has been deactivated. Nothing is shared. Contact your employer.'
    : account.companyId
      ? 'Trip summaries and alerts are shared with your company managers.'
      : 'This account is not part of a company, so nothing is shared. Ask your employer for a Driver ID and PIN.';
  return el(
    'section',
    { className: 'card stack' },
    el('h2', { text: account.fullName || 'Signed in' }),
    el(
      'ul',
      { className: 'list' },
      summaryRow('Company', account.companyName ?? 'None'),
      account.driverCode ? summaryRow('Driver ID', account.driverCode) : account.email ? summaryRow('Email', account.email) : null,
    ),
    el('p', { text: status }),
    button('Done', () => ctx.navigate({ name: 'home' }), 'button-primary'),
    button('Sign out', () => void ctx.signOut(), 'button-quiet'),
  );
}

function summaryRow(label: string, value: string): HTMLElement {
  return el('li', { className: 'list-row' }, el('span', { className: 'muted', text: label }), el('strong', { text: value }));
}
