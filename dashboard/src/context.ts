import type { AccessLevel } from '../../src/sync/access';
import { isStaff } from '../../src/sync/access';
import type { AdminApi } from '../../src/sync/adminApi';
import type { AlertSettingsApi } from '../../src/sync/alertSettings';
import type { AuthService } from '../../src/sync/auth';
import type { CompanySummary, FleetApi } from './data/api';
import type { FleetData, RangeDays } from './data/fleetData';
import type { LiveSource } from './data/liveFeed';
import type { PictureSource } from './data/livePictures';
import type { DashRoute } from './router';

/** Company the viewer is working in. For the platform owner it is chosen in the header. */
export interface Scope {
  /** Selected company id, or null when the owner has not chosen one. */
  companyId(): string | null;
  /** Known companies. Only filled for the platform owner. */
  companies(): CompanySummary[];
  select(companyId: string | null): void;
  /** Re-reads the company list, for example after creating one. */
  reload(): Promise<void>;
}

/** Services shared by every dashboard view. */
export interface DashContext {
  auth: AuthService;
  api: FleetApi;
  admin: AdminApi;
  alertSettings: AlertSettingsApi;
  data: FleetData;
  /** A source of live status rows for the company in scope. Each call returns a new one. */
  liveSource(): LiveSource;
  /** A source of the latest live pictures for the company in scope. Each call returns a new one. */
  livePictureSource(): PictureSource;
  scope: Scope;
  access(): AccessLevel;
  /** Selected reporting range in days. */
  range: { get(): RangeDays; set(days: RangeDays): void };
  navigate(route: DashRoute): void;
}

export interface View {
  element: HTMLElement;
  dispose?: () => void;
}

export type ViewFactory = (ctx: DashContext, route: DashRoute) => View;

/** Owners, employers and managers may see a whole company. Drivers see only their own data. */
export function canSeeFleet(level: AccessLevel): boolean {
  return isStaff(level);
}
