import { resolveAccess, type AccessLevel } from '../../src/sync/access';
import { AdminApi } from '../../src/sync/adminApi';
import { AuthService, readRedirectError, type AccountState } from '../../src/sync/auth';
import { getSupabase } from '../../src/sync/supabase';
import { button, el, replace } from '../../src/ui/dom';
import { canSeeFleet, type DashContext, type Scope, type View, type ViewFactory } from './context';
import { FleetApi, type CompanySummary } from './data/api';
import { FleetData, type RangeDays } from './data/fleetData';
import { accessLabel } from './permissions';
import { hrefFor, parseRoute, type DashRoute, type RouteName } from './router';
import { loadingState, notice } from './ui/components';
import { accountsView } from './views/accounts';
import { companiesView } from './views/companies';
import { driverDetailView } from './views/driverDetail';
import { driversView } from './views/drivers';
import { noAccessView } from './views/noAccess';
import { overviewView } from './views/overview';
import { setPasswordView } from './views/setPassword';
import { signInView } from './views/signIn';
import { teamView } from './views/team';
import { tripDetailView } from './views/tripDetail';

const VIEWS: Record<RouteName, ViewFactory> = {
  overview: overviewView,
  drivers: driversView,
  driver: driverDetailView,
  trip: tripDetailView,
  team: teamView,
  accounts: accountsView,
  companies: companiesView,
};

interface NavItem {
  label: string;
  route: DashRoute;
  match: RouteName[];
  /** Access levels that see the item. */
  levels: AccessLevel[];
}

const ALL: AccessLevel[] = ['superadmin', 'admin', 'manager', 'driver'];
const STAFF: AccessLevel[] = ['superadmin', 'admin', 'manager'];

const NAV: NavItem[] = [
  { label: 'Companies', route: { name: 'companies', param: null }, match: ['companies'], levels: ['superadmin'] },
  { label: 'Overview', route: { name: 'overview', param: null }, match: ['overview', 'trip'], levels: ALL },
  { label: 'Drivers', route: { name: 'drivers', param: null }, match: ['drivers', 'driver'], levels: STAFF },
  { label: 'Driver accounts', route: { name: 'accounts', param: null }, match: ['accounts'], levels: STAFF },
  { label: 'Team', route: { name: 'team', param: null }, match: ['team'], levels: STAFF },
];

const SCOPE_KEY = 'eyes-on-road.dashboard.company';

/** Identity of the signed-in state. Token refreshes keep it unchanged and do not redraw the page. */
function sessionKey(state: AccountState): string {
  return [state.available, state.signedIn, state.userId, state.companyId, state.role, state.active, state.superadmin, state.recovery].join('|');
}

function storedScope(): string | null {
  try {
    return localStorage.getItem(SCOPE_KEY);
  } catch {
    return null;
  }
}

function rememberScope(id: string | null): void {
  try {
    if (id) localStorage.setItem(SCOPE_KEY, id);
    else localStorage.removeItem(SCOPE_KEY);
  } catch {
    // Storage may be unavailable; the choice then lasts for this page only.
  }
}

export function startDashboard(root: HTMLElement): void {
  // Read a failed redirect (for example a cancelled Google sign in) before the client handles the address.
  const redirectError = readRedirectError(location.search, location.hash);
  if (redirectError) history.replaceState(null, '', location.pathname);

  const auth = new AuthService();
  const client = getSupabase();
  let selected: string | null = null;
  let companies: CompanySummary[] = [];
  const api = client ? new FleetApi(client, () => selected) : null;
  const data = new FleetData(api ?? { loadRange: () => Promise.reject(new Error('The dashboard is not connected to a backend.')) });
  let days: RangeDays = 30;
  let initialised = false;
  let current: View | null = null;
  let renderedKey = '';
  let loadError: string | null = redirectError;

  const level = (): AccessLevel => resolveAccess(auth.state);

  const scope: Scope = {
    companyId: () => (level() === 'superadmin' ? selected : auth.state.companyId),
    companies: () => companies,
    select: (id) => {
      selected = id;
      rememberScope(id);
      data.invalidate();
      if (auth.state.signedIn) renderShell();
    },
    reload: async () => {
      if (!api || level() !== 'superadmin') return;
      companies = await api.loadCompanies();
      if (selected && !companies.some((c) => c.id === selected)) selected = null;
    },
  };

  const ctx: DashContext = {
    auth,
    api: api as FleetApi,
    admin: new AdminApi(client),
    data,
    scope,
    access: level,
    range: { get: () => days, set: (next) => { days = next; } },
    navigate: (route) => {
      location.hash = hrefFor(route);
    },
  };

  /** The route to show: the owner needs a company before any company page works. */
  const effectiveRoute = (): DashRoute => {
    const route = parseRoute(location.hash);
    const access = level();
    if (access === 'superadmin') {
      if (route.name === 'companies') return route;
      return selected ? route : { name: 'companies', param: null };
    }
    if (route.name === 'companies') return { name: 'overview', param: null };
    if (!canSeeFleet(access) && route.name !== 'overview' && route.name !== 'trip') return { name: 'overview', param: null };
    return route;
  };

  const mountView = (container: HTMLElement): void => {
    current?.dispose?.();
    const route = effectiveRoute();
    current = VIEWS[route.name](ctx, route);
    replace(container, current.element);
    container.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    updateNav();
  };

  let navLinks: { link: HTMLAnchorElement; match: RouteName[] }[] = [];
  const updateNav = (): void => {
    const active = effectiveRoute().name;
    for (const { link, match } of navLinks) {
      if (match.includes(active)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };

  const companySwitcher = (): HTMLElement | null => {
    if (level() !== 'superadmin') return null;
    const select = el('select', { attrs: { 'aria-label': 'Company', name: 'company-switch' } }, el('option', { text: 'Choose a company', attrs: { value: '' } }), ...companies.map((c) => el('option', { text: c.active ? c.name : `${c.name} (deactivated)`, attrs: { value: c.id } })));
    select.value = selected ?? '';
    select.addEventListener('change', () => {
      scope.select(select.value || null);
      if (!select.value) ctx.navigate({ name: 'companies', param: null });
    });
    return select;
  };

  const renderShell = (): void => {
    const { fullName, email, companyName } = auth.state;
    const access = level();
    const main = el('main', { className: 'dash-main', attrs: { id: 'main', tabindex: '-1' } });
    const items = NAV.filter((item) => item.levels.includes(access));
    navLinks = items.map((item) => ({
      link: el('a', { text: item.label, attrs: { href: hrefFor(item.route) } }),
      match: item.match,
    }));
    current?.dispose?.();
    replace(
      root,
      el('a', { className: 'visually-hidden', text: 'Skip to content', attrs: { href: '#main' } }),
      el('div', { className: 'dash dash-shell' },
        el('header', { className: 'dash-header' },
          el('p', { className: 'dash-brand', text: 'EyesOnRoad' }),
          el('nav', { className: 'dash-nav', attrs: { 'aria-label': 'Dashboard' } }, ...navLinks.map((n) => n.link)),
          el('div', { className: 'dash-user' },
            companySwitcher(),
            el('span', { text: `${fullName || email || 'Account'} (${accessLabel(access)}${access !== 'superadmin' && companyName ? `, ${companyName}` : ''})` }),
            button('Sign out', () => {
              data.invalidate();
              void auth.signOut();
            }, 'button-secondary'),
          ),
        ),
        main,
      ),
    );
    mountView(main);
  };

  const render = (): void => {
    current?.dispose?.();
    current = null;
    const state = auth.state;
    renderedKey = sessionKey(state);
    const access = level();
    if (!initialised) {
      replace(root, el('div', { className: 'dash auth' }, loadingState('Loading')));
    } else if (!state.signedIn || !state.available) {
      replace(root, signInView(auth, !state.available, loadError));
      loadError = null;
    } else if (state.recovery) {
      replace(root, setPasswordView(auth));
    } else if (access === 'none' || access === 'inactive') {
      replace(root, noAccessView(auth, access));
    } else if (access === 'superadmin') {
      replace(root, el('div', { className: 'dash auth' }, loadingState('Loading companies')));
      scope.reload().then(
        () => {
          selected ??= storedScope();
          if (selected && !companies.some((c) => c.id === selected)) selected = null;
          if (level() === 'superadmin') renderShell();
        },
        (error: unknown) => replace(root, el('main', { className: 'auth' }, notice(error instanceof Error ? error.message : 'The companies could not be loaded.', 'error'))),
      );
    } else {
      renderShell();
    }
  };

  auth.on('change', (state) => {
    if (sessionKey(state) === renderedKey && initialised) return;
    data.invalidate();
    render();
  });
  window.addEventListener('hashchange', () => {
    const main = root.querySelector<HTMLElement>('#main');
    if (main && auth.state.signedIn) mountView(main);
  });

  render();
  void auth.init().finally(() => {
    initialised = true;
    render();
  });
}
