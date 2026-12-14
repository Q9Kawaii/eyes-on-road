import type { Route } from './router';

export interface GuardState {
  /** An active driver session with a company. Required for every screen but the sign-in screen. */
  signedIn: boolean;
  hasConsent: boolean;
  cameraActive: boolean;
  hasBaseline: boolean;
}

/**
 * Returns the route to show instead when the requested one is not allowed yet, or null.
 * Order: sign in first, then consent, then the camera and calibration steps of a trip.
 */
export function redirectFor(route: Route, state: GuardState): Route | null {
  if (!state.signedIn) return route.name === 'account' ? null : { name: 'account' };
  // The account route is the sign-in screen, so there is nothing to show once signed in.
  if (route.name === 'account') return { name: 'home' };
  if (route.name !== 'consent' && !state.hasConsent) return { name: 'consent' };
  if ((route.name === 'calibrate' || route.name === 'drive') && !state.cameraActive) return { name: 'setup' };
  if (route.name === 'drive' && !state.hasBaseline) return { name: 'calibrate' };
  return null;
}
