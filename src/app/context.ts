import { Alarm } from '../alerts/alarm';
import { Flash } from '../alerts/flash';
import { Haptics } from '../alerts/haptics';
import { Voice } from '../alerts/voice';
import { createOutboxStorage } from '../storage/outboxStore';
import { clearBaseline, loadProfile, lookupBaseline, loadSettings, saveBaseline, saveProfile, saveSettings } from '../storage/settings';
import type { AppSettings, LocalProfile } from '../storage/db';
import { DRIVER_SESSION_MESSAGE, driverSessionProblem } from '../sync/access';
import { AuthService } from '../sync/auth';
import { Outbox } from '../sync/outbox';
import { createSupabaseSink } from '../sync/remote';
import { getSupabase } from '../sync/supabase';
import type { Baseline } from '../detection/types';
import { closeOpenTrips } from '../storage/trips';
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
  storeBaseline(baseline: Baseline): Promise<void>;
  /** Forgets the calibration so the next trip recalibrates. */
  resetBaseline(): Promise<void>;
  /** Signs out and discards rows still waiting to be sent. */
  signOut(): Promise<void>;
  /** Re-reads everything from IndexedDB, for example after local data was deleted. */
  reload(): Promise<void>;
  /** True when finished trips should be queued for synchronisation. */
  syncEnabled(): boolean;
}

export function createContext(router: Router): AppContext {
  const store = new Store<AppState>({ ...INITIAL_STATE, online: navigator.onLine });
  const auth = new AuthService();
  const client = getSupabase();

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
    if (account.userId !== null) knownUser = account.userId;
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
    async updateProfile(patch) {
      store.set({ profile: await saveProfile(patch) });
    },
    async storeBaseline(baseline) {
      await saveBaseline(baseline);
      store.set({ baseline: (await lookupBaseline()).baseline, baselineOutdated: false });
    },
    async signOut() {
      await outbox?.clear();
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
  };
  return ctx;
}

/** Loads persisted state and restores the account session. */
export async function initialise(ctx: AppContext): Promise<void> {
  const abandoned = await closeOpenTrips();
  await ctx.reload();
  await ctx.auth.init();
  if (ctx.outbox && ctx.syncEnabled()) {
    for (const trip of abandoned) await ctx.outbox.enqueueTrip(trip.id);
  }
  void ctx.outbox?.flush();
}
