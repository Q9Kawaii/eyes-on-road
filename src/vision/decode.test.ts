import { describe, expect, it } from 'vitest';
import { FrameDecoder, decodePhoneBoxes } from './decode';
import { BLENDSHAPE_NAMES, type VisionFrame } from './protocol';
import { LEFT_EYE, MOUTH, RIGHT_EYE } from './metrics';
import type { PhoneBox } from '../detection/debug';

const COUNT = 478;

function frame(overrides: Partial<VisionFrame> = {}): VisionFrame {
  const landmarks = new Float32Array(COUNT * 3);
  const set = (i: number, x: number, y: number) => {
    landmarks[i * 3] = x;
    landmarks[i * 3 + 1] = y;
  };
  // Both eyes 0.1 wide and 0.04 open.
  for (const [indices, left] of [[LEFT_EYE, 0.3], [RIGHT_EYE, 0.6]] as const) {
    const [p1, p2, p3, p4, p5, p6] = indices;
    set(p1, left, 0.4);
    set(p4, left + 0.1, 0.4);
    set(p2, left + 0.03, 0.38);
    set(p3, left + 0.07, 0.38);
    set(p5, left + 0.07, 0.42);
    set(p6, left + 0.03, 0.42);
  }
  set(MOUTH.leftCorner, 0.4, 0.7);
  set(MOUTH.rightCorner, 0.6, 0.7);
  set(MOUTH.upperInner, 0.5, 0.69);
  set(MOUTH.lowerInner, 0.5, 0.71);
  const matrix = new Float32Array(16);
  matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
  const blendshapes = new Float32Array(BLENDSHAPE_NAMES.length);
  blendshapes[0] = 0.7;
  return { landmarks, matrix, blendshapes, phone: null, inferenceMs: 5, ...overrides };
}

describe('FrameDecoder', () => {
  it('computes the same measurements from typed arrays', () => {
    const decoder = new FrameDecoder();
    const face = decoder.face(frame(), 100, 100);
    expect(face).not.toBeNull();
    // Opening 0.04 over a width of 0.1.
    expect(face?.ear).toBeCloseTo(0.4, 1);
    expect(face?.jawOpen).toBeCloseTo(0.7, 5);
    expect(face?.yaw).toBeCloseTo(0, 5);
    expect(decoder.landmarks).toHaveLength(COUNT);
  });

  it('returns null without a face', () => {
    const decoder = new FrameDecoder();
    expect(decoder.face(frame({ landmarks: null, matrix: null }), 100, 100)).toBeNull();
  });

  it('reuses the landmark objects between frames', () => {
    const decoder = new FrameDecoder();
    decoder.face(frame(), 100, 100);
    const first = decoder.landmarks[LEFT_EYE[0]];
    decoder.face(frame(), 100, 100);
    expect(decoder.landmarks[LEFT_EYE[0]]).toBe(first);
  });

  it('is not sensitive to the size of the analysed frame', () => {
    const decoder = new FrameDecoder();
    const small = decoder.face(frame(), 320, 240);
    const large = decoder.face(frame(), 640, 480);
    expect(small?.ear).toBeCloseTo(large?.ear ?? 0, 5);
  });
});

describe('decodePhoneBoxes', () => {
  it('scales fractional boxes to video pixels and reports the best score', () => {
    const boxes: PhoneBox[] = [];
    const best = decodePhoneBoxes(
      frame({ phone: new Float32Array([0.5, 0.25, 0.1, 0.2, 0.8, 0.1, 0.1, 0.1, 0.1, 0.6]) }),
      640,
      480,
      boxes,
    );
    expect(best).toBeCloseTo(0.8, 5);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]?.x).toBeCloseTo(320, 3);
    expect(boxes[0]?.y).toBeCloseTo(120, 3);
    expect(boxes[0]?.width).toBeCloseTo(64, 3);
    expect(boxes[0]?.height).toBeCloseTo(96, 3);
  });

  it('clears the boxes when the check found nothing or did not run', () => {
    const boxes: PhoneBox[] = [{ x: 1, y: 1, width: 1, height: 1, score: 1 }];
    expect(decodePhoneBoxes(frame({ phone: new Float32Array(0) }), 640, 480, boxes)).toBe(0);
    expect(boxes).toHaveLength(0);
    boxes.push({ x: 1, y: 1, width: 1, height: 1, score: 1 });
    expect(decodePhoneBoxes(frame({ phone: null }), 640, 480, boxes)).toBe(0);
    expect(boxes).toHaveLength(0);
  });
});
