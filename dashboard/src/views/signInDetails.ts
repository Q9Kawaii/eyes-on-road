import { button, el } from '../../../src/ui/dom';
import type { DashContext } from '../context';
import { canAddDrivers } from '../permissions';
import { notice } from '../ui/components';
import { errorText } from '../ui/errors';
import { copyableValue } from '../ui/secrets';

/**
 * The three things a driver types to sign in. The PIN stays hidden until asked for: it is fetched
 * from the server on demand, every lookup is recorded, and it is never kept in the page afterwards.
 */
export function signInDetailsCard(ctx: DashContext, driverId: string, driverCode: string | null, driverName: string): HTMLElement | null {
  if (!canAddDrivers(ctx.access())) return null;
  const codeSlot = el('div', {}, el('p', { className: 'fine-print', text: 'Loading the company code...' }));
  const pinSlot = el('div', { className: 'stack' });
  const companyId = ctx.scope.companyId() ?? ctx.auth.state.companyId;
  if (companyId) {
    ctx.api.loadCompany(companyId).then(
      (company) => codeSlot.replaceChildren(company?.invite_code ? copyableValue('Company code', company.invite_code) : el('p', { className: 'fine-print', text: 'Not available.' })),
      () => codeSlot.replaceChildren(el('p', { className: 'fine-print', text: 'The company code could not be loaded.' })),
    );
  }

  const show = button('Show PIN', () => {
    show.disabled = true;
    show.textContent = 'Loading...';
    ctx.admin.revealDriverPin(driverId).then(
      (pin) => {
        if (pin) {
          pinSlot.replaceChildren(copyableValue('PIN', pin), button('Hide PIN', () => pinSlot.replaceChildren(show), 'button-secondary'));
        } else {
          pinSlot.replaceChildren(
            notice('This PIN was set before PINs were kept. Reset it once on the Driver accounts page and it will be available here.', 'warn'),
            show,
          );
        }
        show.disabled = false;
        show.textContent = 'Show PIN';
      },
      (error: unknown) => {
        show.disabled = false;
        show.textContent = 'Show PIN';
        pinSlot.replaceChildren(notice(errorText(error), 'error'), show);
      },
    );
  }, 'button-secondary');
  pinSlot.append(show);

  return el(
    'section',
    { className: 'panel stack', attrs: { 'aria-label': `Sign-in details of ${driverName}` } },
    el('h2', { text: 'Sign-in details' }),
    el('p', { className: 'fine-print', text: 'What the driver enters in the driver app. Each time a PIN is shown it is recorded with your name.' }),
    el('div', {}, el('p', { className: 'fine-print', text: 'Company code' }), codeSlot),
    el('div', {}, el('p', { className: 'fine-print', text: 'Driver ID' }), driverCode ? copyableValue('Driver ID', driverCode) : el('p', { text: 'Not set' })),
    el('div', {}, el('p', { className: 'fine-print', text: 'PIN' }), pinSlot),
  );
}
