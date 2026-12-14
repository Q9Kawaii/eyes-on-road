import { describe, expect, it } from 'vitest';
import type { FaceMetrics } from '../detection/types';
import { allChecksPass, evaluateMount, type MountInput } from './mountChecks';

function face(overrides: Partial<FaceMetrics> = {}): FaceMetrics {
  return {
    ear: 0.3,
    earLeft: 0.3,
    earRight: 0.3,
    mar: 0.1,
    jawOpen: 0.05,
    yaw: 0,
    pitch: 0,
    roll: 0,
    gazeOff: 0,
    gazeH: 0,
    gazeV: 0,
    interOcularPx: 100,
    blinkLeft: 0.05,
    blinkRight: 0.05,
    blink: 0.05,
    ...overrides,
  };
}

function input(overrides: Partial<MountInput> = {}): MountInput {
  return { face: face(), center: { x: 0.5, y: 0.4 }, luminance: 120, frameWidth: 640, ...overrides };
}

function result(checks: ReturnType<typeof evaluateMount>, id: string) {
  const found = checks.find((c) => c.id === id);
  if (!found) throw new Error(`missing check ${id}`);
  return found;
}

describe('evaluateMount', () => {
  it('passes every check for a well placed camera', () => {
    expect(allChecksPass(evaluateMount(input()))).toBe(true);
  });

  it('fails everything that needs a face when none is detected', () => {
    const checks = evaluateMount(input({ face: null, center: null }));
    expect(result(checks, 'face').ok).toBe(false);
    expect(result(checks, 'centered').ok).toBe(false);
    expect(result(checks, 'distance').ok).toBe(false);
    expect(result(checks, 'straight').ok).toBe(false);
    expect(result(checks, 'lighting').ok).toBe(true);
  });

  it('flags a face outside the middle of the frame', () => {
    const checks = evaluateMount(input({ center: { x: 0.9, y: 0.4 } }));
    expect(result(checks, 'centered').ok).toBe(false);
  });

  it('explains whether the camera is too near or too far', () => {
    const far = result(evaluateMount(input({ face: face({ interOcularPx: 30 }) })), 'distance');
    const near = result(evaluateMount(input({ face: face({ interOcularPx: 260 }) })), 'distance');
    expect(far.ok).toBe(false);
    expect(far.hint).toMatch(/closer/);
    expect(near.ok).toBe(false);
    expect(near.hint).toMatch(/further/);
  });

  it('scales the distance range with the frame width', () => {
    const checks = evaluateMount(input({ face: face({ interOcularPx: 150 }), frameWidth: 1280 }));
    expect(result(checks, 'distance').ok).toBe(true);
  });

  it('flags dark and over-bright scenes', () => {
    expect(result(evaluateMount(input({ luminance: 20 })), 'lighting').hint).toMatch(/dark/);
    expect(result(evaluateMount(input({ luminance: 240 })), 'lighting').hint).toMatch(/bright/);
    expect(result(evaluateMount(input({ luminance: null })), 'lighting').ok).toBe(false);
  });

  it('flags a head turned too far', () => {
    expect(result(evaluateMount(input({ face: face({ yaw: 25 }) })), 'straight').ok).toBe(false);
    expect(result(evaluateMount(input({ face: face({ pitch: -30 }) })), 'straight').ok).toBe(false);
  });
});
