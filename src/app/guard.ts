import type { Route } from './router';

export interface GuardState {
  hasConsent: boolean;
  cameraActive: boolean;
  hasBaseline: boolean;
}

/** Returns the route to show instead when the requested one is not allowed yet, or null. */
export function redirectFor(route: Route, state: GuardState): Route | null {
  if (route.name !== 'consent' && !state.hasConsent) return { name: 'consent' };
  if ((route.name === 'calibrate' || route.name === 'drive') && !state.cameraActive) return { name: 'setup' };
  if (route.name === 'drive' && !state.hasBaseline) return { name: 'calibrate' };
  return null;
}
