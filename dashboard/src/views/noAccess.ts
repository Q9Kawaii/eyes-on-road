import type { AuthService } from '../../../src/sync/auth';
import { button, el } from '../../../src/ui/dom';
import { authBrand } from '../ui/components';

/** Shown to a signed-in person who has no company, or whose account was deactivated. */
export function noAccessView(auth: AuthService, reason: 'none' | 'inactive'): HTMLElement {
  const text =
    reason === 'inactive'
      ? 'This account has been deactivated. Contact your administrator.'
      : 'This account has no access yet. Ask your administrator.';
  return el(
    'main',
    { className: 'auth' },
    el('div', { className: 'auth-stack' }, authBrand(), el(
      'section',
      { className: 'auth-card' },
      el('h1', { text: reason === 'inactive' ? 'Account deactivated' : 'No access yet' }),
      el('p', { text, attrs: { role: 'status' } }),
      auth.state.email ? el('p', { className: 'fine-print', text: `Signed in as ${auth.state.email}.` }) : null,
      button('Sign out', () => void auth.signOut(), 'button-secondary'),
    )),
  );
}
