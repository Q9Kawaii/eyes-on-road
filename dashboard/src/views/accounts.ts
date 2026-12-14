import type { DbCompany, DbProfile } from '../../../src/shared/dbTypes';
import { validateDriverCode, validatePin, generatePin } from '../../../src/sync/identity';
import { button, el, field, formatDateTime, input } from '../../../src/ui/dom';
import { displayName } from '../analytics/metrics';
import { canSeeFleet, type DashContext, type ViewFactory } from '../context';
import { canAddDrivers, canToggleActive } from '../permissions';
import { hrefFor } from '../router';
import { jumpToForm, loadInto, notice, pageHead } from '../ui/components';
import { errorText } from '../ui/errors';
import { copyableValue, credentialsPanel } from '../ui/secrets';
import { sortableTable } from '../ui/table';

interface AccountsData {
  company: DbCompany | null;
  drivers: DbProfile[];
  lastTrip: Map<string, string>;
}

/** Driver accounts: Driver ID and PIN management for employers, managers and the owner. */
export const accountsView: ViewFactory = (ctx) => {
  const body = el('div');
  const element: HTMLElement = el('div', {}, pageHead('Driver accounts', 'Create driver sign-ins and manage Driver IDs and PINs.', canAddDrivers(ctx.access()) ? jumpToForm('Add driver', () => element) : null), body);
  if (!canSeeFleet(ctx.access())) {
    body.append(notice('Driver accounts need a manager role.', 'warn'));
    return { element };
  }
  const companyId = ctx.scope.companyId() ?? ctx.auth.state.companyId;
  if (!companyId) {
    body.append(notice('Choose a company first.', 'warn'));
    return { element };
  }
  const level = ctx.access();
  const output = el('div', { attrs: { 'aria-live': 'polite' } });
  // The result appears above the table, so bring it into view: a reset started from a row far down
  // the list would otherwise show its new PIN off screen.
  const toast = (node: Node | null): void => {
    output.replaceChildren(...(node ? [node] : []));
    if (node) output.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  let companyCode = '';

  const load = (): void =>
    loadInto(
      body,
      async (): Promise<AccountsData> => {
        const [company, members, range] = await Promise.all([
          ctx.api.loadCompany(companyId),
          ctx.api.loadMembers(),
          ctx.data.get(90).catch(() => null),
        ]);
        const lastTrip = new Map<string, string>();
        for (const trip of range?.trips ?? []) {
          const known = lastTrip.get(trip.driver_id);
          if (!known || trip.started_at > known) lastTrip.set(trip.driver_id, trip.started_at);
        }
        return { company, drivers: members.filter((m) => m.role === 'driver'), lastTrip };
      },
      ({ company, drivers, lastTrip }) => {
        companyCode = company?.invite_code ?? '';
        const table = sortableTable<DbProfile>({
          caption: 'Driver accounts',
          emptyText: 'No driver accounts yet. Add the first driver above.',
          initialSort: { key: 'name', direction: 'ascending' },
          columns: [
            { key: 'code', label: 'Driver ID', sortValue: (d) => (d.driver_code ?? '').toLowerCase(), render: (d) => el('code', { text: d.driver_code ?? 'none' }) },
            { key: 'name', label: 'Name', sortValue: (d) => displayName(d).toLowerCase(), render: (d) => displayName(d) },
            {
              key: 'status',
              label: 'Status',
              sortValue: (d) => (d.active ? 0 : 1),
              render: (d) => el('span', { className: d.active ? 'badge badge-low' : 'badge badge-muted', text: d.active ? 'Active' : 'Deactivated' }),
            },
            { key: 'last', label: 'Last trip (90 days)', sortValue: (d) => lastTrip.get(d.id) ?? '', render: (d) => (lastTrip.has(d.id) ? formatDateTime(lastTrip.get(d.id) ?? '') : 'No trips') },
            { key: 'actions', label: 'Actions', sortValue: () => 0, render: (d) => rowActions(ctx, d, companyCode, load, toast) },
          ],
        });
        table.setRows(drivers);
        return [
          company && !company.active ? notice('This company is deactivated. Drivers cannot be added until it is activated again.', 'warn') : null,
          output,
          el(
            'section',
            { className: 'panel' },
            el('h2', { text: 'Company code' }),
            el('p', { text: 'Drivers enter this code, their Driver ID and their PIN in the driver app.' }),
            companyCode ? copyableValue('Company code', companyCode) : null,
          ),
          canAddDrivers(level) ? addDriverForm(ctx, companyId, () => companyCode, load, toast) : null,
          el('div', { className: 'page-head' }, el('h2', { text: `Drivers (${drivers.length})` })),
          table.element,
        ];
      },
      'Loading driver accounts',
    );
  load();
  return { element };
};

function addDriverForm(ctx: DashContext, companyId: string, getCode: () => string, reload: () => void, toast: (node: Node | null) => void): HTMLElement {
  const driverCode = input({ name: 'driver-id', autocomplete: 'off', required: true, maxLength: 32 });
  const fullName = input({ name: 'name', autocomplete: 'off', required: true, maxLength: 120 });
  const pin = input({ name: 'pin', autocomplete: 'off', required: true, maxLength: 12 });
  pin.setAttribute('inputmode', 'numeric');
  pin.setAttribute('pattern', '[0-9]*');
  const generate = button('Generate', () => {
    pin.value = generatePin();
  }, 'button-secondary');
  const submit = el('button', { className: 'button-primary', text: 'Add driver', attrs: { type: 'submit' } });
  const form = el(
    'form',
    { className: 'form', attrs: { novalidate: '' } },
    field('Driver ID', driverCode, '2 to 32 letters, digits or hyphens. Unique in the company.'),
    field('Full name', fullName),
    field('PIN', pin, '6 to 12 digits.'),
    el('div', { className: 'toolbar' }, generate),
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const invalid = validateDriverCode(driverCode.value) ?? (fullName.value.trim() ? null : 'Enter the full name.') ?? validatePin(pin.value);
    if (invalid) return toast(notice(invalid, 'error'));
    const issued = { id: driverCode.value.trim(), pin: pin.value };
    submit.disabled = true;
    ctx.admin.createDriver({ companyId, driverCode: issued.id, fullName: fullName.value.trim(), pin: issued.pin }).then(
      () => {
        submit.disabled = false;
        toast(
          credentialsPanel(
            'Driver added',
            [
              { label: 'Company code', value: getCode() },
              { label: 'Driver ID', value: issued.id },
              { label: 'PIN', value: issued.pin },
            ],
            'Hand it to the driver in person. You can look it up again on the driver\'s page.',
            () => toast(null),
          ),
        );
        form.reset();
        reload();
      },
      (error: unknown) => {
        submit.disabled = false;
        toast(notice(errorText(error), 'error'));
      },
    );
  });
  return el('section', { className: 'panel' }, el('h2', { text: 'Add a driver' }), form);
}

function rowActions(ctx: DashContext, driver: DbProfile, companyCode: string, reload: () => void, toast: (node: Node | null) => void): Node {
  const level = ctx.access();
  const manageable = canToggleActive(level, ctx.auth.state.userId, { id: driver.id, role: driver.role });
  if (!manageable) return document.createTextNode('');
  const name = displayName(driver);
  const reset = button('Reset PIN', () => {
    if (!confirm(`Set a new PIN for ${name}? The old PIN stops working.`)) return;
    const pin = generatePin();
    reset.disabled = true;
    reset.textContent = 'Resetting...';
    const done = (): void => {
      reset.disabled = false;
      reset.textContent = 'Reset PIN';
    };
    ctx.admin.resetDriverPin(driver.id, pin).then(
      () => {
        done();
        toast(
          credentialsPanel(
            'PIN reset',
            [
              { label: 'Company code', value: companyCode },
              { label: 'Driver ID', value: driver.driver_code ?? '' },
              { label: 'New PIN', value: pin },
            ],
            'Hand it to the driver in person. You can look it up again on the driver\'s page. Other devices are signed out within the hour.',
            () => toast(null),
          ),
        );
      },
      (error: unknown) => {
        done();
        toast(notice(errorText(error), 'error'));
      },
    );
  }, 'button-secondary');
  const toggle = button(driver.active ? 'Deactivate' : 'Reactivate', () => {
    if (driver.active && !confirm(`Deactivate ${name}? The driver can no longer sign in or upload trips.`)) return;
    ctx.admin.setActive(driver.id, !driver.active).then(
      () => {
        ctx.data.invalidate();
        reload();
      },
      (error: unknown) => toast(notice(errorText(error), 'error')),
    );
  }, 'button-secondary');
  const alerts = el('a', { className: 'button button-secondary', text: 'Alert settings', attrs: { href: hrefFor({ name: 'driver', param: driver.id }), 'aria-label': `Alert settings of ${name}` } });
  return el('span', { className: 'toolbar' }, alerts, reset, toggle);
}
