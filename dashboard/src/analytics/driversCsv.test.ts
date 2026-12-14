import { describe, expect, it } from 'vitest';
import { driversCsv } from './driversCsv';
import type { DriverStats } from './metrics';

const ROW: DriverStats = {
  id: 'd1',
  name: '=Evil, Name',
  trips: 3,
  hours: 4.256,
  alerts: 5,
  alertsPerHour: 1.1737,
  microsleeps: 1,
  phoneUse: 0,
  deviceRemoved: 2,
  lookingAtPhone: 4,
  fatigueAvg: 21.04,
  fatigueMax: 66,
  risk: 31,
  level: 'medium',
  lastTrip: null,
};

describe('driversCsv', () => {
  it('writes a header, rounds figures and protects text cells', () => {
    const lines = driversCsv([ROW]).trim().split('\r\n');
    expect(lines[0]).toBe('Driver,Trips,Driving hours,Alerts per hour,Microsleeps,Phone use events,Phone removed from stand,Looking at phone,Average fatigue,Maximum fatigue,Risk score,Risk level,Last trip');
    expect(lines[1]).toBe('"\'=Evil, Name",3,4.26,1.17,1,0,2,4,21,66,31,medium,');
  });
});
