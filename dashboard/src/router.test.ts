import { describe, expect, it } from 'vitest';
import { hrefFor, parseRoute } from './router';

describe('parseRoute', () => {
  it('maps hashes to routes', () => {
    expect(parseRoute('')).toEqual({ name: 'overview', param: null });
    expect(parseRoute('#/drivers')).toEqual({ name: 'drivers', param: null });
    expect(parseRoute('#/drivers/abc')).toEqual({ name: 'driver', param: 'abc' });
    expect(parseRoute('#/trips/t%201')).toEqual({ name: 'trip', param: 't 1' });
    expect(parseRoute('#/live')).toEqual({ name: 'live', param: null });
    expect(parseRoute('#/live/abc')).toEqual({ name: 'liveDriver', param: 'abc' });
    expect(parseRoute('#/team')).toEqual({ name: 'team', param: null });
    expect(parseRoute('#/accounts')).toEqual({ name: 'accounts', param: null });
    expect(parseRoute('#/companies')).toEqual({ name: 'companies', param: null });
  });

  it('falls back to the overview for unknown or incomplete paths', () => {
    expect(parseRoute('#/nope')).toEqual({ name: 'overview', param: null });
    expect(parseRoute('#/trips')).toEqual({ name: 'overview', param: null });
    expect(parseRoute('#/drivers/%E0%A4%A')).toEqual({ name: 'driver', param: '%E0%A4%A' });
  });

  it('builds hashes that parse back to the same route', () => {
    for (const route of [
      { name: 'driver', param: 'a b' },
      { name: 'trip', param: 'x/y' },
      { name: 'live', param: null },
      { name: 'liveDriver', param: 'a/b' },
      { name: 'team', param: null },
      { name: 'accounts', param: null },
      { name: 'companies', param: null },
    ] as const) {
      expect(parseRoute(hrefFor(route))).toEqual(route);
    }
  });
});
