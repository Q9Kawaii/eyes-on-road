import { describe, expect, it } from 'vitest';
import { BLUR_BEFORE_HIDE_MS, classifyHide } from './hideCause';

describe('classifyHide', () => {
  it('guesses another app when the window blurred just before and the screen lock was held', () => {
    expect(classifyHide({ wakeLockHeld: true, blurAgoMs: 200 })).toBe('other_app');
    expect(classifyHide({ wakeLockHeld: true, blurAgoMs: BLUR_BEFORE_HIDE_MS })).toBe('other_app');
  });

  it('guesses the screen turned off when nothing blurred and the lock was not held', () => {
    expect(classifyHide({ wakeLockHeld: false, blurAgoMs: null })).toBe('screen_off');
  });

  it('treats an old blur as no blur', () => {
    expect(classifyHide({ wakeLockHeld: false, blurAgoMs: BLUR_BEFORE_HIDE_MS + 1 })).toBe('screen_off');
  });

  it('cannot tell the other combinations apart', () => {
    expect(classifyHide({ wakeLockHeld: true, blurAgoMs: null })).toBe('unknown');
    expect(classifyHide({ wakeLockHeld: false, blurAgoMs: 100 })).toBe('unknown');
  });
});
