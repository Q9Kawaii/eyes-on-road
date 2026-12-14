import { describe, expect, it } from 'vitest';
import { DEMO_MIN_MS, DemoAlerts } from './demoAlerts';
import { POLICY } from './policy';

function setup() {
  const calls: string[] = [];
  const levels: number[] = [];
  let now = 0;
  const alerts = new DemoAlerts(
    {
      alarm: { play: (level) => calls.push(`play${level}`), stop: () => calls.push('stop') },
      flash: { show: (level) => calls.push(`flash${level}`), hide: () => calls.push('hide') },
    },
    () => now,
    (level) => levels.push(level),
  );
  return { alerts, calls, levels, advance: (ms: number) => (now += ms) };
}

describe('DemoAlerts', () => {
  it('ignores informational events', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 'YAWN', 0);
    expect(calls).toEqual([]);
    expect(alerts.level).toBe(0);
  });

  it('shows level 1 as a silent hint without flash or sound', () => {
    const { alerts, calls, levels } = setup();
    alerts.handleStart('a', 'LOOK_AWAY', 1);
    expect(alerts.level).toBe(1);
    expect(levels).toEqual([1]);
    expect(calls.filter((c) => c.startsWith('play') || c.startsWith('flash'))).toEqual([]);
  });

  it('sounds the alarm for level 2 and stops with the flash after the event ends', () => {
    const { alerts, calls, advance } = setup();
    alerts.handleStart('a', 'PHONE_USE', 2);
    expect(calls).toContain('flash2');
    expect(calls).toContain('play2');
    advance(DEMO_MIN_MS[2] + 10);
    alerts.handleEnd('a');
    expect(calls.slice(-2)).toEqual(['hide', 'stop']);
    expect(alerts.level).toBe(0);
  });

  it('plays the siren for a microsleep without a flash', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 'MICROSLEEP', 3);
    expect(calls).toContain('play3');
    expect(calls).not.toContain('flash3');
  });

  it('keeps a brief event on for its minimum time', () => {
    const { alerts, advance } = setup();
    alerts.handleStart('a', 'PHONE_USE', 2);
    alerts.handleEnd('a');
    expect(alerts.level).toBe(2);
    advance(DEMO_MIN_MS[2] - 100);
    alerts.tick();
    expect(alerts.level).toBe(2);
    advance(200);
    alerts.tick();
    expect(alerts.level).toBe(0);
  });

  it('stays silent when sound is off but still flashes', () => {
    const { alerts, calls } = setup();
    alerts.setSound(false);
    alerts.handleStart('a', 'PHONE_USE', 2);
    expect(calls).toEqual(['flash2']);
  });

  it('stops a playing alarm when sound is switched off and resumes when on again', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 'PHONE_USE', 2);
    alerts.setSound(false);
    expect(calls[calls.length - 1]).toBe('stop');
    alerts.setSound(true);
    expect(calls[calls.length - 1]).toBe('play2');
  });

  it('follows the highest open level', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 'LOOK_AWAY', 1);
    alerts.handleStart('b', 'PHONE_USE', 2);
    expect(alerts.level).toBe(2);
    expect(calls).toContain('flash2');
  });

  it('keeps a type quiet for 30 s after its alert ended', () => {
    const { alerts, advance } = setup();
    alerts.handleStart('a', 'LOOK_AWAY', 1);
    alerts.handleEnd('a');
    advance(DEMO_MIN_MS[1] + 10);
    alerts.tick();
    expect(alerts.level).toBe(0);

    advance(10_000);
    alerts.handleStart('b', 'LOOK_AWAY', 1);
    expect(alerts.level).toBe(0);

    advance(POLICY.cooldownMs);
    alerts.handleStart('c', 'LOOK_AWAY', 1);
    expect(alerts.level).toBe(1);
  });

  it('shows a second level 2 alert inside 10 s as a silent hint', () => {
    const { alerts, calls, advance } = setup();
    alerts.handleStart('a', 'PHONE_USE', 2);
    alerts.handleEnd('a');
    advance(DEMO_MIN_MS[2] + 10);
    alerts.tick();
    const plays = calls.filter((c) => c === 'play2').length;

    alerts.handleStart('b', 'NO_FACE', 2);
    expect(alerts.level).toBe(1);
    expect(calls.filter((c) => c === 'play2').length).toBe(plays);
  });

  it('clears everything on reset', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 'PHONE_USE', 2);
    alerts.reset();
    expect(alerts.level).toBe(0);
    expect(calls.slice(-2)).toEqual(['hide', 'stop']);
  });
});
