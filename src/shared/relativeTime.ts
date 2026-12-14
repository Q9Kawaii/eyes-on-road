const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

/** Describes how long ago an ISO timestamp was, such as "3 days ago". Future times count as just now. */
export function formatAgo(iso: string, now: Date = new Date()): string | null {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const elapsed = Math.max(0, now.getTime() - then);
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return plural(Math.floor(elapsed / MINUTE), 'minute');
  if (elapsed < DAY) return plural(Math.floor(elapsed / HOUR), 'hour');
  if (elapsed < 30 * DAY) return plural(Math.floor(elapsed / DAY), 'day');
  if (elapsed < 365 * DAY) return plural(Math.floor(elapsed / (30 * DAY)), 'month');
  return plural(Math.floor(elapsed / (365 * DAY)), 'year');
}

/** Text for the calibration status. A baseline stored without a timestamp reads as "Calibrated earlier". */
export function describeCalibration(stored: { calibratedAt?: string } | null, now: Date = new Date()): string {
  if (!stored) return 'Not calibrated yet';
  const ago = stored.calibratedAt ? formatAgo(stored.calibratedAt, now) : null;
  return ago ? `Calibrated ${ago}` : 'Calibrated earlier';
}
