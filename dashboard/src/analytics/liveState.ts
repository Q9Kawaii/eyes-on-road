import type { LiveState } from '../../../src/shared/liveStatus';
import { formatClockShort } from './eventReading';

export const STATE_TEXT: Record<LiveState, string> = {
  driving: 'Driving',
  calibrating: 'Calibrating',
  paused: 'Paused',
  background: 'App in background',
  closed: 'App closed',
  ended: 'Ended',
};

export interface StateSince {
  state: LiveState;
  /** ISO time the state was first seen in this session of the page, or the row's update time. */
  since: string;
}

/**
 * Remembers since when a driver has been in the same state. The first row seen gives the time; later rows in
 * the same state keep it, so a phone that keeps writing while hidden does not reset the clock.
 */
export function trackSince(previous: StateSince | undefined, state: LiveState, updatedAt: string): StateSince {
  return previous && previous.state === state ? previous : { state, since: updatedAt };
}

/** True for states where the phone is not showing the app, so the readouts are not current. */
export function isAway(state: LiveState): boolean {
  return state === 'background' || state === 'closed';
}

/** "Driving", or "App in background since 09:31" for the away states. */
export function stateLine(state: LiveState, since: string | null, timeZone?: string): string {
  const clock = since ? formatClockShort(since, timeZone) : '';
  return isAway(state) && clock ? `${STATE_TEXT[state]} since ${clock}` : STATE_TEXT[state];
}

/** Text for a session that is no longer live. A hidden or closed app keeps its reason instead of "Lost contact". */
export function recentLine(state: LiveState, since: string | null, timeZone?: string): string {
  if (state === 'ended') return 'Ended';
  return isAway(state) ? stateLine(state, since, timeZone) : 'Lost contact';
}
