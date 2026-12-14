import { describe, expect, it } from 'vitest';
import { redirectFor, type GuardState } from './guard';

const ready: GuardState = { signedIn: true, hasConsent: true, cameraActive: true, hasBaseline: true };

describe('redirectFor', () => {
  it('sends every screen except the sign-in screen to sign in until a driver is signed in', () => {
    const state = { ...ready, signedIn: false };
    for (const name of ['home', 'setup', 'calibrate', 'drive', 'live', 'history', 'settings', 'consent', 'summary', 'trip'] as const) {
      expect(redirectFor({ name }, state)).toEqual({ name: 'account' });
    }
    expect(redirectFor({ name: 'account' }, state)).toBeNull();
  });

  it('asks for sign in before consent', () => {
    expect(redirectFor({ name: 'home' }, { ...ready, signedIn: false, hasConsent: false })).toEqual({ name: 'account' });
  });

  it('shows the home screen instead of the sign-in screen once signed in', () => {
    expect(redirectFor({ name: 'account' }, ready)).toEqual({ name: 'home' });
  });

  it('sends every screen except consent to consent until it is accepted', () => {
    const state = { ...ready, hasConsent: false };
    expect(redirectFor({ name: 'home' }, state)).toEqual({ name: 'consent' });
    expect(redirectFor({ name: 'setup' }, state)).toEqual({ name: 'consent' });
    expect(redirectFor({ name: 'consent' }, state)).toBeNull();
  });

  it('requires an open camera for calibration and driving', () => {
    const state = { ...ready, cameraActive: false };
    expect(redirectFor({ name: 'calibrate' }, state)).toEqual({ name: 'setup' });
    expect(redirectFor({ name: 'drive' }, state)).toEqual({ name: 'setup' });
    expect(redirectFor({ name: 'setup' }, state)).toBeNull();
  });

  it('requires a calibration before driving', () => {
    expect(redirectFor({ name: 'drive' }, { ...ready, hasBaseline: false })).toEqual({ name: 'calibrate' });
    expect(redirectFor({ name: 'drive' }, ready)).toBeNull();
  });

  it('lets the live monitor open without a calibration or an open camera, but not without consent', () => {
    const state = { ...ready, cameraActive: false, hasBaseline: false };
    expect(redirectFor({ name: 'live' }, state)).toBeNull();
    expect(redirectFor({ name: 'live' }, { ...state, hasConsent: false })).toEqual({ name: 'consent' });
  });

  it('lets history and settings open without a camera', () => {
    const state = { ...ready, cameraActive: false, hasBaseline: false };
    expect(redirectFor({ name: 'history' }, state)).toBeNull();
    expect(redirectFor({ name: 'settings' }, state)).toBeNull();
  });
});
