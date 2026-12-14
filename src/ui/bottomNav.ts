import type { AppContext } from '../app/context';
import { formatRoute, type RouteName } from '../app/router';
import { el } from './dom';
import { requestMotionPermission } from '../sensors/motion';
import { icon, type IconName } from './icons';
import { installControl } from './installFooter';

interface NavItem {
  route: 'live' | 'history' | 'settings';
  label: string;
  icon: IconName;
  /** Routes on which the item is the current one. */
  active: readonly RouteName[];
}

const ITEMS: readonly NavItem[] = [
  { route: 'live', label: 'Live detection', icon: 'monitor', active: ['live'] },
  { route: 'history', label: 'Trip history', icon: 'history', active: ['history', 'trip'] },
  { route: 'settings', label: 'Settings', icon: 'settings', active: ['settings'] },
];

/** Screens without the bar: signed out, before consent, and the two that need the whole display. */
const HIDDEN_ON: ReadonlySet<RouteName> = new Set(['account', 'consent', 'drive', 'calibrate']);

export function showsBottomNav(route: RouteName): boolean {
  return !HIDDEN_ON.has(route);
}

/** The item that is current on a route, or null. Exported for tests. */
export function activeNavRoute(route: RouteName): NavItem['route'] | null {
  return ITEMS.find((item) => item.active.includes(route))?.route ?? null;
}

export interface BottomBar {
  element: HTMLElement;
  /** Shows, hides and highlights for the route that is now on screen. */
  update(route: RouteName): void;
}

/**
 * Fixed bar at the bottom of the driver app: three destinations and, on the home screen, a slim
 * row above them with the Install app button. The body gets padding classes so nothing hides under it.
 */
export function createBottomBar(ctx: AppContext): BottomBar {
  const installHost = el('div', { className: 'install-slot' });
  const installRow = el('div', { className: 'bottom-install' }, installHost);
  const links = ITEMS.map((item) => {
    const link = el(
      'a',
      { className: 'bottom-nav-item', attrs: { href: formatRoute({ name: item.route }) } },
      icon(item.icon),
      el('span', { text: item.label }),
    );
    if (item.route === 'live') {
      // Audio can only start inside a tap.
      link.addEventListener('click', () => {
        void requestMotionPermission();
        void ctx.alarm.unlock();
      });
    }
    return { item, link };
  });
  const nav = el('nav', { className: 'bottom-nav', attrs: { 'aria-label': 'Main' } }, ...links.map((l) => l.link));
  const element = el('div', { className: 'bottom-bar', attrs: { hidden: '' } }, installRow, nav);

  let onHome = false;
  let installVisible = true;
  const applyInstallRow = () => {
    const show = onHome && installVisible;
    installRow.hidden = !show;
    document.body.classList.toggle('has-install-row', show && !element.hidden);
  };
  installControl(installHost, element, (visible) => {
    installVisible = visible;
    applyInstallRow();
  });

  return {
    element,
    update(route) {
      const visible = showsBottomNav(route);
      element.hidden = !visible;
      document.body.classList.toggle('has-bottom-bar', visible);
      document.body.dataset.route = route;
      onHome = route === 'home';
      applyInstallRow();
      const current = activeNavRoute(route);
      for (const { item, link } of links) {
        if (item.route === current) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    },
  };
}
