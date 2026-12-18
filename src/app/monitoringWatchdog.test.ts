import { describe, expect, it } from 'vitest';
import { MonitoringWatchdog, pauseMetrics, RETRY_AFTER_MS, STALL_MS, STEP_AFTER_MS, type WatchdogState } from './monitoringWatchdog';

const front = (now: number, extra: Partial<WatchdogState> = {}): WatchdogState => ({
  now,
  visible: true,
  expected: true,
  callSuspected: false,
  cameraActive: true,
  ...extra,
});

describe('MonitoringWatchdog', () => {
  it('stays quiet while frames keep coming', () => {
    const w = new MonitoringWatchdog(0);
    for (let t = 100; t < 20_000; t += 100) {
      expect(w.frame(t)).toBeNull();
      expect(w.tick(front(t))).toBeNull();
    }
    expect(w.paused).toBe(false);
  });

  it('records a background pause and restarts the loop as soon as the app is back', () => {
    const w = new MonitoringWatchdog(0);
    w.frame(1000);
    w.hidden(2000, false);
    expect(w.paused).toBe(true);
    expect(w.pauseCause).toBe('background');
    // Nothing is tried while the page is hidden.
    expect(w.tick(front(60_000, { visible: false }))).toBeNull();
    expect(w.visible(70_000)).toBe('restart_loop');
    const pause = w.frame(70_400);
    expect(pause).toEqual({ startedAt: 2000, endedAt: 70_400, cause: 'background', steps: ['restart_loop'], resumed: true });
    expect(w.paused).toBe(false);
  });

  it('marks a hide during a suspected call as a call pause', () => {
    const w = new MonitoringWatchdog(0);
    w.hidden(500, true);
    expect(w.pauseCause).toBe('call');
  });

  it('climbs the recovery steps while detection stays stuck in front', () => {
    const w = new MonitoringWatchdog(0);
    w.frame(1000);
    expect(w.tick(front(1000 + STALL_MS - 1))).toBeNull();
    expect(w.tick(front(1000 + STALL_MS))).toBe('restart_loop');
    expect(w.pauseCause).toBe('stalled');
    expect(w.tick(front(1000 + STALL_MS + 500))).toBeNull();
    expect(w.tick(front(1000 + STEP_AFTER_MS.reload_models))).toBe('reload_models');
    expect(w.tick(front(1000 + STEP_AFTER_MS.restart_camera))).toBe('restart_camera');
    expect(w.tick(front(1000 + STEP_AFTER_MS.restart_camera + 1000))).toBeNull();
    // After the heaviest step the round starts over.
    const retry = 1000 + STEP_AFTER_MS.restart_camera + RETRY_AFTER_MS;
    expect(w.tick(front(retry))).toBeNull();
    expect(w.tick(front(retry + STALL_MS))).toBe('restart_loop');
    const pause = w.frame(retry + STALL_MS + 100);
    expect(pause?.startedAt).toBe(1000);
    expect(pause?.steps).toEqual(['restart_loop', 'reload_models', 'restart_camera', 'restart_loop']);
  });

  it('does not reopen the camera during a call or reload the model without a camera', () => {
    const w = new MonitoringWatchdog(0);
    expect(w.tick(front(STALL_MS, { callSuspected: true, cameraActive: false }))).toBe('restart_loop');
    expect(w.pauseCause).toBe('call');
    expect(w.tick(front(STEP_AFTER_MS.restart_camera + 1, { callSuspected: true, cameraActive: false }))).toBeNull();
  });

  it('calls a stall without a camera a camera pause', () => {
    const w = new MonitoringWatchdog(0);
    w.tick(front(STALL_MS, { cameraActive: false }));
    expect(w.pauseCause).toBe('camera');
  });

  it('does nothing while detection is paused on purpose and gives it time after', () => {
    const w = new MonitoringWatchdog(0);
    expect(w.tick(front(30_000, { expected: false }))).toBeNull();
    w.rest(30_000);
    expect(w.tick(front(30_000 + STALL_MS - 1))).toBeNull();
    expect(w.paused).toBe(false);
  });

  it('closes an open pause as not resumed when the trip ends', () => {
    const w = new MonitoringWatchdog(0);
    w.hidden(1000, false);
    expect(w.finish(9000)).toEqual({ startedAt: 1000, endedAt: 9000, cause: 'background', steps: [], resumed: false });
    expect(w.finish(9500)).toBeNull();
  });
});

describe('pauseMetrics', () => {
  it('lists the steps only when some were taken', () => {
    expect(pauseMetrics({ startedAt: 0, endedAt: 1, cause: 'background', steps: [], resumed: false })).toEqual({ cause: 'background', resumed: 0, steps: 0 });
    expect(pauseMetrics({ startedAt: 0, endedAt: 1, cause: 'stalled', steps: ['restart_loop', 'reload_models'], resumed: true })).toEqual({
      cause: 'stalled',
      resumed: 1,
      steps: 2,
      recovery: 'restart_loop,reload_models',
    });
  });
});
