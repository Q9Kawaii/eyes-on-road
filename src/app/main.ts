import { registerSW } from 'virtual:pwa-register';
import '../styles/base.css';
import '../styles/app.css';
import '../styles/monitor.css';
import { accountScreen } from '../ui/account';
import { calibrateScreen } from '../ui/calibrate';
import { consentScreen } from '../ui/consent';
import { driveScreen } from '../ui/drive';
import { historyScreen, tripDetailScreen } from '../ui/history';
import { homeScreen } from '../ui/home';
import { liveScreen } from '../ui/live';
import type { Screen, ScreenFactory } from '../ui/screen';
import { settingsScreen } from '../ui/settings';
import { setupScreen } from '../ui/setup';
import { summaryScreen } from '../ui/summary';
import { hasValidConsent } from '../storage/settings';
import { createContext, initialise } from './context';
import { redirectFor } from './guard';
import { createWindowTarget, Router, type Route, type RouteName } from './router';

const SCREENS: Record<RouteName, ScreenFactory> = {
  home: homeScreen,
  consent: consentScreen,
  account: accountScreen,
  setup: setupScreen,
  calibrate: calibrateScreen,
  drive: driveScreen,
  summary: summaryScreen,
  history: historyScreen,
  live: liveScreen,
  trip: tripDetailScreen,
  settings: settingsScreen,
};

const CAMERA_ROUTES: ReadonlySet<RouteName> = new Set(['setup', 'calibrate', 'drive', 'live']);

function start(root: HTMLElement): void {
  const router = new Router(createWindowTarget());
  const ctx = createContext(router);
  let current: Screen | null = null;

  const show = (route: Route) => {
    const redirect = redirectFor(route, {
      hasConsent: hasValidConsent(ctx.store.state.profile),
      cameraActive: ctx.runtime.camera.state === 'active',
      hasBaseline: ctx.store.state.baseline !== null,
    });
    if (redirect) {
      router.redirect(redirect);
      return;
    }
    current?.dispose?.();
    if (!CAMERA_ROUTES.has(route.name) && ctx.runtime.camera.state !== 'idle') ctx.runtime.stopCamera();
    current = SCREENS[route.name](ctx, route);
    root.replaceChildren(current.element);
    current.element.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };

  registerSW({ onOfflineReady: () => ctx.store.set({ offlineReady: true }) });

  root.textContent = 'Loading';
  void initialise(ctx).then(() => router.start(show));
}

const root = document.getElementById('root');
if (root) start(root);
