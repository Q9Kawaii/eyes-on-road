import { Alarm } from '../alerts/alarm';
import { Flash } from '../alerts/flash';
import { Haptics } from '../alerts/haptics';
import { Voice } from '../alerts/voice';
import { createOutboxStorage } from '../storage/outboxStore';
import { clearBaseline, loadProfile, lookupBaseline, loadSettings, saveBaseline, saveProfile, saveSettings } from '../storage/settings';
import type { AppSettings, LocalProfile, TripRecord } from '../storage/db';
import type { DetectionEvent } from '../detection/types';
import { AlertSettingsApi } from '../sync/alertSettings';
import { DRIVER_SESSION_MESSAGE, driverSessionProblem, isDriverSession } from '../sync/access';
import { AuthService } from '../sync/auth';
import { Outbox } from '../sync/outbox';
import { createSupabaseSink } from '../sync/remote';
import { createLiveStatusSink } from '../sync/liveStatusSink';
import { createKeepaliveWriter } from '../sync/keepalive';
import { createLivePictureSink } from '../sync/livePictureSink';
import type { LivePictureSink } from './livePictures';
import type { LivePushConfig } from './livePublisher';
import { getSupabase } from '../sync/supabase';
import type { Baseline } from '../detection/types';
import { closeOpenTrips, saveEvent, saveTrip } from '../storage/trips';
import { appClosedEvent, countAppClosed } from './closedTrips';
import type { Route, Router } from './router';
import { VisionRuntime } from './runtime';
import { INITIAL_STATE, Store, type AppState } from './store';

/** Shared services handed to every screen. */
export interface AppContext {
  store: Store<AppState>;
  router: Router;
  runtime: VisionRuntime;
  auth: AuthService;
  /** Null when the build has no backend configuration. */
  outbox: Outbox | null;
  alarm: Alarm;
  voice: Voice;
  haptics: Haptics;
  flash: Flash;
  navigate(route: Route): void;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;
  updateProfile(patch: Partial<LocalProfile>): Promise<void>;
  /**
   * Fetches the alert settings an employer set for this driver and caches them in the app settings.
   * Offline or on failure the cached values stay in use. Never rejects and never waits longer than a few seconds.
   */
  refreshAlertSettings(): Promise<void>;
  storeBaseline(baseline: Baseline): Promise<void>;
  /** Forgets the calibration so the next trip recalibrates. */
  resetBaseline(): Promise<void>;
  /** Signs out and discards rows still waiting to be sent. */
  signOut(): Promise<void>;
  /** Re-reads everything from IndexedDB, for example after local data was deleted. */
  reload(): Promise<void>;
  /** True when finished trips should be queued for synchronisation. */
  syncEnabled(): boolean;
  /** Where a session publishes its live status, or null without a backend or a signed in driver. */
  livePush(): LivePushConfig | null;
  /** Where a trip sends live pictures (when the employer allows it), or null without a backend or a signed in driver. */
  livePictures(): LivePictureConfig | null;
}

export interface LivePictureConfig {
  sink: LivePictureSink;
  identity: () => { driverId: string; companyId: string } | null;
}

const ALERT_SETTINGS_TIMEOUT_MS = 3000;

/** Resolves when the promise does or after `ms`, whichever comes first. */
function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void promise.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export function createContext(router: Router): AppContext {
  const store = new Store<AppState>({ ...INITIAL_STATE, online: navigator.onLine });
  const auth = new AuthService();
  const client = getSupabase();
  // Follows the access token so a hiding page can still write its live status.
  const keepalive = client ? createKeepaliveWriter(client) : null;

  const outbox = client
    ? new Outbox({
        storage: createOutboxStorage(),
        sink: createSupabaseSink(client),
        context: () => {
          const { userId, companyId } = auth.state;
          return userId && companyId ? { userId, companyId } : null;
        },
        isOnline: () => navigator.onLine,
        onPending: (pendingSync) => store.set({ pendingSync }),
      })
    : null;

  const alertApi = new AlertSettingsApi(client);
  let refreshing: Promise<void> | null = null;
  const refreshAlertSettings = (): Promise<void> => {
    const { userId } = auth.state;
    if (!userId || !isDriverSession(auth.state) || !navigator.onLine) return Promise.resolve();
    refreshing ??= withTimeout(
      alertApi
        .load(userId)
        .then(async ({ settings }) => {
          // The employer's values replace the cached ones only when they were read successfully.
          if (isDriverSession(auth.state) && auth.state.userId === userId) store.set({ settings: await saveSettings(settings) });
        })
        .catch(() => undefined),
      ALERT_SETTINGS_TIMEOUT_MS,
    ).finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  let knownUser: string | null = null;
  auth.on('change', (account) => {
    store.set({ account });
    // The driver app is for active driver accounts only. Anything else is signed out with a reason.
    const problem = driverSessionProblem(account);
    if (problem && problem !== 'unverified') {
      store.set({ signInNotice: DRIVER_SESSION_MESSAGE[problem] });
      void auth.signOut();
      return;
    }
    // Rows are attributed to whoever is signed in when they are sent, so a queue
    // must never be handed to a different account.
    if (account.userId !== null && knownUser !== null && account.userId !== knownUser) void outbox?.clear();
    const signedInNow = account.userId !== null && account.userId !== knownUser;
    if (account.userId !== null) knownUser = account.userId;
    if (signedInNow && isDriverSession(account)) void refreshAlertSettings();
    void outbox?.flush();
  });
  window.addEventListener('online', () => {
    store.set({ online: true });
    void outbox?.flush();
  });
  window.addEventListener('offline', () => store.set({ online: false }));

  const ctx: AppContext = {
    store,
    router,
    runtime: new VisionRuntime(),
    auth,
    outbox,
    alarm: new Alarm(),
    voice: new Voice(),
    haptics: new Haptics(),
    flash: new Flash(),
    navigate: (route) => router.navigate(route),
    async updateSettings(patch) {
      store.set({ settings: await saveSettings(patch) });
    },
    refreshAlertSettings,
    async updateProfile(patch) {
      store.set({ profile: await saveProfile(patch) });
    },
    async storeBaseline(baseline) {
      await saveBaseline(baseline);
      store.set({ baseline: (await lookupBaseline()).baseline, baselineOutdated: false });
    },
    async signOut() {
      // A picture still stored for this driver goes before the session does. Best effort and never held up for long.
      const { userId } = auth.state;
      if (client && userId && navigator.onLine) {
        await withTimeout(createLivePictureSink(client).remove(userId).then(() => undefined), ALERT_SETTINGS_TIMEOUT_MS);
      }
      await outbox?.clear();
      // The next driver on this phone must not inherit the setting.
      store.set({ settings: await saveSettings({ livePictures: false }) });
      await auth.signOut();
    },
    async resetBaseline() {
      await clearBaseline();
      store.set({ baseline: null, baselineOutdated: false });
    },
    async reload() {
      const [settings, profile, lookup] = await Promise.all([loadSettings(), loadProfile(), lookupBaseline()]);
      store.set({ settings, profile, baseline: lookup.baseline, baselineOutdated: lookup.outdated, loaded: true });
    },
    syncEnabled: () => outbox !== null && store.state.account.signedIn,
    livePush: () => {
      if (!client || !isDriverSession(auth.state)) return null;
      return {
        sink: createLiveStatusSink(client, keepalive),
        identity: () => {
          const { userId, companyId } = auth.state;
          return userId && companyId && isDriverSession(auth.state) ? { driverId: userId, companyId } : null;
        },
      };
    },
    livePictures: () => {
      if (!client || !isDriverSession(auth.state)) return null;
      return {
        sink: createLivePictureSink(client, keepalive),
        identity: () => {
          const { userId, companyId } = auth.state;
          return userId && companyId && isDriverSession(auth.state) ? { driverId: userId, companyId } : null;
        },
      };
    },
  };
  return ctx;
}

/**
 * A trip found open at the start means the app was closed or killed during it. Each gets an APP_CLOSED event at its
 * last heartbeat, stored with the trip so it is queued for synchronisation like any other event.
 */
async function recordClosedTrips(closed: readonly TripRecord[]): Promise<{ trip: TripRecord; event: DetectionEvent | null }[]> {
  const out: { trip: TripRecord; event: DetectionEvent | null }[] = [];
  for (const trip of closed) {
    try {
      const event = appClosedEvent(trip);
      const counted = countAppClosed(trip);
      await saveEvent(event);
      await saveTrip(counted);
      out.push({ trip: counted, event });
    } catch {
      out.push({ trip, event: null });
    }
  }
  return out;
}

/** Loads persisted state and restores the account session. */
export async function initialise(ctx: AppContext): Promise<void> {
  const abandoned = await recordClosedTrips(await closeOpenTrips());
  await ctx.reload();
  await ctx.auth.init();
  await ctx.refreshAlertSettings();
  if (ctx.outbox && ctx.syncEnabled()) {
    for (const { trip, event } of abandoned) {
      await ctx.outbox.enqueueTrip(trip.id);
      if (event) await ctx.outbox.enqueueEvent(event);
      await ctx.outbox.enqueueMinutes(trip.id);
    }
  }
  void ctx.outbox?.flush();
}
