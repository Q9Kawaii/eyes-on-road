import type { DetectionEventType } from '../../../src/detection/types';
import type { DbEvent, DbProfile, DbTrip } from '../../../src/shared/dbTypes';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A single trip is never credited with more than a day, which guards against bad clocks. */
const MAX_TRIP_MS = DAY_MS;

/**
 * An alert is an event that raised a warning (level 1 or higher) and was not
 * reported by the driver as a false alarm. Level 0 events are informational.
 */
export function isAlert(event: DbEvent): boolean {
  return event.type !== 'OFFLINE' && event.level >= 1 && !event.false_alarm;
}

/** Driving time of a finished trip in hours. Trips without an end time contribute nothing. */
export function tripHours(trip: DbTrip): number {
  if (!trip.ended_at) return 0;
  const span = new Date(trip.ended_at).getTime() - new Date(trip.started_at).getTime();
  if (!Number.isFinite(span) || span <= 0) return 0;
  return Math.min(span, MAX_TRIP_MS) / HOUR_MS;
}

export function perHour(count: number, hours: number): number {
  return hours > 0 ? count / hours : 0;
}

export interface Kpis {
  activeDrivers: number;
  trips: number;
  hours: number;
  alerts: number;
  alertsPerHour: number;
  microsleeps: number;
  phoneUse: number;
  /** Times the phone was taken out of its stand during a trip. */
  deviceRemoved: number;
  /** Times the driver was seen looking at the phone screen or a phone in the lap. */
  lookingAtPhone: number;
  /** Share of warnings that drivers reported as false alarms, or null when there were none. */
  falseAlarmRate: number | null;
}

function countType(events: readonly DbEvent[], type: DetectionEventType): number {
  return events.filter((event) => event.type === type && isAlert(event)).length;
}

export function computeKpis(trips: readonly DbTrip[], events: readonly DbEvent[]): Kpis {
  const hours = trips.reduce((sum, trip) => sum + tripHours(trip), 0);
  // An offline stretch is a connectivity note, not a safety warning.
  const warnings = events.filter((event) => event.type !== 'OFFLINE' && event.level >= 1);
  const falseAlarms = warnings.filter((event) => event.false_alarm).length;
  const alerts = warnings.length - falseAlarms;
  return {
    activeDrivers: new Set(trips.map((trip) => trip.driver_id)).size,
    trips: trips.length,
    hours,
    alerts,
    alertsPerHour: perHour(alerts, hours),
    microsleeps: countType(events, 'MICROSLEEP'),
    phoneUse: countType(events, 'PHONE_USE'),
    deviceRemoved: countType(events, 'DEVICE_REMOVED'),
    lookingAtPhone: countType(events, 'LOOKING_AT_PHONE'),
    falseAlarmRate: warnings.length > 0 ? falseAlarms / warnings.length : null,
  };
}

export interface TypeCount {
  type: DetectionEventType;
  count: number;
}

/** Alert counts per event type, largest first. */
export function typeBreakdown(events: readonly DbEvent[]): TypeCount[] {
  const counts = new Map<DetectionEventType, number>();
  for (const event of events) {
    if (isAlert(event)) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  }
  return [...counts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

/** Calendar day in the viewer's time zone, as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export interface DayPoint {
  day: string;
  hours: number;
  alerts: number;
  /** Alerts per driving hour, or null on days without driving. */
  rate: number | null;
}

/** One point per calendar day for the `days` days ending on `end`. */
export function dailySeries(trips: readonly DbTrip[], events: readonly DbEvent[], end: Date, days: number): DayPoint[] {
  const points = new Map<string, DayPoint>();
  const first = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
  for (let i = 0; i < days; i += 1) {
    const day = dayKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
    points.set(day, { day, hours: 0, alerts: 0, rate: null });
  }
  for (const trip of trips) {
    const point = points.get(dayKey(new Date(trip.started_at)));
    if (point) point.hours += tripHours(trip);
  }
  for (const event of events) {
    const point = points.get(dayKey(new Date(event.started_at)));
    if (point && isAlert(event)) point.alerts += 1;
  }
  for (const point of points.values()) point.rate = point.hours > 0 ? point.alerts / point.hours : null;
  return [...points.values()];
}

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskInput {
  hours: number;
  alerts: number;
  microsleeps: number;
  phoneUse: number;
  fatigueAvg: number;
  fatigueMax: number;
}

/**
 * Risk score from 0 (no concern) to 100, built from five capped components:
 *
 *   alerts per hour       up to 40 points, reaching the cap at 12 per hour
 *   microsleeps per hour  up to 25 points, reaching the cap at 0.5 per hour
 *   phone use per hour    up to 15 points, reaching the cap at 2 per hour
 *   average fatigue       up to 10 points, reaching the cap at a score of 60
 *   peak fatigue          up to 10 points, reaching the cap at a score of 100
 *
 * Rates use at least one hour of driving as the denominator so that a single
 * short trip cannot produce an extreme rate. The level is low below 25,
 * medium below 50 and high from 50. A driver without driving time scores 0.
 */
export function riskScore(input: RiskInput): number {
  if (input.hours <= 0) return 0;
  const hours = Math.max(1, input.hours);
  const part = (value: number, cap: number, points: number) => Math.min(value / cap, 1) * points;
  const score =
    part(input.alerts / hours, 12, 40) +
    part(input.microsleeps / hours, 0.5, 25) +
    part(input.phoneUse / hours, 2, 15) +
    part(input.fatigueAvg, 60, 10) +
    part(input.fatigueMax, 100, 10);
  return Math.round(score);
}

export function riskLevel(score: number): RiskLevel {
  if (score >= 50) return 'high';
  if (score >= 25) return 'medium';
  return 'low';
}

export interface DriverStats {
  id: string;
  name: string;
  trips: number;
  hours: number;
  alerts: number;
  alertsPerHour: number;
  microsleeps: number;
  phoneUse: number;
  deviceRemoved: number;
  lookingAtPhone: number;
  fatigueAvg: number;
  fatigueMax: number;
  risk: number;
  level: RiskLevel;
  /** ISO timestamp of the most recent trip, or null. */
  lastTrip: string | null;
}

export function displayName(profile: Pick<DbProfile, 'full_name'> & { driver_code?: string | null }): string {
  const name = profile.full_name?.trim();
  return name ? name : profile.driver_code ? profile.driver_code : 'Unnamed driver';
}

/** Statistics for one driver. Average fatigue is weighted by trip duration. */
export function statsFor(id: string, name: string, trips: readonly DbTrip[], events: readonly DbEvent[]): DriverStats {
  const own = trips.filter((trip) => trip.driver_id === id);
  const ownEvents = events.filter((event) => event.driver_id === id);
  const kpis = computeKpis(own, ownEvents);
  let weighted = 0;
  let weight = 0;
  let fatigueMax = 0;
  for (const trip of own) {
    const hours = tripHours(trip);
    if (trip.fatigue_score_avg !== null && hours > 0) {
      weighted += trip.fatigue_score_avg * hours;
      weight += hours;
    }
    fatigueMax = Math.max(fatigueMax, trip.fatigue_score_max ?? 0);
  }
  const fatigueAvg = weight > 0 ? weighted / weight : 0;
  const risk = riskScore({
    hours: kpis.hours,
    alerts: kpis.alerts,
    microsleeps: kpis.microsleeps,
    phoneUse: kpis.phoneUse,
    fatigueAvg,
    fatigueMax,
  });
  const lastTrip = own.reduce<string | null>((latest, trip) => (latest === null || trip.started_at > latest ? trip.started_at : latest), null);
  return {
    id,
    name,
    trips: kpis.trips,
    hours: kpis.hours,
    alerts: kpis.alerts,
    alertsPerHour: kpis.alertsPerHour,
    microsleeps: kpis.microsleeps,
    phoneUse: kpis.phoneUse,
    deviceRemoved: kpis.deviceRemoved,
    lookingAtPhone: kpis.lookingAtPhone,
    fatigueAvg,
    fatigueMax,
    risk,
    level: riskLevel(risk),
    lastTrip,
  };
}

/** Statistics for every member who drives, including members without trips in the range. */
export function driverTable(members: readonly DbProfile[], trips: readonly DbTrip[], events: readonly DbEvent[]): DriverStats[] {
  const ids = new Set(members.map((member) => member.id));
  const rows = members.filter((member) => member.role === 'driver').map((member) => statsFor(member.id, displayName(member), trips, events));
  // Trips of people who have since left the company are still part of the fleet figures.
  for (const driverId of new Set(trips.map((trip) => trip.driver_id))) {
    if (!ids.has(driverId)) rows.push(statsFor(driverId, 'Former member', trips, events));
  }
  return rows;
}
