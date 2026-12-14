import type { AuthService } from '../../../src/sync/auth';
import { button, el, field, input } from '../../../src/ui/dom';
import { notice } from '../ui/components';

/** Shown to a signed-in user who does not belong to a company yet. */
export function onboardingView(auth: AuthService): HTMLElement {
  const createMessage = el('div', { attrs: { 'aria-live': 'polite' } });
  const joinMessage = el('div', { attrs: { 'aria-live': 'polite' } });

  const companyName = input({ name: 'company', required: true, maxLength: 120 });
  const createSubmit = el('button', { className: 'button-primary', text: 'Create company', attrs: { type: 'submit' } });
  const createForm = el('form', { className: 'form' }, field('Company name', companyName), createSubmit);
  createForm.addEventListener('submit', (event) => {
    event.preventDefault();
    createSubmit.disabled = true;
    void auth.createCompany(companyName.value).then((error) => {
      createSubmit.disabled = false;
      createMessage.replaceChildren(error ? notice(error, 'error') : '');
    });
  });

  const inviteCode = input({ name: 'code', required: true, maxLength: 32, autocomplete: 'off' });
  const joinSubmit = el('button', { className: 'button-primary', text: 'Join company', attrs: { type: 'submit' } });
  const joinForm = el('form', { className: 'form' }, field('Invite code', inviteCode, 'Ask your fleet manager for the code.'), joinSubmit);
  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    joinSubmit.disabled = true;
    void auth.joinCompany(inviteCode.value).then((error) => {
      joinSubmit.disabled = false;
      joinMessage.replaceChildren(error ? notice(error, 'error') : '');
    });
  });

  return el(
    'main',
    { className: 'auth' },
    el(
      'div',
      { className: 'auth-stack' },
      el('section', { className: 'auth-card' },
        el('h1', { text: 'Set up your company' }),
        el('p', { text: `Signed in as ${auth.state.email ?? 'your account'}. Create a company to manage a fleet, or join one with an invite code.` }),
        el('h2', { text: 'Create a company' }),
        createForm,
        createMessage,
      ),
      el('section', { className: 'auth-card' },
        el('h2', { text: 'Join with an invite code' }),
        joinForm,
        joinMessage,
        el('p', { className: 'fine-print' }, button('Sign out', () => void auth.signOut(), 'link-button')),
      ),
    ),
  );
}
