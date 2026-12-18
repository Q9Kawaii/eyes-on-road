import { describe, expect, it } from 'vitest';
import { CALL_CLEAR_HOLD_MS, CALL_DEBOUNCE_MS, CallInference, callMetrics, hiddenTogetherWithAudio } from './callInference';

describe('CallInference', () => {
  it('ignores a signal shorter than the debounce', () => {
    const c = new CallInference();
    expect(c.set('camera_muted', true, 1000)).toBeNull();
    expect(c.tick(1000 + CALL_DEBOUNCE_MS - 1)).toBeNull();
    expect(c.set('camera_muted', false, 1000 + CALL_DEBOUNCE_MS - 1)).toBeNull();
    expect(c.tick(10_000)).toBeNull();
    expect(c.open).toBe(false);
  });

  it('starts at the time the signal began once it has lasted long enough', () => {
    const c = new CallInference();
    c.set('camera_muted', true, 1000);
    const start = c.tick(1000 + CALL_DEBOUNCE_MS);
    expect(start).toEqual({ kind: 'start', at: 1000, signals: ['camera_muted'] });
    expect(c.open).toBe(true);
    expect(c.tick(9000)).toBeNull();
  });

  it('ends when every signal has cleared, at the time they cleared', () => {
    const c = new CallInference();
    c.set('camera_muted', true, 0);
    c.tick(CALL_DEBOUNCE_MS);
    c.set('audio_interrupted', true, 3000);
    expect(c.set('camera_muted', false, 5000)).toBeNull();
    expect(c.set('audio_interrupted', false, 8000)).toBeNull();
    const end = c.tick(8000 + CALL_CLEAR_HOLD_MS);
    expect(end).toEqual({ kind: 'end', at: 8000, startedAt: 0, durationMs: 8000, signals: ['camera_muted', 'audio_interrupted'] });
    expect(c.open).toBe(false);
  });

  it('keeps one call across a short flicker', () => {
    const c = new CallInference();
    c.set('camera_muted', true, 0);
    c.tick(CALL_DEBOUNCE_MS);
    c.set('camera_muted', false, 4000);
    c.set('camera_muted', true, 4000 + CALL_CLEAR_HOLD_MS - 100);
    expect(c.tick(10_000)).toBeNull();
    expect(c.open).toBe(true);
  });

  it('can start again after an end, with fresh signals', () => {
    const c = new CallInference();
    c.set('camera_ended', true, 0);
    c.tick(CALL_DEBOUNCE_MS);
    c.set('camera_ended', false, 3000);
    c.tick(3000 + CALL_CLEAR_HOLD_MS);
    c.set('hidden_with_audio', true, 20_000);
    const start = c.tick(20_000 + CALL_DEBOUNCE_MS);
    expect(start).toEqual({ kind: 'start', at: 20_000, signals: ['hidden_with_audio'] });
  });

  it('reports a suspected call before the debounce has passed', () => {
    const c = new CallInference();
    expect(c.suspected).toBe(false);
    c.set('camera_muted', true, 0);
    expect(c.suspected).toBe(true);
    expect(c.open).toBe(false);
  });

  it('clearAll drops pending signals', () => {
    const c = new CallInference();
    c.set('audio_interrupted', true, 0);
    c.clearAll(500);
    expect(c.suspected).toBe(false);
    expect(c.tick(5000)).toBeNull();
  });

  it('finish closes an open call at the given time and ignores a closed one', () => {
    const c = new CallInference();
    expect(c.finish(100)).toBeNull();
    c.set('camera_muted', true, 0);
    c.tick(CALL_DEBOUNCE_MS);
    expect(c.finish(6000)).toEqual({ kind: 'end', at: 6000, startedAt: 0, durationMs: 6000, signals: ['camera_muted'] });
    expect(c.open).toBe(false);
  });
});

describe('hiddenTogetherWithAudio', () => {
  it('matches a hide and an interruption close together in either order', () => {
    expect(hiddenTogetherWithAudio(1000, 1400)).toBe(true);
    expect(hiddenTogetherWithAudio(1400, 1000)).toBe(true);
    expect(hiddenTogetherWithAudio(1000, 5000)).toBe(false);
    expect(hiddenTogetherWithAudio(null, 1000)).toBe(false);
    expect(hiddenTogetherWithAudio(1000, null)).toBe(false);
  });
});

describe('callMetrics', () => {
  it('lists the signals as short text', () => {
    expect(callMetrics(['camera_muted', 'audio_interrupted'])).toEqual({ signals: 'camera_muted,audio_interrupted', signalCount: 2 });
  });
});
