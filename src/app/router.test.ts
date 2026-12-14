import { describe, expect, it, vi } from 'vitest';
import { formatRoute, parseHash, Router, type HashTarget, type Route } from './router';

class FakeTarget implements HashTarget {
  hash = '';
  private listeners = new Set<() => void>();
  addEventListener(_type: 'hashchange', listener: () => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'hashchange', listener: () => void): void {
    this.listeners.delete(listener);
  }
  replace(hash: string): void {
    this.hash = hash;
  }
  /** Simulates the browser firing hashchange after a hash assignment. */
  fire(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

describe('parseHash', () => {
  it('maps known screens', () => {
    expect(parseHash('#/setup')).toEqual({ name: 'setup' });
    expect(parseHash('#/drive')).toEqual({ name: 'drive' });
    expect(parseHash('#/history')).toEqual({ name: 'history' });
    expect(parseHash('#/live')).toEqual({ name: 'live' });
  });

  it('reads trip ids and decodes them', () => {
    expect(parseHash('#/summary/abc-123')).toEqual({ name: 'summary', param: 'abc-123' });
    expect(parseHash('#/history/a%20b')).toEqual({ name: 'trip', param: 'a b' });
  });

  it('reads the recalibration variants of setup and calibrate', () => {
    expect(parseHash('#/setup/recalibrate')).toEqual({ name: 'setup', param: 'recalibrate' });
    expect(parseHash('#/calibrate/replace')).toEqual({ name: 'calibrate', param: 'replace' });
    expect(formatRoute({ name: 'setup', param: 'recalibrate' })).toBe('#/setup/recalibrate');
    expect(formatRoute({ name: 'calibrate', param: 'replace' })).toBe('#/calibrate/replace');
    expect(parseHash('#/calibrate/other')).toEqual({ name: 'home' });
  });

  it('falls back to home for empty, unknown and malformed paths', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/nope')).toEqual({ name: 'home' });
    expect(parseHash('#/summary')).toEqual({ name: 'home' });
    expect(parseHash('#/setup/extra')).toEqual({ name: 'home' });
  });

  it('ignores a query string', () => {
    expect(parseHash('#/settings?x=1')).toEqual({ name: 'settings' });
  });
});

describe('formatRoute', () => {
  it('round trips every route', () => {
    const routes: Route[] = [
      { name: 'home' },
      { name: 'consent' },
      { name: 'account' },
      { name: 'setup' },
      { name: 'calibrate' },
      { name: 'drive' },
      { name: 'summary', param: 'x y' },
      { name: 'history' },
      { name: 'trip', param: 'id-1' },
      { name: 'settings' },
    ];
    for (const route of routes) expect(parseHash(formatRoute(route))).toEqual(route);
  });
});

describe('Router', () => {
  it('reports the current route on start and on hash changes', () => {
    const target = new FakeTarget();
    target.hash = '#/settings';
    const router = new Router(target);
    const seen: string[] = [];
    router.start((route) => seen.push(route.name));
    router.navigate({ name: 'history' });
    target.fire();
    expect(seen).toEqual(['settings', 'history']);
  });

  it('re-renders when navigating to the route already shown', () => {
    const target = new FakeTarget();
    target.hash = '#/';
    const router = new Router(target);
    const listener = vi.fn();
    router.start(listener);
    router.navigate({ name: 'home' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('redirects without relying on a hashchange event', () => {
    const target = new FakeTarget();
    const router = new Router(target);
    const listener = vi.fn();
    router.start(listener);
    router.redirect({ name: 'consent' });
    expect(target.hash).toBe('#/consent');
    expect(listener).toHaveBeenLastCalledWith({ name: 'consent' });
  });

  it('stops listening', () => {
    const target = new FakeTarget();
    const router = new Router(target);
    const listener = vi.fn();
    router.start(listener);
    router.stop();
    target.fire();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
