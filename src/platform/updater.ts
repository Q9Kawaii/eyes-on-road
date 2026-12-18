/** Result of looking for a new version. */
export type UpdateStatus = 'latest' | 'available' | 'unavailable' | 'error';

/** The part of ServiceWorkerRegistration the updater relies on. */
export interface RegistrationLike {
  readonly waiting: unknown;
  readonly installing: (EventTarget & { state: string }) | null;
  update(): Promise<unknown>;
}

export interface UpdaterDeps {
  /** How long a worker that is installing is waited for. */
  installWaitMs?: number;
}

/** The worker found by a check may still be installing; wait until it is installed or gone. */
export function waitForInstall(registration: RegistrationLike, timeoutMs: number): Promise<void> {
  const worker = registration.installing;
  if (!worker || worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', onChange);
      resolve();
    };
    const onChange = () => {
      if (worker.state !== 'installing') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    worker.addEventListener('statechange', onChange);
  });
}

/**
 * Manual update support on top of the service worker the build registers. The automatic path (a prompt for a new
 * version that is applied away from camera screens) is unchanged; this adds a button for when it fails.
 */
export class AppUpdater {
  private registration: RegistrationLike | null = null;
  private apply: ((reload?: boolean) => Promise<void>) | null = null;
  private needRefresh = false;
  private tripActive = false;

  constructor(private readonly deps: UpdaterDeps = {}) {}

  setRegistration(registration: RegistrationLike | undefined): void {
    this.registration = registration ?? null;
  }

  /** The function that activates the waiting worker and reloads, as returned by the registration helper. */
  setApply(apply: (reload?: boolean) => Promise<void>): void {
    this.apply = apply;
  }

  /** The registration helper reported a waiting version. */
  markNeedRefresh(): void {
    this.needRefresh = true;
  }

  /** A trip is running: updating would reload the page in the middle of it. */
  setTripActive(active: boolean): void {
    this.tripActive = active;
  }

  get blocked(): boolean {
    return this.tripActive;
  }

  get hasUpdate(): boolean {
    return this.needRefresh || this.registration?.waiting != null;
  }

  async check(): Promise<UpdateStatus> {
    const registration = this.registration;
    if (!registration) return 'unavailable';
    try {
      await registration.update();
      await waitForInstall(registration, this.deps.installWaitMs ?? 8000);
      return this.hasUpdate ? 'available' : 'latest';
    } catch {
      return this.hasUpdate ? 'available' : 'error';
    }
  }

  /** Applies the waiting version and reloads. Refused during a trip. Returns false when nothing was done. */
  async applyNow(): Promise<boolean> {
    if (this.tripActive || !this.apply || !this.hasUpdate) return false;
    this.needRefresh = false;
    await this.apply(true);
    return true;
  }
}

export interface RepairDeps {
  registrations(): Promise<readonly { unregister(): Promise<boolean> }[]>;
  cacheKeys(): Promise<readonly string[]>;
  deleteCache(key: string): Promise<boolean>;
  reload(): void;
}

/**
 * Removes the service worker and every cached file, then reloads, so the next load fetches everything fresh.
 * IndexedDB (trips, settings) and the sign-in session live elsewhere and are not touched.
 */
export async function repairAndReload(deps: RepairDeps): Promise<void> {
  try {
    for (const registration of await deps.registrations()) await registration.unregister();
  } catch {
    // A failing step must not stop the others.
  }
  try {
    for (const key of await deps.cacheKeys()) await deps.deleteCache(key);
  } catch {
    // Same here.
  }
  deps.reload();
}

export function browserRepairDeps(): RepairDeps {
  return {
    registrations: async () => (typeof navigator !== 'undefined' && navigator.serviceWorker ? [...(await navigator.serviceWorker.getRegistrations())] : []),
    cacheKeys: async () => (typeof caches === 'undefined' ? [] : caches.keys()),
    deleteCache: (key) => caches.delete(key),
    reload: () => location.reload(),
  };
}

/** The updater the app shares. */
export const appUpdater = new AppUpdater();
