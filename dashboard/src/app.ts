import { AuthService, type AccountState } from '../../src/sync/auth';
import { getSupabase } from '../../src/sync/supabase';
import { button, el, replace } from '../../src/ui/dom';
import { canSeeFleet, type DashContext, type View, type ViewFactory } from './context';
import { FleetApi } from './data/api';
import { FleetData, type RangeDays } from './data/fleetData';
import { hrefFor, parseRoute, type DashRoute, type RouteName } from './router';
import { loadingState } from './ui/components';
import { driverDetailView } from './views/driverDetail';
import { driversView } from './views/drivers';
import { onboardingView } from './views/onboarding';
import { overviewView } from './views/overview';
import { signInView } from './views/signIn';
import { teamView } from './views/team';
import { tripDetailView } from './views/tripDetail';

const VIEWS: Record<RouteName, ViewFactory> = {
  overview: overviewView,
  drivers: driversView,
  driver: driverDetailView,
  trip: tripDetailView,
  team: teamView,
};

const NAV: { label: string; route: DashRoute; fleetOnly: boolean; match: RouteName[] }[] = [
  { label: 'Overview', route: { name: 'overview', param: null }, fleetOnly: false, match: ['overview', 'trip'] },
  { label: 'Drivers', route: { name: 'drivers', param: null }, fleetOnly: true, match: ['drivers', 'driver'] },
  { label: 'Team', route: { name: 'team', param: null }, fleetOnly: true, match: ['team'] },
];

/** Identity of the signed-in state. Token refreshes keep it unchanged and do not redraw the page. */
function sessionKey(state: AccountState): string {
  return [state.available, state.signedIn, state.userId, state.companyId, state.role].join('|');
}

export function startDashboard(root: HTMLElement): void {
  const auth = new AuthService();
  const client = getSupabase();
  const api = client ? new FleetApi(client) : null;
  const data = new FleetData(api ?? { loadRange: () => Promise.reject(new Error('The dashboard is not connected to a backend.')) });
  let days: RangeDays = 30;
  let initialised = false;
  let current: View | null = null;
  let renderedKey = '';

  const ctx: DashContext = {
    auth,
    api: api as FleetApi,
    data,
    range: { get: () => days, set: (next) => { days = next; } },
    navigate: (route) => {
      location.hash = hrefFor(route);
    },
  };

  const mountView = (container: HTMLElement): void => {
    current?.dispose?.();
    const route = parseRoute(location.hash);
    // Drivers have no fleet pages: send them to their own overview.
    const allowed = canSeeFleet(auth.state.role) || route.name === 'overview' || route.name === 'trip';
    current = (allowed ? VIEWS[route.name] : VIEWS.overview)(ctx, allowed ? route : { name: 'overview', param: null });
    replace(container, current.element);
    container.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    updateNav();
  };

  let navLinks: { link: HTMLAnchorElement; match: RouteName[] }[] = [];
  const updateNav = (): void => {
    const active = parseRoute(location.hash).name;
    for (const { link, match } of navLinks) {
      if (match.includes(active)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };

  const renderShell = (): void => {
    const { role, fullName, email } = auth.state;
    const main = el('main', { className: 'dash-main', attrs: { id: 'main', tabindex: '-1' } });
    const items = NAV.filter((item) => !item.fleetOnly || canSeeFleet(role));
    navLinks = items.map((item) => ({
      link: el('a', { text: item.label, attrs: { href: hrefFor(item.route) } }),
      match: item.match,
    }));
    replace(
      root,
      el('a', { className: 'visually-hidden', text: 'Skip to content', attrs: { href: '#main' } }),
      el('div', { className: 'dash dash-shell' },
        el('header', { className: 'dash-header' },
          el('p', { className: 'dash-brand', text: 'EyesOnRoad' }),
          el('nav', { className: 'dash-nav', attrs: { 'aria-label': 'Dashboard' } }, ...navLinks.map((n) => n.link)),
          el('div', { className: 'dash-user' },
            el('span', { text: `${fullName || email || 'Account'}${role ? ` (${role})` : ''}` }),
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
    if (!initialised) {
      replace(root, el('div', { className: 'dash auth' }, loadingState('Loading')));
    } else if (!state.signedIn || !state.available) {
      replace(root, signInView(auth, !state.available));
    } else if (!state.companyId) {
      replace(root, onboardingView(auth));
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
