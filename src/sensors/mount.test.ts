import { describe, expect, it } from 'vitest';
import { angleBetween, gravityFromOrientation, MountMonitor, type MountTransition } from './mount';

const HZ = 50;
const DT = 1000 / HZ;
const G = 9.81;

/** Deterministic pseudo-random noise in [-1, 1]. */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return (s / 4294967296) * 2 - 1;
  };
}

/** Gravity in device axes when the phone is tilted by `deg` away from the stand's orientation (upright, y up). */
function tilted(deg: number): [number, number, number] {
  const r = (deg * Math.PI) / 180;
  return [G * Math.sin(r), G * Math.cos(r), 0];
}

interface Run {
  monitor: MountMonitor;
  transitions: MountTransition[];
  t: number;
}

/** Plays a segment of `ms` milliseconds. `fn` returns the acceleration vector at segment time `s` (ms). */
function play(run: Run, ms: number, fn: (s: number) => [number, number, number]): void {
  const end = run.t + ms;
  const start = run.t;
  for (; run.t < end; run.t += DT) {
    const [x, y, z] = fn(run.t - start);
    const out = run.monitor.addMotion(run.t, x, y, z);
    if (out) run.transitions.push(out);
  }
}

/** A monitor that has captured its reference in the stand. */
function mounted(seed = 1): { run: Run; vib: () => [number, number, number] } {
  const rnd = noise(seed);
  const vib = (): [number, number, number] => {
    const base = tilted(0);
    return [base[0] + rnd() * 0.8, base[1] + rnd() * 0.8, base[2] + rnd() * 0.8];
  };
  const run: Run = { monitor: new MountMonitor(), transitions: [], t: 0 };
  run.monitor.captureReference(0);
  play(run, 1500, vib);
  expect(run.monitor.state.status).toBe('mounted');
  return { run, vib };
}

describe('MountMonitor', () => {
  it('captures a reference and stays mounted with road vibration', () => {
    const { run, vib } = mounted();
    play(run, 60_000, vib);
    expect(run.transitions).toEqual([]);
    expect(run.monitor.state.status).toBe('mounted');
    expect(run.monitor.state.angleDeg ?? 99).toBeLessThan(5);
  });

  it('is not triggered by hard braking', () => {
    const { run, vib } = mounted();
    // 6 m/s^2 forward deceleration for 1.5 s, spread over the device z axis.
    play(run, 1500, () => {
      const v = vib();
      return [v[0], v[1], v[2] + 6];
    });
    play(run, 20_000, vib);
    expect(run.transitions).toEqual([]);
  });

  it('is not triggered by a long turn or by speed bumps', () => {
    const { run, vib } = mounted(2);
    play(run, 8000, () => {
      const v = vib();
      return [v[0] + 3.5, v[1], v[2]];
    });
    // Short sharp bumps.
    for (let i = 0; i < 6; i++) {
      play(run, 100, () => {
        const v = vib();
        return [v[0], v[1] + 9, v[2]];
      });
      play(run, 1500, vib);
    }
    expect(run.transitions).toEqual([]);
  });

  it('triggers when the phone is lifted out and held', () => {
    const { run } = mounted(3);
    const rnd = noise(9);
    play(run, 1000, (s) => {
      const g = tilted(20 + (s / 1000) * 60);
      return [g[0] + rnd() * 6, g[1] + rnd() * 6, g[2] + rnd() * 6];
    });
    play(run, 3000, () => {
      const g = tilted(80);
      return [g[0] + rnd() * 2, g[1] + rnd() * 2, g[2] + rnd() * 2];
    });
    expect(run.transitions).toHaveLength(1);
    expect(run.transitions[0]).toMatchObject({ kind: 'removed' });
    expect(run.monitor.state.status).toBe('removed');
  });

  it('triggers by angle alone when the phone is slowly pulled out and held', () => {
    const { run } = mounted(4);
    play(run, 600, (s) => tilted((s / 600) * 60));
    play(run, 1500, () => tilted(60));
    expect(run.transitions).toEqual([]);
    play(run, 1500, () => tilted(60));
    expect(run.transitions).toHaveLength(1);
    const first = run.transitions[0];
    expect(first?.kind).toBe('removed');
    // The removal is dated from when the angle first passed the limit, not from when it was recognised.
    expect((first?.at ?? 0) < run.t - 2000).toBe(true);
  });

  it('triggers on handling with a modest tilt', () => {
    const { run } = mounted(5);
    const rnd = noise(11);
    play(run, 2000, () => {
      const g = tilted(22);
      return [g[0] + rnd() * 14, g[1] + rnd() * 14, g[2] + rnd() * 14];
    });
    expect(run.transitions.some((x) => x.kind === 'removed')).toBe(true);
  });

  it('clears after the phone is back in the stand and reports the duration', () => {
    const { run, vib } = mounted(6);
    play(run, 600, (s) => tilted((s / 600) * 60));
    play(run, 4000, () => tilted(60));
    expect(run.monitor.state.status).toBe('removed');
    play(run, 600, (s) => tilted(60 - (s / 600) * 60));
    play(run, 2000, vib);
    expect(run.monitor.state.status).toBe('removed');
    play(run, 2000, vib);
    expect(run.monitor.state.status).toBe('mounted');
    const restored = run.transitions.find((x) => x.kind === 'restored');
    expect(restored).toBeDefined();
    if (restored?.kind === 'restored') expect(restored.durationMs).toBeGreaterThan(4000);
  });

  it('does not trigger again during the cooldown after a return', () => {
    const { run, vib } = mounted(7);
    play(run, 600, (s) => tilted((s / 600) * 60));
    play(run, 4000, () => tilted(60));
    play(run, 600, (s) => tilted(60 - (s / 600) * 60));
    play(run, 5000, vib);
    expect(run.monitor.state.status).toBe('mounted');
    play(run, 4000, () => tilted(60));
    expect(run.transitions.filter((x) => x.kind === 'removed')).toHaveLength(1);
  });

  it('ends a removal when the reference is captured again after recalibration', () => {
    const { run } = mounted(8);
    play(run, 600, (s) => tilted((s / 600) * 60));
    play(run, 4000, () => tilted(60));
    const ended = run.monitor.captureReference(run.t);
    expect(ended?.kind).toBe('restored');
    play(run, 1500, () => tilted(60));
    expect(run.monitor.state.status).toBe('mounted');
    play(run, 10_000, () => tilted(60));
    expect(run.transitions.filter((x) => x.kind === 'removed')).toHaveLength(1);
  });

  it('reports unavailable when no sample ever arrives', () => {
    const monitor = new MountMonitor();
    monitor.captureReference(0);
    monitor.addMotion(10, null, null, null);
    monitor.tick(5000);
    expect(monitor.state.status).toBe('unavailable');
  });
});

describe('orientation fallback', () => {
  it('derives a gravity vector that matches the tilt', () => {
    const upright = gravityFromOrientation(90, 0);
    const tiltedBack = gravityFromOrientation(60, 0);
    expect(angleBetween(unitOf(upright), unitOf(tiltedBack))).toBeCloseTo(30, 3);
  });

  it('detects a removal from orientation samples alone', () => {
    const monitor = new MountMonitor();
    monitor.captureReference(0);
    const seen: MountTransition[] = [];
    let t = 0;
    for (; t < 1500; t += DT) monitor.addOrientation(t, 80, 0);
    expect(monitor.state.status).toBe('mounted');
    for (const end = t + 4000; t < end; t += DT) {
      const out = monitor.addOrientation(t, 20, 30);
      if (out) seen.push(out);
    }
    expect(seen[0]?.kind).toBe('removed');
  });
});

function unitOf(v: readonly [number, number, number]): [number, number, number] {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
}
