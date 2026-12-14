import type { SupabaseClient } from '@supabase/supabase-js';
import type { DbCompany, DbEvent, DbProfile, DbTrip, Role } from '../../../src/shared/dbTypes';
import { fetchPages, type Paged } from './paging';

const PAGE_SIZE = 1000;
const MAX_TRIPS = 5000;
const MAX_EVENTS = 20_000;
const MAX_MEMBERS = 1000;
const MAX_TRIP_EVENTS = 2000;

const TRIP_COLUMNS =
  'id, company_id, driver_id, started_at, ended_at, source, device, distance_km, fatigue_score_max, fatigue_score_avg, alert_count, created_at';
const EVENT_COLUMNS = 'id, trip_id, company_id, driver_id, type, level, started_at, duration_ms, metrics, false_alarm, created_at';
const PROFILE_COLUMNS = 'id, company_id, role, full_name, created_at';

export interface RangeData {
  trips: DbTrip[];
  events: DbEvent[];
  members: DbProfile[];
  /** True when a row cap cut the result short. */
  truncated: boolean;
}

export interface TripDetailData {
  trip: DbTrip;
  events: DbEvent[];
  driver: DbProfile | null;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

/**
 * Read access to fleet data. Every query goes through the signed-in user's
 * session, so row level security decides what is returned.
 */
export class FleetApi {
  constructor(private readonly client: SupabaseClient) {}

  async loadRange(since: Date): Promise<RangeData> {
    const iso = since.toISOString();
    const [trips, events, members] = await Promise.all([this.trips(iso), this.events(iso), this.members()]);
    return { trips: trips.rows, events: events.rows, members: members.rows, truncated: trips.truncated || events.truncated || members.truncated };
  }

  async loadTrip(tripId: string): Promise<TripDetailData | null> {
    const { data, error } = await this.client.from('trips').select(TRIP_COLUMNS).eq('id', tripId).maybeSingle<DbTrip>();
    fail(error);
    if (!data) return null;
    const [events, driver] = await Promise.all([
      this.client
        .from('events')
        .select(EVENT_COLUMNS)
        .eq('trip_id', tripId)
        .order('started_at', { ascending: true })
        .limit(MAX_TRIP_EVENTS)
        .returns<DbEvent[]>(),
      this.client.from('profiles').select(PROFILE_COLUMNS).eq('id', data.driver_id).maybeSingle<DbProfile>(),
    ]);
    fail(events.error);
    fail(driver.error);
    return { trip: data, events: events.data ?? [], driver: driver.data };
  }

  async loadCompany(companyId: string): Promise<DbCompany | null> {
    const { data, error } = await this.client
      .from('companies')
      .select('id, name, invite_code, created_at')
      .eq('id', companyId)
      .maybeSingle<DbCompany>();
    fail(error);
    return data;
  }

  async loadMembers(): Promise<DbProfile[]> {
    return (await this.members()).rows;
  }

  async setRole(member: string, role: Exclude<Role, 'admin'>): Promise<void> {
    const { error } = await this.client.rpc('set_member_role', { member, new_role: role });
    fail(error);
  }

  private trips(since: string): Promise<Paged<DbTrip>> {
    return fetchPages(
      async (from, to) => {
        const { data, error } = await this.client
          .from('trips')
          .select(TRIP_COLUMNS)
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
