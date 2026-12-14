import type { DashContext } from '../context';
import { OFFLINE_WINDOW_DAYS } from '../analytics/offline';
import type { LoadedRange } from './fleetData';

export interface RangeWithWindow {
  /** Data for the range the user picked. */
  data: LoadedRange;
  /** Data covering at least the last 30 days, for the "Often offline" badge. It is the same object when the range is long enough. */
  window: LoadedRange;
}

/** Loads the selected range, and the last 30 days too when the range is shorter. */
export async function loadWithOfflineWindow(ctx: DashContext, days: number): Promise<RangeWithWindow> {
  const [data, window] = await Promise.all([ctx.data.get(days), days >= OFFLINE_WINDOW_DAYS ? ctx.data.get(days) : ctx.data.get(OFFLINE_WINDOW_DAYS)]);
  return { data, window };
}
