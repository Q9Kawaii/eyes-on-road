import type { AuthService } from '../../../src/sync/auth';
import { button, el, field, input, replace } from '../../../src/ui/dom';
import { notice } from '../ui/components';

type Mode = 'signin' | 'signup';

/** Email and password sign in with a switch to account creation. */
export function signInView(auth: AuthService, unavailable: boolean): HTMLElement {
  const card = el('section', { className: 'auth-card' });
  const message = el('div', { attrs: { 'aria-live': 'polite' } });
  let mode: Mode = 'signin';

  const draw = (): void => {
    const signingUp = mode === 'signup';
    const email = input({ type: 'email', name: 'email', autocomplete: 'email', required: true, maxLength: 254 });
    const password = input({ type: 'password', name: 'password', autocomplete: signingUp ? 'new-password' : 'current-password', required: true, maxLength: 128 });
    const fullName = input({ name: 'name', autocomplete: 'name', required: true, maxLength: 120 });
    const submit = el('button', { className: 'button-primary', text: signingUp ? 'Create account' : 'Sign in', attrs: { type: 'submit' } });

    const form = el(
      'form',
      { className: 'form', attrs: { novalidate: '' } },
      signingUp ? field('Full name', fullName) : null,
      field('Email', email),
      field('Password', password, signingUp ? 'At least 8 characters.' : undefined),
      submit,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      submit.disabled = true;
      message.replaceChildren();
      const run = signingUp ? auth.signUp(email.value, password.value, fullName.value) : auth.signIn(email.value, password.value);
      void run.then((error) => {
        submit.disabled = false;
        if (error) message.replaceChildren(notice(error, auth.state.signedIn ? 'info' : 'error'));
      });
    });

    replace(
      card,
      el('h1', { text: 'EyesOnRoad Fleet Dashboard' }),
      el('p', { text: signingUp ? 'Create an account to manage a fleet or join one as a driver.' : 'Sign in to review driver safety for your company.' }),
      unavailable ? notice('The dashboard is not connected to a backend in this build.', 'warn') : null,
      form,
      message,
      el(
        'p',
        { className: 'fine-print' },
        signingUp ? 'Already have an account? ' : 'New here? ',
        button(signingUp ? 'Sign in' : 'Create an account', () => {
          mode = signingUp ? 'signin' : 'signup';
          message.replaceChildren();
          draw();
        }, 'link-button'),
      ),
    );
  };
  draw();
  return el('main', { className: 'auth' }, card);
}
