export type RouteName = 'overview' | 'drivers' | 'driver' | 'trip' | 'team';

export interface DashRoute {
  name: RouteName;
  param: string | null;
}

/** Parses a location hash such as "#/drivers/abc". Unknown paths fall back to the overview. */
export function parseRoute(hash: string): DashRoute {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeSafe);
  const [first, second] = parts;
  if (first === 'drivers') return second ? { name: 'driver', param: second } : { name: 'drivers', param: null };
  if (first === 'trips' && second) return { name: 'trip', param: second };
  if (first === 'team') return { name: 'team', param: null };
  return { name: 'overview', param: null };
}

export function hrefFor(route: DashRoute): string {
  switch (route.name) {
    case 'drivers':
      return '#/drivers';
    case 'driver':
      return `#/drivers/${encodeURIComponent(route.param ?? '')}`;
    case 'trip':
      return `#/trips/${encodeURIComponent(route.param ?? '')}`;
    case 'team':
      return '#/team';
    default:
      return '#/';
  }
}

function decodeSafe(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
