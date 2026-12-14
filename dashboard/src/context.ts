import type { AuthService } from '../../src/sync/auth';
import type { FleetApi } from './data/api';
import type { FleetData, RangeDays } from './data/fleetData';
import type { DashRoute } from './router';

/** Services shared by every dashboard view. */
export interface DashContext {
  auth: AuthService;
  api: FleetApi;
  data: FleetData;
  /** Selected reporting range in days. */
  range: { get(): RangeDays; set(days: RangeDays): void };
  navigate(route: DashRoute): void;
}

export interface View {
  element: HTMLElement;
  dispose?: () => void;
}

export type ViewFactory = (ctx: DashContext, route: DashRoute) => View;

/** Managers and administrators may see the whole company. Drivers see only their own data. */
export function canSeeFleet(role: string | null): boolean {
  return role === 'admin' || role === 'manager';
}
