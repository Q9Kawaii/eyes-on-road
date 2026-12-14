import { validateCompanyName, validateEmail } from '../../../src/sync/auth';
import { button, el, field, formatDateTime, input } from '../../../src/ui/dom';
import type { CompanySummary } from '../data/api';
import type { ViewFactory } from '../context';
import { jumpToForm, loadInto, notice, pageHead } from '../ui/components';
import { errorText } from '../ui/errors';
import { copyableValue, credentialsPanel } from '../ui/secrets';
import { sortableTable } from '../ui/table';

/** Platform owner: companies, activation and employer accounts. */
export const companiesView: ViewFactory = (ctx) => {
  const body = el('div');
  const element: HTMLElement = el('div', {}, pageHead('Companies', 'Create companies, share their codes and switch them on or off.', jumpToForm('New company', () => element)), body);
  if (ctx.access() !== 'superadmin') {
    body.append(notice('Only the platform owner can manage companies.', 'warn'));
    return { element };
  }

  const output = el('div', { attrs: { 'aria-live': 'polite' } });
  const toast = (node: Node | null): void => output.replaceChildren(...(node ? [node] : []));

  const reload = (): void => {
    void ctx.scope.reload().then(draw, (error: unknown) => toast(notice(errorText(error), 'error')));
  };

  const createForm = (): HTMLElement => {
    const name = input({ name: 'company', required: true, maxLength: 120 });
    const submit = el('button', { className: 'button-primary', text: 'Create company', attrs: { type: 'submit' } });
    const form = el('form', { className: 'form', attrs: { novalidate: '' } }, field('Company name', name), submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const invalid = validateCompanyName(name.value);
      if (invalid) return toast(notice(invalid, 'error'));
      submit.disabled = true;
      ctx.api.createCompany(name.value).then(
        (code) => {
          submit.disabled = false;
          toast(el('div', { className: 'panel' }, el('p', { text: `Company created. Company code for drivers:` }), copyableValue('Company code', code)));
          reload();
        },
        (error: unknown) => {
          submit.disabled = false;
          toast(notice(errorText(error), 'error'));
        },
      );
    });
    return el('section', { className: 'panel' }, el('h2', { text: 'New company' }), form);
  };

  const employerForm = (companies: CompanySummary[]): HTMLElement => {
    const company = el('select', { attrs: { name: 'company' } }, ...companies.map((c) => el('option', { text: c.name, attrs: { value: c.id } })));
    const selected = ctx.scope.companyId();
    if (selected) company.value = selected;
    const email = input({ type: 'email', name: 'email', autocomplete: 'off', required: true, maxLength: 254 });
    const fullName = input({ name: 'name', autocomplete: 'off', required: true, maxLength: 120 });
    const password = input({ type: 'password', name: 'password', autocomplete: 'new-password', maxLength: 72 });
    const submit = el('button', { className: 'button-primary', text: 'Add employer', attrs: { type: 'submit' } });
    const form = el(
      'form',
      { className: 'form', attrs: { novalidate: '' } },
      field('Company', company),
      field('Email', email),
      field('Full name', fullName),
      field('Temporary password (optional)', password, 'Leave empty to generate one. At least 8 characters.'),
      submit,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const invalid = validateEmail(email.value) ?? (fullName.value.trim() ? null : 'Enter the full name.');
      if (invalid) return toast(notice(invalid, 'error'));
      if (email.value.trim().toLowerCase() === (ctx.auth.state.email ?? '').toLowerCase()) return toast(notice('This is your own email. The platform owner account cannot be added to a company.', 'error'));
      submit.disabled = true;
      ctx.admin
        .createStaff({ companyId: company.value, email: email.value.trim(), fullName: fullName.value.trim(), role: 'admin', ...(password.value ? { password: password.value } : {}) })
        .then(
          (created) => {
            submit.disabled = false;
            const rows = [{ label: 'Email', value: email.value.trim() }];
            if (created.temporaryPassword) rows.push({ label: 'Temporary password', value: created.temporaryPassword });
            toast(
              credentialsPanel(
                'Employer added',
                rows,
                created.temporaryPassword ? 'The temporary password is shown only now. Share it securely and ask the employer to change it.' : 'The employer signs in with the password you set, or with Google using this email.',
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
    return el('section', { className: 'panel' }, el('h2', { text: 'Add employer' }), form);
  };

  const draw = (): void => {
    loadInto(
      body,
      async () => ctx.scope.companies(),
      (companies) => {
        const table = sortableTable<CompanySummary>({
          caption: 'Companies',
          emptyText: 'No companies yet. Create the first one above.',
          initialSort: { key: 'name', direction: 'ascending' },
          columns: [
            { key: 'name', label: 'Company', sortValue: (c) => c.name.toLowerCase(), render: (c) => c.name },
            { key: 'code', label: 'Code', sortValue: (c) => c.invite_code, render: (c) => el('code', { text: c.invite_code }) },
            {
              key: 'status',
              label: 'Status',
              sortValue: (c) => (c.active ? 0 : 1),
              render: (c) => el('span', { className: c.active ? 'badge badge-low' : 'badge badge-muted', text: c.active ? 'Active' : 'Deactivated' }),
            },
            { key: 'drivers', label: 'Drivers', numeric: true, sortValue: (c) => c.drivers },
            { key: 'staff', label: 'Staff', numeric: true, sortValue: (c) => c.staff },
            { key: 'created', label: 'Created', sortValue: (c) => c.created_at, render: (c) => formatDateTime(c.created_at) },
            {
              key: 'actions',
              label: 'Actions',
              sortValue: () => 0,
              render: (c) =>
                el(
                  'span',
                  { className: 'toolbar' },
                  button('Open', () => {
                    ctx.scope.select(c.id);
                    ctx.navigate({ name: 'overview', param: null });
                  }, 'button-secondary'),
                  button(c.active ? 'Deactivate' : 'Activate', () => {
                    if (c.active && !confirm(`Deactivate ${c.name}? New drivers cannot be added while it is deactivated.`)) return;
                    ctx.api.setCompanyActive(c.id, !c.active).then(reload, (error: unknown) => toast(notice(errorText(error), 'error')));
                  }, 'button-secondary'),
                ),
            },
          ],
        });
        table.setRows(companies);
        return [output, el('div', { className: 'grid grid-two' }, createForm(), companies.length > 0 ? employerForm(companies) : null), table.element];
      },
      'Loading companies',
    );
  };
  void ctx.scope.reload().then(draw, draw);
  return { element };
};
