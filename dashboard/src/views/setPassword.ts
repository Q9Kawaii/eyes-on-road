import type { AuthService } from '../../../src/sync/auth';
import { el, field, input } from '../../../src/ui/dom';
import { authBrand, notice } from '../ui/components';

/** Shown after a password recovery link is opened. */
export function setPasswordView(auth: AuthService): HTMLElement {
  const message = el('div', { attrs: { 'aria-live': 'polite' } });
  const password = input({ type: 'password', name: 'new-password', autocomplete: 'new-password', required: true, maxLength: 72 });
  const confirm = input({ type: 'password', name: 'confirm-password', autocomplete: 'new-password', required: true, maxLength: 72 });
  const submit = el('button', { className: 'button-primary', text: 'Save password', attrs: { type: 'submit' } });
  const form = el(
    'form',
    { className: 'form', attrs: { novalidate: '' } },
    field('New password', password, 'At least 8 characters.'),
    field('Repeat the new password', confirm),
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    message.replaceChildren();
    if (password.value !== confirm.value) {
      message.replaceChildren(notice('The two passwords do not match.', 'error'));
      return;
    }
    submit.disabled = true;
    void auth.updatePassword(password.value).then((error) => {
      submit.disabled = false;
      if (error) message.replaceChildren(notice(error, 'error'));
    });
  });
  return el(
    'main',
    { className: 'auth' },
    el('div', { className: 'auth-stack' }, authBrand(), el('section', { className: 'auth-card' }, el('h1', { text: 'Set a new password' }), el('p', { text: `Choose a new password for ${auth.state.email ?? 'your account'}.` }), form, message)),
  );
}
