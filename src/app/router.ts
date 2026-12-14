export type RouteName =
  | 'home'
  | 'consent'
  | 'account'
  | 'setup'
  | 'calibrate'
  | 'drive'
  | 'summary'
  | 'history'
  | 'live'
  | 'trip'
  | 'settings';

export interface Route {
  name: RouteName;
  /**
   * Trip id for the summary and trip detail screens. "recalibrate" on setup and "replace" on calibrate
   * mean the driver asked to redo the calibration, so an existing one is replaced and a trip is not started.
   */
  param?: string;
}

const SIMPLE: ReadonlySet<string> = new Set(['consent', 'account', 'setup', 'calibrate', 'drive', 'history', 'live', 'settings']);

export const HOME: Route = { name: 'home' };

/** Parses a location hash such as "#/summary/abc". Unknown paths fall back to home. */
export function parseHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const [first, second] = path.split('/');
  if (!first) return HOME;
  if (first === 'summary' && second) return { name: 'summary', param: decodeURIComponent(second) };
  if (first === 'history' && second) return { name: 'trip', param: decodeURIComponent(second) };
  if (first === 'setup' && second === 'recalibrate') return { name: 'setup', param: 'recalibrate' };
  if (first === 'calibrate' && second === 'replace') return { name: 'calibrate', param: 'replace' };
  if (SIMPLE.has(first) && !second) return { name: first as RouteName };
  return HOME;
}

export function formatRoute(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'summary':
      return `#/summary/${encodeURIComponent(route.param ?? '')}`;
    case 'setup':
    case 'calibrate':
      return route.param ? `#/${route.name}/${route.param}` : `#/${route.name}`;
    case 'trip':
      return `#/history/${encodeURIComponent(route.param ?? '')}`;
    default:
      return `#/${route.name}`;
  }
}

/** The part of window the router needs, so it can be tested without a browser. */
export interface HashTarget {
  hash: string;
  addEventListener(type: 'hashchange', listener: () => void): void;
  removeEventListener(type: 'hashchange', listener: () => void): void;
  /** Replaces the current history entry. */
  replace?(hash: string): void;
}

export class Router {
  private listener: ((route: Route) => void) | null = null;

  constructor(private readonly target: HashTarget) {}

  get current(): Route {
    return parseHash(this.target.hash);
  }

  /** Starts listening and reports the current route immediately. */
  start(listener: (route: Route) => void): void {
    this.listener = listener;
    this.target.addEventListener('hashchange', this.onChange);
    listener(this.current);
  }

  stop(): void {
    this.target.removeEventListener('hashchange', this.onChange);
    this.listener = null;
  }

  navigate(route: Route): void {
    const hash = formatRoute(route);
    if (this.target.hash === hash) this.listener?.(route);
    else this.target.hash = hash;
  }

  /** Navigates without adding a history entry, for redirects. */
  redirect(route: Route): void {
    const hash = formatRoute(route);
    if (this.target.replace) this.target.replace(hash);
    else this.target.hash = hash;
    this.listener?.(route);
  }

  private readonly onChange = (): void => {
    this.listener?.(this.current);
  };
}

export function createWindowTarget(win: Window = window): HashTarget {
  return {
    get hash() {
      return win.location.hash;
    },
    set hash(value: string) {
      win.location.hash = value;
    },
    addEventListener: (type, listener) => win.addEventListener(type, listener),
    removeEventListener: (type, listener) => win.removeEventListener(type, listener),
    replace: (hash) => win.location.replace(hash),
  };
}
