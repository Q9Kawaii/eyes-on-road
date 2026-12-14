import { describe, expect, it } from 'vitest';
import { CameraError, mapCameraError } from './errors';
import { classifyDevice } from './devices';
import { reconnectDelay } from './CameraManager';

describe('mapCameraError', () => {
  const cases: [string, string][] = [
    ['NotAllowedError', 'PermissionDenied'],
    ['NotFoundError', 'NotFound'],
    ['NotReadableError', 'InUse'],
    ['OverconstrainedError', 'Overconstrained'],
    ['SomethingElse', 'Unknown'],
  ];

  it.each(cases)('maps %s to %s', (name, kind) => {
    expect(mapCameraError({ name }).kind).toBe(kind);
  });

  it('passes CameraError through unchanged', () => {
    const error = new CameraError('InsecureContext');
    expect(mapCameraError(error)).toBe(error);
  });
});

describe('classifyDevice', () => {
  it('treats desktop cameras as webcams', () => {
    const device = classifyDevice({ deviceId: 'a', label: 'USB Camera' }, false);
    expect(device).toMatchObject({ source: 'webcam', facing: 'external' });
  });

  it('identifies phone front and rear cameras', () => {
    expect(classifyDevice({ deviceId: 'f', label: 'camera2 1, facing front' }, true)).toMatchObject({
      source: 'phone',
      facing: 'front',
    });
    expect(classifyDevice({ deviceId: 'b', label: 'camera2 0, facing back' }, true)).toMatchObject({
      source: 'phone',
      facing: 'rear',
    });
  });
});

describe('reconnectDelay', () => {
  it('backs off exponentially up to a cap', () => {
    expect([0, 1, 2, 3, 4, 10].map(reconnectDelay)).toEqual([500, 1000, 2000, 4000, 4000, 4000]);
  });
});
