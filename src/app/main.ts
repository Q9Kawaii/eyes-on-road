import { registerSW } from 'virtual:pwa-register';
import '../styles/base.css';
import '../styles/app.css';
import '../styles/monitor.css';
import { accountScreen } from '../ui/account';
import { createBottomBar } from '../ui/bottomNav';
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
import { startInstallTracking } from '../platform/install';
import { appUpdater } from '../platform/updater';
import { holdScreenAwake } from '../platform/wakeLock';
import { getDb, onDbBlocked } from '../storage/db';
import { hasValidConsent } from '../storage/settings';
import { isDriverSession } from '../sync/access';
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

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

const CAMERA_ROUTES: ReadonlySet<RouteName> = new Set(['setup', 'calibrate', 'drive', 'live']);
/** Camera screens outside a trip keep the screen on too. The drive screen does it through its trip session. */
const AWAKE_ROUTES: ReadonlySet<RouteName> = new Set(['setup', 'calibrate', 'live']);

/** Tells the driver to close another open copy of the app that is holding up an update of the local data. */
function watchBlockedUpgrade(): void {
  const notice = document.createElement('p');
  notice.className = 'notice notice-warn';
  notice.setAttribute('role', 'alert');
  notice.textContent = 'The app is updating its stored data. Close any other open tab or window of this app to continue.';
  onDbBlocked(() => document.body.prepend(notice));
  void getDb().then(() => notice.remove(), () => undefined);
}

function start(root: HTMLElement): void {
  watchBlockedUpgrade();
  const router = new Router(createWindowTarget());
  const ctx = createContext(router);
  const bottomBar = createBottomBar(ctx);
  document.body.append(bottomBar.element);
  let current: Screen | null = null;
  let currentRoute: RouteName | null = null;
  let updatePending = false;
  let releaseAwake: (() => void) | null = null;
  let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

  // A new version is applied only away from camera screens, so an update never
  // reloads the page in the middle of a trip or a live demonstration.
  const applyUpdateIfSafe = () => {
    if (!updatePending || !applyUpdate) return;
    if (currentRoute !== null && CAMERA_ROUTES.has(currentRoute)) return;
    updatePending = false;
    void applyUpdate(true);
  };

  const show = (route: Route) => {
    const redirect = redirectFor(route, {
      signedIn: isDriverSession(ctx.store.state.account),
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
    currentRoute = route.name;
    releaseAwake?.();
    releaseAwake = AWAKE_ROUTES.has(route.name) ? holdScreenAwake() : null;
    bottomBar.update(route.name);
    applyUpdateIfSafe();
    current = SCREENS[route.name](ctx, route);
    root.replaceChildren(current.element);
    current.element.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };

  applyUpdate = registerSW({
    onOfflineReady: () => ctx.store.set({ offlineReady: true }),
    onNeedRefresh: () => {
      appUpdater.markNeedRefresh();
      updatePending = true;
      applyUpdateIfSafe();
    },
    onRegisteredSW: (_url, registration) => {
      appUpdater.setRegistration(registration);
      if (!registration) return;
      const check = () => void registration.update().catch(() => undefined);
      setInterval(check, UPDATE_CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });

  appUpdater.setApply(applyUpdate);

  // Signing in or out, or losing the right to use the app, moves the driver to the matching screen at once.
  ctx.store.subscribe((state, previous) => {
    if (isDriverSession(state.account) !== isDriverSession(previous.account)) show(router.current);
  });

  root.textContent = 'Loading';
  void initialise(ctx).then(() => router.start(show));
}

// The install prompt event fires once and early, so listen before any screen exists.
startInstallTracking();

const root = document.getElementById('root');
if (root) start(root);
