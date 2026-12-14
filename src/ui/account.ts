import { syncConfigured } from '../sync/supabase';
import { button, clear, el, field, input } from './dom';
import { page, statusPills, type ScreenFactory } from './screen';

type Mode = 'signin' | 'signup';

export const accountScreen: ScreenFactory = (ctx) => {
  const body = el('div', { className: 'stack' });
  const pills = statusPills(ctx);
  let mode: Mode = 'signin';

  const render = () => {
    clear(body);
    const { account } = ctx.store.state;
    if (!syncConfigured) body.append(localOnlyNotice(ctx));
    else if (account.signedIn) body.append(signedInView(ctx));
    else body.append(authForm(mode, (next) => { mode = next; render(); }, ctx));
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

function localOnlyNotice(ctx: Parameters<ScreenFactory>[0]): HTMLElement {
  return el(
    'section',
    { className: 'card stack' },
    el('p', { text: 'Accounts are not available in this build. The app works fully on this device without one.' }),
    button('Continue', () => ctx.navigate({ name: 'home' }), 'button-primary'),
  );
}

function authForm(mode: Mode, setMode: (mode: Mode) => void, ctx: Parameters<ScreenFactory>[0]): HTMLElement {
  const signUp = mode === 'signup';
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const name = input({ name: 'name', autocomplete: 'name', required: true, maxLength: 120 });
  const email = input({ type: 'email', name: 'email', autocomplete: 'email', required: true });
  const password = input({
    type: 'password',
    name: 'password',
    autocomplete: signUp ? 'new-password' : 'current-password',
    required: true,
  });
  const submit = el('button', {
    className: 'button-primary button-large',
    text: signUp ? 'Create account' : 'Sign in',
    attrs: { type: 'submit' },
  });

  const form = el(
    'form',
    { className: 'stack', attrs: { novalidate: '' } },
    signUp ? field('Full name', name) : null,
    field('Email', email),
    field('Password', password, signUp ? 'At least 8 characters.' : undefined),
    message,
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    message.textContent = '';
    submit.disabled = true;
    const request = signUp
      ? ctx.auth.signUp(email.value, password.value, name.value)
      : ctx.auth.signIn(email.value, password.value);
    void request.then((error) => {
      submit.disabled = false;
      message.textContent = error ?? '';
    });
  });

  return el(
    'div',
    { className: 'stack' },
    el('p', {
      text: 'Sign in to share trip summaries and alerts with your fleet manager. Video never leaves this device.',
    }),
    form,
    button(signUp ? 'I already have an account' : 'Create an account', () => setMode(signUp ? 'signin' : 'signup'), 'button-quiet'),
    button('Continue without an account', () => ctx.navigate({ name: 'home' }), 'button-quiet'),
  );
}

function signedInView(ctx: Parameters<ScreenFactory>[0]): HTMLElement {
  const { account } = ctx.store.state;
  const view = el(
    'section',
    { className: 'card stack' },
    el('h2', { text: account.fullName || 'Signed in' }),
    el('p', { text: account.email ?? '' }),
    el('p', {
      text: account.companyId
        ? 'You belong to a company. Trip summaries and alerts are shared with its managers.'
        : 'You have not joined a company yet, so nothing is shared. Enter the invite code from your fleet manager.',
    }),
  );
  if (!account.companyId) view.append(joinForm(ctx));
  view.append(
    button('Done', () => ctx.navigate({ name: 'home' }), 'button-primary'),
    button('Sign out', () => void ctx.auth.signOut(), 'button-quiet'),
  );
  return view;
}

function joinForm(ctx: Parameters<ScreenFactory>[0]): HTMLElement {
  const code = input({ name: 'invite', autocomplete: 'off', required: true, maxLength: 32 });
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const submit = el('button', { className: 'button-primary', text: 'Join company', attrs: { type: 'submit' } });
  const form = el('form', { className: 'stack' }, field('Invite code', code), message, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    message.textContent = '';
    submit.disabled = true;
    void ctx.auth.joinCompany(code.value).then((error) => {
      submit.disabled = false;
      message.textContent = error ?? '';
    });
  });
  return form;
}
