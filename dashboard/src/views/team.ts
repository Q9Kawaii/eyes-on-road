import type { DbCompany, DbProfile, Role } from '../../../src/shared/dbTypes';
import { button, el, formatDateTime } from '../../../src/ui/dom';
import { displayName } from '../analytics/metrics';
import { canSeeFleet, type DashContext, type ViewFactory } from '../context';
import { hrefFor } from '../router';
import { loadInto, notice, pageHead } from '../ui/components';
import { sortableTable } from '../ui/table';

interface TeamData {
  company: DbCompany | null;
  members: DbProfile[];
}

function inviteBlock(code: string): HTMLElement {
  const status = el('span', { className: 'fine-print', attrs: { role: 'status' } });
  const copy = button('Copy code', () => {
    if (!navigator.clipboard) {
      status.textContent = 'Copying is not available here. Select the code and copy it.';
      return;
    }
    navigator.clipboard.writeText(code).then(
      () => {
        status.textContent = 'Copied to the clipboard.';
      },
      () => {
        status.textContent = 'Copying was blocked. Select the code and copy it.';
      },
    );
  }, 'button-secondary');
  return el(
    'section',
    { className: 'panel' },
    el('h2', { text: 'Invite drivers' }),
    el('p', { text: 'Drivers enter this code in the driver app or on the dashboard after creating an account. They join as drivers.' }),
    el('div', { className: 'invite' }, el('code', { className: 'invite-code', text: code, attrs: { 'aria-label': `Invite code ${code.split('').join(' ')}` } }), copy, status),
  );
}

function roleCell(ctx: DashContext, member: DbProfile, reload: () => void): Node | string {
  const self = ctx.auth.state.userId === member.id;
  const isAdmin = ctx.auth.state.role === 'admin';
  if (!isAdmin || self || member.role === 'admin') return el('span', { className: 'badge badge-muted', text: member.role });
  const select = el('select', { attrs: { 'aria-label': `Role of ${displayName(member)}` } }, el('option', { text: 'Driver', attrs: { value: 'driver' } }), el('option', { text: 'Manager', attrs: { value: 'manager' } }));
  select.value = member.role;
  const message = el('span', { className: 'fine-print', attrs: { role: 'status' } });
  select.addEventListener('change', () => {
    const next = select.value as Exclude<Role, 'admin'>;
    select.disabled = true;
    message.textContent = 'Saving';
    ctx.api.setRole(member.id, next).then(
      () => {
        ctx.data.invalidate();
        reload();
      },
      (error: unknown) => {
        select.disabled = false;
        select.value = member.role;
        message.textContent = error instanceof Error ? error.message : 'The role could not be changed.';
      },
    );
  });
  return el('span', { className: 'toolbar' }, select, message);
}

/** Invite code and member list. Administrators can promote and demote members. */
export const teamView: ViewFactory = (ctx) => {
  const body = el('div');
  const element = el('div', {}, pageHead('Team'), body);
  if (!canSeeFleet(ctx.auth.state.role)) {
    body.append(notice('Fleet views need a manager role.', 'warn'));
    return { element };
  }
  const companyId = ctx.auth.state.companyId;

  const load = (): void =>
    loadInto(
      body,
      async (): Promise<TeamData> => {
        const [company, members] = await Promise.all([companyId ? ctx.api.loadCompany(companyId) : null, ctx.api.loadMembers()]);
        return { company, members };
      },
      ({ company, members }) => {
        const table = sortableTable<DbProfile>({
          caption: 'Company members',
          emptyText: 'No members yet.',
          initialSort: { key: 'name', direction: 'ascending' },
          columns: [
            {
              key: 'name',
              label: 'Name',
              sortValue: (m) => displayName(m),
              render: (m) => (m.role === 'driver' ? el('a', { text: displayName(m), attrs: { href: hrefFor({ name: 'driver', param: m.id }) } }) : displayName(m)),
            },
            { key: 'role', label: 'Role', sortValue: (m) => m.role, render: (m) => roleCell(ctx, m, load) },
            { key: 'joined', label: 'Joined', sortValue: (m) => m.created_at, render: (m) => formatDateTime(m.created_at) },
          ],
        });
        table.setRows(members);
        return [
          company ? el('p', { text: company.name }) : null,
          company ? inviteBlock(company.invite_code) : null,
          el('div', { className: 'page-head' }, el('h2', { text: `Members (${members.length})` })),
          table.element,
          ctx.auth.state.role === 'admin' ? null : el('p', { className: 'fine-print', text: 'Only administrators can change roles.' }),
        ];
      },
      'Loading the team',
    );
  load();
  return { element };
};
