import type { DbCompany, DbProfile, Role } from '../../../src/shared/dbTypes';
import { validateEmail } from '../../../src/sync/auth';
import { button, el, field, formatDateTime, input } from '../../../src/ui/dom';
import { displayName } from '../analytics/metrics';
import { canSeeFleet, type DashContext, type ViewFactory } from '../context';
import { assignableRoles, canRemoveStaff, canToggleActive, creatableStaffRoles, roleLabel } from '../permissions';
import { jumpToForm, loadInto, notice, pageHead } from '../ui/components';
import { errorText } from '../ui/errors';
import { copyableValue, credentialsPanel } from '../ui/secrets';
import { sortableTable } from '../ui/table';

interface TeamData {
  company: DbCompany | null;
  staff: DbProfile[];
}

function roleCell(ctx: DashContext, member: DbProfile, reload: () => void, toast: (node: Node | null) => void): Node {
  const roles = assignableRoles(ctx.access(), ctx.auth.state.userId, { id: member.id, role: member.role });
  if (roles.length === 0) return el('span', { className: 'badge badge-muted', text: roleLabel(member.role) });
  const select = el('select', { attrs: { 'aria-label': `Role of ${displayName(member)}` } }, ...roles.map((role) => el('option', { text: roleLabel(role), attrs: { value: role } })));
  select.value = member.role;
  select.addEventListener('change', () => {
    const next = select.value as Role;
    if (next === 'driver' && !confirm(`Change ${displayName(member)} to a driver? They lose access to fleet data.`)) {
      select.value = member.role;
      return;
    }
    select.disabled = true;
    ctx.api.setRole(member.id, next).then(
      () => {
        ctx.data.invalidate();
        reload();
      },
      (error: unknown) => {
        select.disabled = false;
        select.value = member.role;
        toast(notice(errorText(error, 'The role could not be changed.'), 'error'));
      },
    );
  });
  return select;
}

function addStaffForm(ctx: DashContext, companyId: string, reload: () => void, toast: (node: Node | null) => void): HTMLElement | null {
  const roles = creatableStaffRoles(ctx.access());
  if (roles.length === 0) return null;
  const role = el('select', { attrs: { name: 'role' } }, ...roles.map((r) => el('option', { text: roleLabel(r), attrs: { value: r } })));
  role.value = 'manager';
  const email = input({ type: 'email', name: 'email', autocomplete: 'off', required: true, maxLength: 254 });
  const fullName = input({ name: 'name', autocomplete: 'off', required: true, maxLength: 120 });
  const password = input({ type: 'password', name: 'password', autocomplete: 'new-password', maxLength: 72 });
  const submit = el('button', { className: 'button-primary', text: 'Add to team', attrs: { type: 'submit' } });
  const form = el(
    'form',
    { className: 'form', attrs: { novalidate: '' } },
    field('Email', email),
    field('Full name', fullName),
    roles.length > 1 ? field('Role', role) : null,
    field('Temporary password (optional)', password, 'Leave empty to generate one. At least 8 characters.'),
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const invalid = validateEmail(email.value) ?? (fullName.value.trim() ? null : 'Enter the full name.');
    if (invalid) return toast(notice(invalid, 'error'));
    if (email.value.trim().toLowerCase() === (ctx.auth.state.email ?? '').toLowerCase()) return toast(notice('This is your own email. Your account cannot be added to a company.', 'error'));
    submit.disabled = true;
    ctx.admin
      .createStaff({
        companyId,
        email: email.value.trim(),
        fullName: fullName.value.trim(),
        role: role.value as 'admin' | 'manager',
        ...(password.value ? { password: password.value } : {}),
      })
      .then(
        (created) => {
          submit.disabled = false;
          const rows = [{ label: 'Email', value: email.value.trim() }];
          if (created.temporaryPassword) rows.push({ label: 'Temporary password', value: created.temporaryPassword });
          toast(
            credentialsPanel(
              'Team member added',
              rows,
              created.temporaryPassword ? 'The temporary password is shown only now. Share it securely and ask them to change it.' : 'They can sign in with the password you set, or with Google using this email.',
              () => toast(null),
            ),
          );
          form.reset();
          ctx.data.invalidate();
          reload();
        },
        (error: unknown) => {
          submit.disabled = false;
          toast(notice(errorText(error), 'error'));
        },
      );
  });
  return el('section', { className: 'panel' }, el('h2', { text: 'Add a team member' }), form);
}

/** Staff of the company: employers and managers. Drivers are handled under Driver accounts. */
export const teamView: ViewFactory = (ctx) => {
  const body = el('div');
  const element: HTMLElement = el('div', {}, pageHead('Team', 'Employers and managers who can see this company.', ctx.access() === 'admin' || ctx.access() === 'superadmin' ? jumpToForm('Add team member', () => element) : null), body);
  if (!canSeeFleet(ctx.access())) {
    body.append(notice('Fleet views need a manager role.', 'warn'));
    return { element };
  }
  const companyId = ctx.scope.companyId() ?? ctx.auth.state.companyId;
  if (!companyId) {
    body.append(notice('Choose a company first.', 'warn'));
    return { element };
  }
  const output = el('div', { attrs: { 'aria-live': 'polite' } });
  const toast = (node: Node | null): void => output.replaceChildren(...(node ? [node] : []));

  const load = (): void =>
    loadInto(
      body,
      async (): Promise<TeamData> => {
        const [company, members] = await Promise.all([ctx.api.loadCompany(companyId), ctx.api.loadMembers()]);
        return { company, staff: members.filter((m) => m.role !== 'driver') };
      },
      ({ company, staff }) => {
        const table = sortableTable<DbProfile>({
          caption: 'Company staff',
          emptyText: 'No staff yet.',
          initialSort: { key: 'name', direction: 'ascending' },
          columns: [
            { key: 'name', label: 'Name', sortValue: (m) => displayName(m).toLowerCase(), render: (m) => displayName(m) },
            { key: 'email', label: 'Email', sortValue: (m) => (m.email ?? '').toLowerCase(), render: (m) => m.email ?? '' },
            { key: 'role', label: 'Role', sortValue: (m) => m.role, render: (m) => roleCell(ctx, m, load, toast) },
            {
              key: 'status',
              label: 'Status',
              sortValue: (m) => (m.active ? 0 : 1),
              render: (m) => el('span', { className: m.active ? 'badge badge-low' : 'badge badge-muted', text: m.active ? 'Active' : 'Deactivated' }),
            },
            { key: 'joined', label: 'Joined', sortValue: (m) => m.created_at, render: (m) => formatDateTime(m.created_at) },
            {
              key: 'actions',
              label: 'Actions',
              sortValue: () => 0,
              render: (m) => {
                const toggle = canToggleActive(ctx.access(), ctx.auth.state.userId, { id: m.id, role: m.role })
                  ? button(m.active ? 'Deactivate' : 'Reactivate', () => {
                      if (m.active && !confirm(`Deactivate ${displayName(m)}? They can no longer sign in.`)) return;
                      ctx.admin.setActive(m.id, !m.active).then(load, (error: unknown) => toast(notice(errorText(error), 'error')));
                    }, 'button-secondary')
                  : null;
                const remove = canRemoveStaff(ctx.access(), ctx.auth.state.userId, { id: m.id, role: m.role })
                  ? button('Remove', () => {
                      const where = company ? ` from ${company.name}` : '';
                      if (!confirm(`Remove ${displayName(m)}${where}? They lose access to the company, but their account remains.`)) return;
                      ctx.admin.removeMember(m.id).then(
                        () => {
                          ctx.data.invalidate();
                          load();
                          toast(notice(`${displayName(m)} was removed${where}.`, 'info'));
                        },
                        (error: unknown) => toast(notice(errorText(error), 'error')),
                      );
                    }, 'button-secondary')
                  : null;
                return toggle || remove ? el('span', { className: 'toolbar' }, toggle, remove) : '';
              },
            },
          ],
        });
        table.setRows(staff);
        return [
          company ? el('p', { text: company.name }) : null,
          company
            ? el(
                'section',
                { className: 'panel' },
                el('h2', { text: 'Company code' }),
                el('p', { text: 'Drivers need this code, their Driver ID and their PIN to sign in to the driver app.' }),
                copyableValue('Company code', company.invite_code),
              )
            : null,
          output,
          addStaffForm(ctx, companyId, load, toast),
          el('div', { className: 'page-head' }, el('h2', { text: `Staff (${staff.length})` })),
          table.element,
          ctx.access() === 'manager' ? el('p', { className: 'fine-print', text: 'Only employers can add team members and change roles.' }) : null,
        ];
      },
      'Loading the team',
    );
  load();
  return { element };
};
