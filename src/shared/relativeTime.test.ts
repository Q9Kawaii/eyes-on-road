import { describe, expect, it } from 'vitest';
import { describeCalibration, formatAgo } from './relativeTime';

const NOW = new Date('2026-06-15T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('formatAgo', () => {
  it('uses the largest fitting unit', () => {
    expect(formatAgo(ago(20_000), NOW)).toBe('just now');
    expect(formatAgo(ago(MIN), NOW)).toBe('1 minute ago');
    expect(formatAgo(ago(45 * MIN), NOW)).toBe('45 minutes ago');
    expect(formatAgo(ago(HOUR), NOW)).toBe('1 hour ago');
    expect(formatAgo(ago(5 * HOUR), NOW)).toBe('5 hours ago');
    expect(formatAgo(ago(DAY), NOW)).toBe('1 day ago');
    expect(formatAgo(ago(3 * DAY), NOW)).toBe('3 days ago');
    expect(formatAgo(ago(65 * DAY), NOW)).toBe('2 months ago');
    expect(formatAgo(ago(800 * DAY), NOW)).toBe('2 years ago');
  });

  it('treats a future time as just now and rejects garbage', () => {
    expect(formatAgo(ago(-5 * MIN), NOW)).toBe('just now');
    expect(formatAgo('not a date', NOW)).toBeNull();
  });
});

describe('describeCalibration', () => {
  it('covers missing, dated and undated baselines', () => {
    expect(describeCalibration(null, NOW)).toBe('Not calibrated yet');
    expect(describeCalibration({ calibratedAt: ago(3 * DAY) }, NOW)).toBe('Calibrated 3 days ago');
    expect(describeCalibration({}, NOW)).toBe('Calibrated earlier');
    expect(describeCalibration({ calibratedAt: 'broken' }, NOW)).toBe('Calibrated earlier');
  });
});
