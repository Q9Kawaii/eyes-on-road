import type { AppSettings, LocalProfile, StoredBaseline } from '../storage/db';
import { DEFAULT_SETTINGS, EMPTY_PROFILE } from '../storage/settings';
import { SIGNED_OUT, type AccountState } from '../sync/auth';

export interface AppState {
  /** False until settings and profile have been read from IndexedDB. */
  loaded: boolean;
  settings: AppSettings;
  profile: LocalProfile;
  baseline: StoredBaseline | null;
  /** True when the stored calibration is from an older version and was discarded. */
  baselineOutdated: boolean;
  account: AccountState;
  /** Why the last account was turned away from the driver app, shown on the sign-in screen. */
  signInNotice: string | null;
  online: boolean;
  /** Rows waiting to be synchronised. */
  pendingSync: number;
  /** True once the service worker has cached the app shell and models. */
  offlineReady: boolean;
}

export const INITIAL_STATE: AppState = {
  loaded: false,
  settings: DEFAULT_SETTINGS,
  profile: EMPTY_PROFILE,
  baseline: null,
  baselineOutdated: false,
  account: SIGNED_OUT,
  signInNotice: null,
  online: true,
  pendingSync: 0,
  offlineReady: false,
};

type Listener<T> = (state: T, previous: T) => void;

/** Small observable state container. */
export class Store<T extends object> {
  private current: T;
  private readonly listeners = new Set<Listener<T>>();

  constructor(initial: T) {
    this.current = initial;
  }

  get state(): T {
    return this.current;
  }

  set(patch: Partial<T>): void {
    const previous = this.current;
    this.current = { ...previous, ...patch };
    for (const listener of [...this.listeners]) listener(this.current, previous);
  }

  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
