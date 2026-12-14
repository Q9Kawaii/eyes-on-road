import { describe, expect, it } from 'vitest';
import { AlertPolicy, POLICY } from './policy';

describe('AlertPolicy', () => {
  it('never presents informational events', () => {
    const p = new AlertPolicy();
    expect(p.decide('YAWN', 0, 0)).toBeNull();
  });

  it('keeps level 1 silent, with no voice', () => {
    const p = new AlertPolicy();
    expect(p.decide('LOOK_AWAY', 1, 0)).toEqual({ level: 1, audible: false, speak: false });
  });

  it('makes level 2 audible and speaks it', () => {
    const p = new AlertPolicy();
    expect(p.decide('PHONE_USE', 2, 0)).toEqual({ level: 2, audible: true, speak: true });
  });

  it('keeps a type quiet for 30 s after its alert ended', () => {
    const p = new AlertPolicy();
    expect(p.decide('LOOK_AWAY', 1, 0)).not.toBeNull();
    p.ended('LOOK_AWAY', 4000);
    expect(p.decide('LOOK_AWAY', 1, 4000 + POLICY.cooldownMs - 1)).toBeNull();
    expect(p.decide('LOOK_AWAY', 1, 4000 + POLICY.cooldownMs)).not.toBeNull();
  });

  it('applies the cooldown per type', () => {
    const p = new AlertPolicy();
    p.ended('LOOK_AWAY', 0);
    expect(p.decide('PHONE_USE', 2, 1000)).not.toBeNull();
  });

  it('allows one audible alert per 10 s and shows the rest silently', () => {
    const p = new AlertPolicy();
    expect(p.decide('PHONE_USE', 2, 0)?.audible).toBe(true);
    expect(p.decide('HEAD_NOD', 2, 5000)).toEqual({ level: 1, audible: false, speak: false });
    expect(p.decide('NO_FACE', 2, POLICY.audibleGapMs)?.audible).toBe(true);
  });

  it('does not let a silenced alert block the next one', () => {
    const p = new AlertPolicy();
    p.decide('PHONE_USE', 2, 0);
    p.decide('LOOK_AWAY', 2, 2000);
    expect(p.decide('CAMERA_LOST', 2, POLICY.audibleGapMs + 1)?.audible).toBe(true);
  });

  it('always sounds a microsleep, ignoring the audible limit and cooldown', () => {
    const p = new AlertPolicy();
    p.decide('PHONE_USE', 2, 0);
    expect(p.decide('MICROSLEEP', 3, 1000)).toEqual({ level: 3, audible: true, speak: true });
    p.ended('MICROSLEEP', 2000);
    expect(p.decide('MICROSLEEP', 3, 3000)?.audible).toBe(true);
  });

  it('speaks a type at most once per minute', () => {
    const p = new AlertPolicy();
    expect(p.decide('MICROSLEEP', 3, 0)?.speak).toBe(true);
    expect(p.decide('MICROSLEEP', 3, 20_000)?.speak).toBe(false);
    expect(p.decide('MICROSLEEP', 3, POLICY.voiceGapMs)?.speak).toBe(true);
  });

  it('raises the second level 2 drowsiness alert within five minutes to level 3', () => {
    const p = new AlertPolicy();
    expect(p.decide('EYES_CLOSED', 2, 0)?.level).toBe(2);
    p.ended('EYES_CLOSED', 3000);
    expect(p.decide('HEAD_NOD', 2, 60_000)?.level).toBe(3);
  });

  it('does not raise a repeat after the window has passed', () => {
    const p = new AlertPolicy();
    p.decide('EYES_CLOSED', 2, 0);
    p.ended('EYES_CLOSED', 3000);
    expect(p.decide('EYES_CLOSED', 2, POLICY.repeatWindowMs + 1000)?.level).toBe(2);
  });

  it('does not count distraction alerts toward level 3', () => {
    const p = new AlertPolicy();
    p.decide('PHONE_USE', 2, 0);
    p.ended('PHONE_USE', 3000);
    expect(p.decide('LOOK_AWAY', 2, 60_000)?.level).toBe(2);
  });

  it('needs two new alerts after a level 3 raised by a repeat', () => {
    const p = new AlertPolicy();
    p.decide('EYES_CLOSED', 2, 0);
    p.ended('EYES_CLOSED', 3000);
    expect(p.decide('FATIGUE', 2, 60_000)?.level).toBe(3);
    p.ended('FATIGUE', 65_000);
    expect(p.decide('HEAD_NOD', 2, 120_000)?.level).toBe(2);
  });

  it('forgets everything on reset', () => {
    const p = new AlertPolicy();
    p.ended('LOOK_AWAY', 0);
    p.reset();
    expect(p.decide('LOOK_AWAY', 1, 1000)).not.toBeNull();
  });
});
