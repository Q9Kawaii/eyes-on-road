import type { AuthService } from '../../../src/sync/auth';
import { button, el, field, input, replace } from '../../../src/ui/dom';
import { googleMark } from '../../../src/ui/icons';
import { authBrand, notice } from '../ui/components';

type Mode = 'password' | 'link' | 'forgot';

/** Where sign in redirects return to. */
export function dashboardUrl(): string {
  return `${location.origin}/dashboard/`;
}

let googleCheck: Promise<boolean> | null = null;

/**
 * Whether the Google provider is switched on for the project. The public auth
 * settings endpoint says so; the button stays hidden until it is confirmed, so a
 * visitor never lands on the provider's "not enabled" error page.
 */
export function googleSignInEnabled(): Promise<boolean> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return Promise.resolve(false);
  googleCheck ??= fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
    .then((response) => (response.ok ? (response.json() as Promise<{ external?: { google?: boolean } }>) : null))
    .then((settings) => settings?.external?.google === true)
    .catch(() => false);
  return googleCheck;
}

/**
 * Email and password sign in, Google, a one-time email link and password recovery.
 * There is no public sign up: accounts are created by an administrator.
 */
export function signInView(auth: AuthService, unavailable: boolean, initialError: string | null = null): HTMLElement {
  const card = el('section', { className: 'auth-card' });
  const message = el('div', { attrs: { 'aria-live': 'polite' } });
  let mode: Mode = 'password';
  let googleAvailable = false;
  if (initialError) message.append(notice(initialError, 'error'));

  const setMode = (next: Mode): void => {
    mode = next;
    message.replaceChildren();
    draw();
  };

  const sent = (text: string): void => {
    replace(
      card,
      el('h1', { text: 'Check your inbox' }),
      el('p', { text }),
      el('p', { className: 'fine-print', text: 'Open the message on this device and browser. The link works once and expires after a short time.' }),
      button('Back to sign in', () => setMode('password'), 'button-secondary'),
    );
  };

  const draw = (): void => {
    const email = input({ type: 'email', name: 'email', autocomplete: 'email', required: true, maxLength: 254 });
    const password = input({ type: 'password', name: 'password', autocomplete: 'current-password', required: true, maxLength: 128 });
    const submit = el('button', {
      className: 'button-primary',
      text: mode === 'password' ? 'Sign in' : mode === 'link' ? 'Email me a sign-in link' : 'Send reset link',
      attrs: { type: 'submit' },
    });

    const form = el(
      'form',
      { className: 'form', attrs: { novalidate: '' } },
      field('Email', email),
      mode === 'password' ? field('Password', password) : null,
      submit,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      message.replaceChildren();
      submit.disabled = true;
      const run =
        mode === 'password'
          ? auth.signIn(email.value, password.value)
          : mode === 'link'
            ? auth.signInWithEmailLink(email.value, dashboardUrl())
            : auth.sendPasswordReset(email.value, dashboardUrl());
      void run.then((error) => {
        submit.disabled = false;
        if (error) {
          message.replaceChildren(notice(error, 'error'));
          return;
        }
        if (mode === 'link') sent(`We sent a sign-in link to ${email.value.trim()}. New addresses get an account without access until an administrator assigns one.`);
        else if (mode === 'forgot') sent(`If an account exists for ${email.value.trim()}, a link to set a new password is on its way.`);
      });
    });

    // White button, grey border and the multicolour G, as in Google's sign-in branding guidelines.
    const google = el('button', { className: 'google-button', attrs: { type: 'button' } }, googleMark(), el('span', { text: 'Continue with Google' }));
    google.addEventListener('click', () => {
      message.replaceChildren();
      void auth.signInWithGoogle(dashboardUrl()).then((error) => {
        if (error) message.replaceChildren(notice(error, 'error'));
      });
    });

    replace(
      card,
      el('h1', { text: 'EyesOnRoad Fleet Dashboard' }),
      el('p', { className: 'auth-lead', text: mode === 'forgot' ? 'Enter your email and we will send a link to set a new password.' : 'Sign in to review driver safety for your company.' }),
      unavailable ? notice('The dashboard is not connected to a backend in this build.', 'warn') : null,
      mode === 'forgot' || !googleAvailable ? null : google,
      mode === 'forgot' || !googleAvailable ? null : el('p', { className: 'auth-divider', text: 'or use your email' }),
      form,
      message,
      mode === 'forgot'
        ? el('p', { className: 'fine-print' }, button('Back to sign in', () => setMode('password'), 'link-button'))
        : el(
            'div',
            { className: 'auth-links' },
            mode === 'password'
              ? button('Email me a sign-in link', () => setMode('link'), 'link-button')
              : button('Use a password instead', () => setMode('password'), 'link-button'),
            button('Forgot password?', () => setMode('forgot'), 'link-button'),
          ),
      el('p', { className: 'fine-print auth-note', text: 'Accounts are created by your administrator. Drivers sign in on the driver app with their Driver ID and PIN.' }),
    );
  };
  draw();
  void googleSignInEnabled().then((enabled) => {
    if (!enabled) return;
    googleAvailable = true;
    // Redraw only while nothing has been typed, so the check never clears a form.
    const typed = [...card.querySelectorAll('input')].some((field) => field.value !== '');
    if (!typed && mode !== 'forgot' && card.querySelector('form')) draw();
  });
  return el('main', { className: 'auth' }, el('div', { className: 'auth-stack' }, authBrand(), card));
}
