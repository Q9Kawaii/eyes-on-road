import { toCsv } from './csv';
import type { DriverStats } from './metrics';

const HEADER = [
  'Driver',
  'Trips',
  'Driving hours',
  'Alerts per hour',
  'Microsleeps',
  'Phone use events',
  'Phone removed from stand',
  'Looking at phone',
  'Average fatigue',
  'Maximum fatigue',
  'Risk score',
  'Risk level',
  'Last trip',
];

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

export function driversCsv(rows: readonly DriverStats[]): string {
  return toCsv([
    HEADER,
    ...rows.map((row) => [
      row.name,
      row.trips,
      round(row.hours, 2),
      round(row.alertsPerHour, 2),
      row.microsleeps,
      row.phoneUse,
      row.deviceRemoved,
      row.lookingAtPhone,
      round(row.fatigueAvg, 1),
      row.fatigueMax,
      row.risk,
      row.level,
      row.lastTrip,
    ]),
  ]);
}
