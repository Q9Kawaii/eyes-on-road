import { describe, expect, it } from 'vitest';
import { FrameScheduler, IntervalGate } from './frameScheduler';

describe('FrameScheduler', () => {
  it('starts the first frame and marks it busy', () => {
    const s = new FrameScheduler(66);
    expect(s.tryStart(0)).toBe(true);
    expect(s.busy).toBe(true);
    expect(s.started).toBe(1);
  });

  it('drops frames while one is in flight instead of queueing them', () => {
    const s = new FrameScheduler(66);
    expect(s.tryStart(0)).toBe(true);
    expect(s.tryStart(70)).toBe(false);
    expect(s.tryStart(140)).toBe(false);
    expect(s.dropped).toBe(2);
    s.finish();
    expect(s.tryStart(150)).toBe(true);
    expect(s.started).toBe(2);
  });

  it('never has more than one frame in flight', () => {
    const s = new FrameScheduler(0);
    let inFlight = 0;
    let max = 0;
    for (let t = 0; t < 1000; t += 10) {
      if (s.tryStart(t)) inFlight += 1;
      max = Math.max(max, inFlight);
      // The frame takes 35 ms: finish it every fourth tick.
      if (t % 40 === 0 && inFlight > 0) {
        s.finish();
        inFlight -= 1;
      }
    }
    expect(max).toBe(1);
  });

  it('caps the rate by the minimum interval without counting skipped frames as dropped', () => {
    const s = new FrameScheduler(1000 / 15);
    let started = 0;
    for (let t = 0; t < 1000; t += 33) {
      if (s.tryStart(t)) {
        started += 1;
        s.finish();
      }
    }
    expect(started).toBeGreaterThanOrEqual(13);
    expect(started).toBeLessThanOrEqual(16);
    expect(s.dropped).toBe(0);
  });

  it('keeps latency bounded when analysis is slower than the interval', () => {
    const s = new FrameScheduler(66);
    const analysisMs = 200;
    let finishAt = -1;
    let lastStart = 0;
    let maxGap = 0;
    for (let t = 0; t <= 2000; t += 33) {
      if (finishAt >= 0 && t >= finishAt) {
        s.finish();
        finishAt = -1;
      }
      if (s.tryStart(t)) {
        maxGap = Math.max(maxGap, t - lastStart);
        lastStart = t;
        finishAt = t + analysisMs;
      }
    }
    // Each new frame is the latest camera frame at the time, so the gap stays near the analysis time.
    expect(maxGap).toBeLessThan(analysisMs + 66);
    expect(s.dropped).toBeGreaterThan(0);
  });

  it('can change the interval, for example when quality is reduced', () => {
    const s = new FrameScheduler(66);
    expect(s.tryStart(0)).toBe(true);
    s.finish();
    s.setMinInterval(100);
    expect(s.tryStart(80)).toBe(false);
    expect(s.tryStart(100)).toBe(true);
  });

  it('gives up on a frame that never finishes', () => {
    const s = new FrameScheduler(66, 2000);
    expect(s.tryStart(0)).toBe(true);
    expect(s.tryStart(1500)).toBe(false);
    expect(s.tryStart(2100)).toBe(true);
    expect(s.started).toBe(2);
  });

  it('starts again after a reset', () => {
    const s = new FrameScheduler(66);
    s.tryStart(0);
    s.reset();
    expect(s.busy).toBe(false);
    expect(s.tryStart(1)).toBe(true);
  });
});

describe('IntervalGate', () => {
  it('is due on first use and then once per interval', () => {
    const g = new IntervalGate(700);
    expect(g.due(0)).toBe(true);
    expect(g.due(300)).toBe(false);
    expect(g.due(699)).toBe(false);
    expect(g.due(700)).toBe(true);
    expect(g.due(1000)).toBe(false);
  });

  it('runs about 1.4 times per second at 700 ms with frames every 66 ms', () => {
    const g = new IntervalGate(700);
    let runs = 0;
    for (let t = 0; t < 10_000; t += 66) if (g.due(t)) runs += 1;
    expect(runs).toBeGreaterThanOrEqual(12);
    expect(runs).toBeLessThanOrEqual(15);
  });

  it('is due again after a reset', () => {
    const g = new IntervalGate(700);
    g.due(0);
    g.reset();
    expect(g.due(10)).toBe(true);
  });
});
