import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertLevel, DetectionEvent, DetectionEventType } from '../detection/types';
import { EscalationController, TIMING, type AlertSinks } from './escalation';
import { POLICY } from './policy';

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

describe('level 1', () => {
  it('shows a banner only: no sound, voice, vibration or flash', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('LOOK_AWAY', 1);
    c.handleStart(e);
    expect(c.state.level).toBe(1);
    expect(sinks.alarm.play).not.toHaveBeenCalled();
    expect(sinks.voice.speak).not.toHaveBeenCalled();
    expect(sinks.haptics.vibrate).not.toHaveBeenCalled();
    expect(sinks.flash.show).not.toHaveBeenCalled();

    c.handleEnd(e);
    vi.advanceTimersByTime(TIMING.minPlayMs[1] + TIMING.tickMs);
    expect(c.state.level).toBe(0);
  });

  it('treats low light as a silent notice', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('LOW_LIGHT', 0));
    expect(c.state.level).toBe(1);
    expect(sinks.voice.speak).not.toHaveBeenCalled();
  });

  it('ignores other informational events', () => {
    const c = new EscalationController(makeSinks());
    c.handleStart(event('YAWN', 0));
    expect(c.state.level).toBe(0);
  });
});

describe('level 2', () => {
  it('sounds the alarm, flashes, vibrates and speaks, then stops after the minimum time', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('PHONE_USE', 2);
    c.handleStart(e);
    expect(sinks.alarm.play).toHaveBeenLastCalledWith(2);
    expect(sinks.flash.show).toHaveBeenLastCalledWith(2);
    expect(sinks.haptics.vibrate).toHaveBeenCalledWith(2);
    expect(sinks.voice.speak).toHaveBeenCalledWith('PHONE_USE', expect.any(Number));

    vi.advanceTimersByTime(500);
    c.handleEnd(e);
    expect(sinks.alarm.stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(TIMING.minPlayMs[2]);
    expect(sinks.alarm.stop).toHaveBeenCalledTimes(1);
    expect(sinks.flash.hide).toHaveBeenCalled();
    expect(c.state.level).toBe(0);
  });

  it('repeats vibration while the alarm sounds', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('PHONE_USE', 2));
    expect(sinks.haptics.vibrate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(TIMING.vibrateRepeatMs + TIMING.tickMs);
    expect(sinks.haptics.vibrate.mock.calls.length).toBeGreaterThan(1);
  });

  it('does not rise by persisting', () => {
    const c = new EscalationController(makeSinks());
    c.handleStart(event('PHONE_USE', 2));
    vi.advanceTimersByTime(120_000);
    expect(c.state.level).toBe(2);
  });
});

describe('cooldowns and limits', () => {
  it('stays quiet for a type for 30 s after its alert ended', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('LOOK_AWAY', 1);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(10_000);
    c.handleStart(event('LOOK_AWAY', 1));
    expect(c.state.level).toBe(0);

    vi.advanceTimersByTime(POLICY.cooldownMs);
    c.handleStart(event('LOOK_AWAY', 1));
    expect(c.state.level).toBe(1);
  });

  it('allows one audible alert per 10 s and shows the next one silently', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('PHONE_USE', 2);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(TIMING.minPlayMs[2] + TIMING.tickMs);
    expect(sinks.alarm.play).toHaveBeenCalledTimes(1);

    c.handleStart(event('NO_FACE', 2));
    expect(sinks.alarm.play).toHaveBeenCalledTimes(1);
    expect(sinks.voice.speak).toHaveBeenCalledTimes(1);
    expect(c.state.level).toBe(1);
  });

  it('sounds the next alert again after the limit passes', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('PHONE_USE', 2);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(POLICY.audibleGapMs + 1000);
    c.handleStart(event('NO_FACE', 2));
    expect(sinks.alarm.play).toHaveBeenCalledTimes(2);
  });

  it('speaks a type at most once per minute', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('MICROSLEEP', 3);
    c.handleStart(first);
    c.handleEnd(first);
    c.observe(true);
    vi.advanceTimersByTime(POLICY.recoverMs + 100);
    c.handleStart(event('MICROSLEEP', 3));
    expect(sinks.voice.speak).toHaveBeenCalledTimes(1);
  });
});

describe('level 3', () => {
  it('sounds the siren for a microsleep and speaks once', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('MICROSLEEP', 3));
    expect(c.state).toEqual({ level: 3, silenced: false });
    expect(sinks.alarm.play).toHaveBeenLastCalledWith(3);
    expect(sinks.voice.speak).toHaveBeenCalledWith('MICROSLEEP', expect.any(Number));
  });

  it('ignores the audible limit for a microsleep', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('PHONE_USE', 2));
    c.handleStart(event('MICROSLEEP', 3));
    expect(sinks.alarm.play).toHaveBeenLastCalledWith(3);
  });

  it('keeps sounding after the event ends until the driver looks recovered', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('MICROSLEEP', 3);
    c.handleStart(e);
    c.handleEnd(e);
    vi.advanceTimersByTime(60_000);
    expect(c.state.level).toBe(3);
    expect(sinks.alarm.stop).not.toHaveBeenCalled();
  });

  it('stops by itself after eyes are open and the face is forward for 1.5 s', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const e = event('MICROSLEEP', 3);
    c.handleStart(e);
    c.handleEnd(e);

    c.observe(true);
    vi.advanceTimersByTime(POLICY.recoverMs - 200);
    c.observe(true);
    expect(c.state.level).toBe(3);

    vi.advanceTimersByTime(300);
    c.observe(true);
    expect(c.state.level).toBe(0);
    expect(sinks.alarm.stop).toHaveBeenCalledTimes(1);
  });

  it('restarts the recovery time when the driver looks away or closes the eyes again', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('MICROSLEEP', 3));
    c.observe(true);
    vi.advanceTimersByTime(1200);
    c.observe(false);
    c.observe(true);
    vi.advanceTimersByTime(1200);
    c.observe(true);
    expect(c.state.level).toBe(3);
    vi.advanceTimersByTime(400);
    c.observe(true);
    expect(c.state.level).toBe(0);
  });

  it('raises the second level 2 drowsiness alert within five minutes to level 3', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    const first = event('EYES_CLOSED', 2);
    c.handleStart(first);
    c.handleEnd(first);
    vi.advanceTimersByTime(60_000);
    c.handleStart(event('HEAD_NOD', 2));
    expect(c.state.level).toBe(3);
  });

  it('silences the siren for 30 s with one tap and then resumes', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('MICROSLEEP', 3));
    c.silence();
    expect(sinks.alarm.stop).toHaveBeenCalledTimes(1);
    expect(c.state).toEqual({ level: 3, silenced: true });

    vi.advanceTimersByTime(POLICY.silenceMs - 1000);
    expect(sinks.alarm.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000 + TIMING.tickMs);
    expect(sinks.alarm.play).toHaveBeenCalledTimes(2);
    expect(c.state).toEqual({ level: 3, silenced: false });
  });

  it('ignores a silence request when no siren is sounding', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.silence();
    expect(sinks.alarm.stop).not.toHaveBeenCalled();
    expect(c.state.silenced).toBe(false);
  });

  it('does not carry a silence over to the next microsleep', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('MICROSLEEP', 3));
    c.silence();
    c.observe(true);
    vi.advanceTimersByTime(POLICY.recoverMs + 100);
    c.observe(true);
    expect(c.state.level).toBe(0);

    c.observe(false);
    c.handleStart(event('MICROSLEEP', 3));
    expect(c.state).toEqual({ level: 3, silenced: false });
  });
});

describe('settings and state', () => {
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
    c.handleStart(event('PHONE_USE', 2));
    expect(onChange).toHaveBeenLastCalledWith({ level: 2, silenced: false });
  });

  it('resets everything', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('MICROSLEEP', 3));
    c.reset();
    expect(c.state.level).toBe(0);
    expect(sinks.alarm.stop).toHaveBeenCalled();
  });
});

describe('phone removed from the stand', () => {
  it('shows a banner and speaks, without the alarm, flash or vibration', () => {
    const sinks = makeSinks();
    const c = new EscalationController(sinks);
    c.handleStart(event('DEVICE_REMOVED', 2));
    expect(c.state.level).toBe(1);
    expect(sinks.voice.speak).toHaveBeenCalledWith('DEVICE_REMOVED', expect.any(Number));
    expect(sinks.alarm.play).not.toHaveBeenCalled();
    expect(sinks.flash.show).not.toHaveBeenCalled();
    expect(sinks.haptics.vibrate).not.toHaveBeenCalled();
  });
});
