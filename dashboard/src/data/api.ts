import type { SupabaseClient } from '@supabase/supabase-js';
import type { DbCompany, DbEvent, DbProfile, DbTrip, DbTripMinute, Role } from '../../../src/shared/dbTypes';
import { fetchPages, type Paged } from './paging';

const PAGE_SIZE = 1000;
const MAX_TRIPS = 5000;
const MAX_EVENTS = 20_000;
const MAX_MEMBERS = 1000;
const MAX_TRIP_EVENTS = 2000;
/** A trip lasts at most 48 hours, minutes 0 to 2880. */
const MAX_TRIP_MINUTES = 2881;

const TRIP_COLUMNS =
  'id, company_id, driver_id, started_at, ended_at, source, device, distance_km, fatigue_score_max, fatigue_score_avg, alert_count, offline_ms, offline_periods, started_offline, created_at';
const EVENT_COLUMNS = 'id, trip_id, company_id, driver_id, type, level, started_at, duration_ms, metrics, false_alarm, created_at';
const MINUTE_COLUMNS = 'trip_id, minute, at, fatigue, trip_fatigue, perclos, blink_rate, yawns, drowsy_events, face_share';
const PROFILE_COLUMNS = 'id, company_id, role, full_name, driver_code, active, email, created_at';
const COMPANY_COLUMNS = 'id, name, invite_code, active, created_at';

export interface RangeData {
  trips: DbTrip[];
  events: DbEvent[];
  members: DbProfile[];
  /** True when a row cap cut the result short. */
  truncated: boolean;
}

export interface CompanySummary extends DbCompany {
  drivers: number;
  staff: number;
}

export interface TripDetailData {
  trip: DbTrip;
  events: DbEvent[];
  driver: DbProfile | null;
  /** One row per minute. Empty for trips recorded before the minute history existed; null when it could not be read. */
  minutes: DbTripMinute[] | null;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

/**
 * Read access to fleet data. Every query goes through the signed-in user's
 * session, so row level security decides what is returned.
 */
export class FleetApi {
  /**
   * `scope` returns the company the platform owner has selected, or null. Everyone
   * else is limited to their own company by row level security, so null is fine.
   */
  constructor(
    private readonly client: SupabaseClient,
    private readonly scope: () => string | null = () => null,
  ) {}

  async loadRange(since: Date): Promise<RangeData> {
    const iso = since.toISOString();
    const [trips, events, members] = await Promise.all([this.trips(iso), this.events(iso), this.members()]);
    return { trips: trips.rows, events: events.rows, members: members.rows, truncated: trips.truncated || events.truncated || members.truncated };
  }

  async loadTrip(tripId: string): Promise<TripDetailData | null> {
    const { data, error } = await this.client.from('trips').select(TRIP_COLUMNS).eq('id', tripId).maybeSingle<DbTrip>();
    fail(error);
    if (!data) return null;
    const [events, driver, minutes] = await Promise.all([
      this.client
        .from('events')
        .select(EVENT_COLUMNS)
        .eq('trip_id', tripId)
        .order('started_at', { ascending: true })
        .limit(MAX_TRIP_EVENTS)
        .returns<DbEvent[]>(),
      this.client.from('profiles').select(PROFILE_COLUMNS).eq('id', data.driver_id).maybeSingle<DbProfile>(),
      // A failure here must not hide the rest of the trip.
      this.tripMinutes(tripId).catch(() => null),
    ]);
    fail(events.error);
    fail(driver.error);
    return { trip: data, events: events.data ?? [], driver: driver.data, minutes: minutes?.rows ?? null };
  }

  /** Every minute row of a trip, in order. A trip can have more rows than one request returns, so it is paged. */
  tripMinutes(tripId: string): Promise<Paged<DbTripMinute>> {
    return fetchPages(
      async (from, to) => {
        const { data, error } = await this.client
          .from('trip_minutes')
          .select(MINUTE_COLUMNS)
          .eq('trip_id', tripId)
          .order('minute', { ascending: true })
          .range(from, to)
          .returns<DbTripMinute[]>();
        fail(error);
        return data ?? [];
      },
      PAGE_SIZE,
      MAX_TRIP_MINUTES,
    );
  }

  async loadCompany(companyId: string): Promise<DbCompany | null> {
    const { data, error } = await this.client
      .from('companies')
      .select(COMPANY_COLUMNS)
      .eq('id', companyId)
      .maybeSingle<DbCompany>();
    fail(error);
    return data;
  }

  /** Every company with its head count. Only the platform owner can read them all. */
  async loadCompanies(): Promise<CompanySummary[]> {
    const [companies, profiles] = await Promise.all([
      this.client.from('companies').select(COMPANY_COLUMNS).order('name', { ascending: true }).limit(1000).returns<DbCompany[]>(),
      fetchPages(
        async (from, to) => {
          const { data, error } = await this.client.from('profiles').select('company_id, role').range(from, to).returns<{ company_id: string | null; role: Role }[]>();
          fail(error);
          return data ?? [];
        },
        PAGE_SIZE,
        20_000,
      ),
    ]);
    fail(companies.error);
    const counts = new Map<string, { drivers: number; staff: number }>();
    for (const row of profiles.rows) {
      if (!row.company_id) continue;
      const entry = counts.get(row.company_id) ?? { drivers: 0, staff: 0 };
      if (row.role === 'driver') entry.drivers += 1;
      else entry.staff += 1;
      counts.set(row.company_id, entry);
    }
    return (companies.data ?? []).map((company) => ({ ...company, drivers: counts.get(company.id)?.drivers ?? 0, staff: counts.get(company.id)?.staff ?? 0 }));
  }

  /** Creates a company and returns its code. Platform owner only. */
  async createCompany(name: string): Promise<string> {
    const { data, error } = await this.client.rpc('create_company', { company_name: name.trim() });
    fail(error);
    return String(data);
  }

  async setCompanyActive(companyId: string, active: boolean): Promise<void> {
    const { error } = await this.client.from('companies').update({ active }).eq('id', companyId);
    fail(error);
  }

  async loadMembers(): Promise<DbProfile[]> {
    return (await this.members()).rows;
  }

  async setRole(member: string, role: Role): Promise<void> {
    const { error } = await this.client.rpc('set_member_role', { member, new_role: role });
    fail(error);
  }

  private scopeFilter(): Record<string, string> {
    const company = this.scope();
    return company ? { company_id: company } : {};
  }

  private trips(since: string): Promise<Paged<DbTrip>> {
    return fetchPages(
      async (from, to) => {
        const { data, error } = await this.client
          .from('trips')
          .select(TRIP_COLUMNS)
          .match(this.scopeFilter())
          .gte('started_at', since)
          .order('started_at', { ascending: false })
          .range(from, to)
          .returns<DbTrip[]>();
        fail(error);
        return data ?? [];
      },
      PAGE_SIZE,
      MAX_TRIPS,
    );
  }

  private events(since: string): Promise<Paged<DbEvent>> {
    return fetchPages(
      async (from, to) => {
        const { data, error } = await this.client
          .from('events')
          .select(EVENT_COLUMNS)
          .match(this.scopeFilter())
          .gte('started_at', since)
          .order('started_at', { ascending: false })
          .range(from, to)
          .returns<DbEvent[]>();
        fail(error);
        return data ?? [];
      },
      PAGE_SIZE,
      MAX_EVENTS,
    );
  }

  private members(): Promise<Paged<DbProfile>> {
    return fetchPages(
      async (from, to) => {
        const { data, error } = await this.client
          .from('profiles')
          .select(PROFILE_COLUMNS)
          .match(this.scopeFilter())
          .order('full_name', { ascending: true })
          .range(from, to)
          .returns<DbProfile[]>();
        fail(error);
        return data ?? [];
      },
      PAGE_SIZE,
      MAX_MEMBERS,
    );
  }
}
