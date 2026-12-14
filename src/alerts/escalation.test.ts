import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertLevel, DetectionEvent, DetectionEventType } from '../detection/types';
import { EscalationController, TIMING, type AlertSinks } from './escalation';

function makeSinks() {
  return {
    alarm: { play: vi.fn<(level: AlertLevel) => void>(), stop: vi.fn(), setVolume: vi.fn() },
    voice: { speak: vi.fn(() => true), cancel: vi.fn(), setEnabled: vi.fn(), setVolume: vi.fn() },
    haptics: { vibrate: vi.fn(() => true), cancel: vi.fn(), setEnabled: vi.fn() },
    flash: { show: vi.fn<(level: AlertLevel) => void>(), hide: vi.fn() },
  } satisfies AlertSinks;
}

let counter = 0;
function event(type: DetectionEventType, level: AlertLevel): DetectionEvent {
  counter += 1;
  return { id: `e${counter}`, tripId: 't', type, level, startedAt: new Date().toISOString(), durationMs: 0, metrics: {} };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('EscalationController', () => {
  it('plays the pattern for the event level and stops after the minimum duration once it ends', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('EYES_CLOSED', 2);
    c.handleStart(e);
    expect(sinks.alarm.play).toHaveBeenLastCalledWith(2);
    expect(sinks.flash.show).toHaveBeenLastCalledWith(2);
    expect(sinks.haptics.vibrate).toHaveBeenCalledWith(2);
    expect(sinks.voice.speak).toHaveBeenCalledWith('EYES_CLOSED', expect.any(Number));

    vi.advanceTimersByTime(500);
    c.handleEnd(e);
    expect(sinks.alarm.stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(TIMING.minPlayMs[2]);
    expect(sinks.alarm.stop).toHaveBeenCalledTimes(1);
    expect(sinks.flash.hide).toHaveBeenCalled();
    expect(c.state.level).toBe(0);
  });

  it('presents level 0 events by voice only', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('LOW_LIGHT', 0));
    expect(sinks.voice.speak).toHaveBeenCalledTimes(1);
    expect(sinks.alarm.play).not.toHaveBeenCalled();
    expect(sinks.flash.show).not.toHaveBeenCalled();
  });

  it('escalates an unresolved alert from level 1 to 2 to 3 and latches level 3', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('LOOK_AWAY', 1);
    c.handleStart(e);
    expect(c.state.level).toBe(1);
    vi.advanceTimersByTime(TIMING.persistMs[1] + TIMING.tickMs);
    expect(c.state.level).toBe(2);
    vi.advanceTimersByTime(TIMING.persistMs[2] + TIMING.tickMs);
    expect(c.state.level).toBe(3);
    expect(c.state.needsAcknowledge).toBe(true);
    expect(sinks.alarm.play).toHaveBeenLastCalledWith(3);
  });

  it('keeps level 3 sounding after the event ends until acknowledged', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('MICROSLEEP', 3);
    c.handleStart(e);
    c.handleEnd(e);
    vi.advanceTimersByTime(60_000);
    expect(c.state).toEqual({ level: 3, needsAcknowledge: true });
    expect(sinks.alarm.stop).not.toHaveBeenCalled();

    c.acknowledge();
    expect(c.state).toEqual({ level: 0, needsAcknowledge: false });
    expect(sinks.alarm.stop).toHaveBeenCalledTimes(1);
  });

  it('de-escalates active alerts to their base level on acknowledge', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('PHONE_USE', 2));
    vi.advanceTimersByTime(TIMING.persistMs[2] + TIMING.tickMs);
    expect(c.state.level).toBe(3);
    c.acknowledge();
    expect(c.state).toEqual({ level: 2, needsAcknowledge: false });
  });

  it('raises the level when the same event type repeats within two minutes', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('HEAD_NOD', 1);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(30_000);
    expect(c.state.level).toBe(0);

    c.handleStart(event('HEAD_NOD', 1));
    expect(c.state.level).toBe(2);
  });

  it('does not escalate for repeats older than two minutes', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('HEAD_NOD', 1);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(TIMING.repeatWindowMs + 1000);
    c.handleStart(event('HEAD_NOD', 1));
    expect(c.state.level).toBe(1);
  });

  it('suppresses a re-announcement at the same level inside the cooldown', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    // Repeats raise the level 1, 2, 3 and then stay capped at 3.
    for (let i = 0; i < 3; i += 1) {
      const e = event('NO_FACE', 1);
      c.handleStart(e);
      c.handleEnd(e);
      vi.advanceTimersByTime(500);
    }
    expect(sinks.voice.speak).toHaveBeenCalledTimes(3);
    c.handleStart(event('NO_FACE', 1));
    expect(sinks.voice.speak).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(TIMING.cooldownMs);
    c.handleStart(event('NO_FACE', 1));
    expect(sinks.voice.speak).toHaveBeenCalledTimes(4);
  });

  it('repeats vibration while an alert is active', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('LOOK_AWAY', 1));
    expect(sinks.haptics.vibrate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(TIMING.vibrateRepeatMs + TIMING.tickMs);
    expect(sinks.haptics.vibrate.mock.calls.length).toBeGreaterThan(1);
  });

  it('applies settings to the sinks', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks, { settings: { volume: 0.5, voiceEnabled: false } });
    expect(sinks.alarm.setVolume).toHaveBeenCalledWith(0.5);
    expect(sinks.voice.setEnabled).toHaveBeenCalledWith(false);
    c.updateSettings({ vibrationEnabled: false });
    expect(sinks.haptics.setEnabled).toHaveBeenLastCalledWith(false);
  });

  it('reports state changes', () => {
    const sinks = makeSinks();
    const onChange = vi.fn();
    const c = new EscalationController(sinks, { onChange });
    const e = event('EYES_CLOSED', 2);
    c.handleStart(e);
    expect(onChange).toHaveBeenLastCalledWith({ level: 2, needsAcknowledge: false });
  });
});
