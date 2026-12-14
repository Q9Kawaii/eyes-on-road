import { describe, expect, it } from 'vitest';
import { DEMO_MIN_MS, DemoAlerts } from './demoAlerts';

function setup() {
  const calls: string[] = [];
  let now = 0;
  const alerts = new DemoAlerts(
    {
      alarm: { play: (level) => calls.push(`play${level}`), stop: () => calls.push('stop') },
      flash: { show: (level) => calls.push(`flash${level}`), hide: () => calls.push('hide') },
    },
    () => now,
  );
  return { alerts, calls, advance: (ms: number) => (now += ms) };
}

describe('DemoAlerts', () => {
  it('ignores informational events', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 0);
    expect(calls).toEqual([]);
  });

  it('flashes without sound for level 1', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 1);
    expect(calls).toEqual(['flash1']);
  });

  it('sounds the alarm for level 2 and stops with the flash after the event ends', () => {
    const { alerts, calls, advance } = setup();
    alerts.handleStart('a', 2);
    expect(calls).toContain('flash2');
    expect(calls).toContain('play2');
    advance(DEMO_MIN_MS[2] + 10);
    alerts.handleEnd('a');
    expect(calls.slice(-2)).toEqual(['hide', 'stop']);
    expect(alerts.level).toBe(0);
  });

  it('keeps a brief event on for its minimum time', () => {
    const { alerts, advance } = setup();
    alerts.handleStart('a', 2);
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
    alerts.handleStart('a', 2);
    expect(calls).toEqual(['flash2']);
  });

  it('stops a playing alarm when sound is switched off and resumes when on again', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 2);
    alerts.setSound(false);
    expect(calls[calls.length - 1]).toBe('stop');
    alerts.setSound(true);
    expect(calls[calls.length - 1]).toBe('play2');
  });

  it('follows the highest open level', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 1);
    alerts.handleStart('b', 2);
    expect(alerts.level).toBe(2);
    expect(calls).toContain('flash2');
  });

  it('clears everything on reset', () => {
    const { alerts, calls } = setup();
    alerts.handleStart('a', 2);
    alerts.reset();
    expect(alerts.level).toBe(0);
    expect(calls.slice(-2)).toEqual(['hide', 'stop']);
  });
});
