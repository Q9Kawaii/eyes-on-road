import { describe, expect, it } from 'vitest';
import {
  makeCarryOver,
  perclosEvidencePerMin,
  restoreCarryOver,
  scoreFromEvidence,
  TRIP_FATIGUE,
  TripFatigue,
} from './tripFatigue';

const MIN = 60_000;
const HALF = TRIP_FATIGUE.halfLifeMs;

describe('score', () => {
  it('maps evidence to 0 to 100 with a scale of 60', () => {
    expect(scoreFromEvidence(0)).toBe(0);
    expect(scoreFromEvidence(-5)).toBe(0);
    expect(scoreFromEvidence(Number.NaN)).toBe(0);
    expect(scoreFromEvidence(60)).toBeCloseTo(100 * (1 - Math.exp(-1)), 6);
    expect(scoreFromEvidence(1e9)).toBeLessThanOrEqual(100);
  });

  it('crosses the early warning line of 50 at about 41.6 evidence', () => {
    expect(scoreFromEvidence(41.5)).toBeLessThan(50);
    expect(scoreFromEvidence(41.7)).toBeGreaterThan(50);
  });
});

describe('PERCLOS evidence', () => {
  it('is zero up to 0.12, linear, and 6 per minute from 0.30', () => {
    expect(perclosEvidencePerMin(0.05)).toBe(0);
    expect(perclosEvidencePerMin(0.12)).toBe(0);
    expect(perclosEvidencePerMin(0.21)).toBeCloseTo(3, 6);
    expect(perclosEvidencePerMin(0.3)).toBeCloseTo(6, 6);
    expect(perclosEvidencePerMin(0.9)).toBe(6);
    expect(perclosEvidencePerMin(Number.NaN)).toBe(0);
  });

  it('accumulates over time and only once PERCLOS is warm', () => {
    const tf = new TripFatigue();
    tf.update(0, null);
    for (let t = 1000; t <= 60_000; t += 1000) tf.update(t, null);
    expect(tf.evidence(60_000)).toBe(0);
    for (let t = 61_000; t <= 120_000; t += 1000) tf.update(t, 0.3);
    // Six points in the minute, minus a little decay.
    expect(tf.evidence(120_000)).toBeGreaterThan(5.7);
    expect(tf.evidence(120_000)).toBeLessThanOrEqual(6);
  });

  it('adds nothing for a gap, but still decays over it', () => {
    const tf = new TripFatigue(40);
    tf.update(0, 0.3);
    tf.update(10 * MIN, 0.3);
    expect(tf.evidence(10 * MIN)).toBeCloseTo(40 * 2 ** (-10 / 30), 3);
  });
});

describe('events', () => {
  it('adds the weight of each event type once and decays with a 30 minute half-life', () => {
    const tf = new TripFatigue();
    tf.update(0, null);
    tf.addEvent('y', 'YAWN', 0);
    tf.addEvent('y', 'YAWN', 0);
    tf.addEvent('e', 'EYES_CLOSED', 0);
    tf.addEvent('m', 'MICROSLEEP', 0);
    tf.addEvent('h', 'HEAD_NOD', 0);
    expect(tf.evidence(0)).toBe(8 + 15 + 30 + 12);
    expect(tf.evidence(HALF)).toBeCloseTo((8 + 15 + 30 + 12) / 2, 6);
    expect(tf.evidence(2 * HALF)).toBeCloseTo((8 + 15 + 30 + 12) / 4, 6);
  });

  it('adds nothing for FATIGUE and other event types', () => {
    const tf = new TripFatigue();
    tf.addEvent('f', 'FATIGUE', 0);
    tf.addEvent('l', 'LOOK_AWAY', 0);
    tf.addEvent('p', 'PHONE_USE', 0);
    expect(tf.evidence(0)).toBe(0);
  });

  it('totals a closure that escalates from EYES_CLOSED to MICROSLEEP as 30', () => {
    const tf = new TripFatigue();
    tf.addEvent('e', 'EYES_CLOSED', 0, 'closure:1');
    tf.addEvent('m', 'MICROSLEEP', 100, 'closure:1');
    expect(tf.evidence(100)).toBeCloseTo(30, 0);
    expect(tf.evidence(100)).toBeLessThanOrEqual(30);
  });

  it('removes what remains of a flagged event, not the full original weight', () => {
    const tf = new TripFatigue();
    tf.update(0, null);
    tf.addEvent('y1', 'YAWN', 0);
    tf.addEvent('y2', 'YAWN', 0);
    expect(tf.markFalseAlarm('y1')).toBe(true);
    expect(tf.evidence(0)).toBe(8);
    expect(tf.evidence(HALF)).toBeCloseTo(4, 6);
    expect(tf.markFalseAlarm('unknown')).toBe(false);
  });

  it('keeps a closure counted while one of its events stands', () => {
    const tf = new TripFatigue();
    tf.addEvent('e', 'EYES_CLOSED', 0, 'c');
    tf.addEvent('m', 'MICROSLEEP', 0, 'c');
    tf.markFalseAlarm('m');
    expect(tf.evidence(0)).toBe(15);
    tf.markFalseAlarm('e');
    expect(tf.evidence(0)).toBe(0);
  });

  it('reports elevated at a score of 50', () => {
    const tf = new TripFatigue(40);
    tf.update(0, null);
    expect(tf.elevated(0)).toBe(false);
    tf.addEvent('y', 'YAWN', 0);
    expect(tf.elevated(0)).toBe(true);
  });
});

describe('carry-over', () => {
  const NOW = Date.UTC(2026, 0, 1, 12);

  it('decays for the time off with a 15 minute half-life', () => {
    const stored = makeCarryOver('driver-1', 40, NOW - 15 * MIN);
    expect(restoreCarryOver(stored, 'driver-1', NOW)).toBeCloseTo(20, 6);
    expect(restoreCarryOver(makeCarryOver('driver-1', 40, NOW), 'driver-1', NOW)).toBe(40);
  });

  it('never carries over to a different driver or without a driver', () => {
    const stored = makeCarryOver('driver-1', 40, NOW - MIN);
    expect(restoreCarryOver(stored, 'driver-2', NOW)).toBe(0);
    expect(restoreCarryOver(stored, null, NOW)).toBe(0);
  });

  it('treats a timestamp in the future and malformed data as none', () => {
    expect(restoreCarryOver(makeCarryOver('driver-1', 40, NOW + 1000), 'driver-1', NOW)).toBe(0);
    for (const bad of [null, undefined, 'x', 7, [], {}, { driverId: 'driver-1' }, { driverId: 'driver-1', evidence: '40', at: NOW }, { driverId: 'driver-1', evidence: Number.NaN, at: NOW }, { driverId: 'driver-1', evidence: -3, at: NOW }, { driverId: 'driver-1', evidence: 1e9, at: NOW }, { driverId: 'driver-1', evidence: 40, at: 'now' }, { driverId: 'driver-1', evidence: 40, at: Number.POSITIVE_INFINITY }]) {
      expect(restoreCarryOver(bad, 'driver-1', NOW)).toBe(0);
    }
  });

  it('forgets evidence after a long rest', () => {
    expect(restoreCarryOver(makeCarryOver('driver-1', 40, NOW - 24 * 60 * MIN), 'driver-1', NOW)).toBe(0);
  });

  it('seeds a trip', () => {
    const tf = new TripFatigue(restoreCarryOver(makeCarryOver('d', 30, NOW - 15 * MIN), 'd', NOW));
    tf.update(0, null);
    expect(tf.evidence(0)).toBeCloseTo(15, 6);
  });
});
