import { describe, expect, it } from 'vitest';
import {
  LEFT_EYE,
  MOUTH,
  RIGHT_EYE,
  computeFaceMetrics,
  eyeAspectRatio,
  gazeDirection,
  gazeOffScore,
  headPoseFromMatrix,
  interOcularDistance,
  mouthAspectRatio,
  type Point,
} from './metrics';

const DIMS = { width: 100, height: 100 };

function blankLandmarks(): Point[] {
  return Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 0 }));
}

/** Places an eye of width 0.10 with the given opening (normalised units). */
function placeEye(
  landmarks: Point[],
  indices: readonly [number, number, number, number, number, number],
  left: number,
  top: number,
  opening: number,
): void {
  const [p1, p2, p3, p4, p5, p6] = indices;
  landmarks[p1] = { x: left, y: top };
  landmarks[p4] = { x: left + 0.1, y: top };
  landmarks[p2] = { x: left + 0.03, y: top - opening / 2 };
  landmarks[p3] = { x: left + 0.07, y: top - opening / 2 };
  landmarks[p5] = { x: left + 0.07, y: top + opening / 2 };
  landmarks[p6] = { x: left + 0.03, y: top + opening / 2 };
}

function placeMouth(landmarks: Point[], opening: number): void {
  landmarks[MOUTH.leftCorner] = { x: 0.4, y: 0.7 };
  landmarks[MOUTH.rightCorner] = { x: 0.6, y: 0.7 };
  landmarks[MOUTH.upperInner] = { x: 0.5, y: 0.7 - opening / 2 };
  landmarks[MOUTH.lowerInner] = { x: 0.5, y: 0.7 + opening / 2 };
}

function rotationMatrix(axis: 'x' | 'y' | 'z', degrees: number): number[] {
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // Column-major 4x4.
  const rows: Record<typeof axis, number[][]> = {
    x: [
      [1, 0, 0],
      [0, c, -s],
      [0, s, c],
    ],
    y: [
      [c, 0, s],
      [0, 1, 0],
      [-s, 0, c],
    ],
    z: [
      [c, -s, 0],
      [s, c, 0],
      [0, 0, 1],
    ],
  };
  const r = rows[axis];
  const m = new Array<number>(16).fill(0);
  for (let col = 0; col < 3; col += 1) {
    for (let row = 0; row < 3; row += 1) {
      m[col * 4 + row] = r[row]?.[col] ?? 0;
    }
  }
  m[15] = 1;
  return m;
}

describe('eyeAspectRatio', () => {
  it('returns the expected ratio for an open eye', () => {
    const lm = blankLandmarks();
    placeEye(lm, LEFT_EYE, 0.2, 0.4, 0.03);
    expect(eyeAspectRatio(lm, LEFT_EYE, DIMS)).toBeCloseTo(0.3, 5);
  });

  it('drops toward zero when the eye closes', () => {
    const lm = blankLandmarks();
    placeEye(lm, RIGHT_EYE, 0.6, 0.4, 0.002);
    expect(eyeAspectRatio(lm, RIGHT_EYE, DIMS)).toBeCloseTo(0.02, 5);
  });

  it('accounts for the image aspect ratio', () => {
    const lm = blankLandmarks();
    placeEye(lm, LEFT_EYE, 0.2, 0.4, 0.03);
    const wide = eyeAspectRatio(lm, LEFT_EYE, { width: 200, height: 100 });
    expect(wide).toBeCloseTo(0.15, 5);
  });

  it('returns zero for a degenerate eye', () => {
    expect(eyeAspectRatio(blankLandmarks(), LEFT_EYE, DIMS)).toBe(0);
  });

  it('throws when landmarks are missing', () => {
    expect(() => eyeAspectRatio([], LEFT_EYE, DIMS)).toThrow(RangeError);
  });
});

describe('mouthAspectRatio', () => {
  it('is small at rest and large when yawning', () => {
    const lm = blankLandmarks();
    placeMouth(lm, 0.01);
    const rest = mouthAspectRatio(lm, DIMS);
    placeMouth(lm, 0.14);
    const yawn = mouthAspectRatio(lm, DIMS);
    expect(rest).toBeCloseTo(0.05, 5);
    expect(yawn).toBeCloseTo(0.7, 5);
  });
});

describe('interOcularDistance', () => {
  it('measures the outer corners in pixels', () => {
    const lm = blankLandmarks();
    lm[33] = { x: 0.3, y: 0.4 };
    lm[263] = { x: 0.7, y: 0.4 };
    expect(interOcularDistance(lm, { width: 640, height: 480 })).toBeCloseTo(256, 5);
  });
});

describe('headPoseFromMatrix', () => {
  it('returns zeros for the identity', () => {
    const pose = headPoseFromMatrix(rotationMatrix('x', 0));
    expect(pose.yaw).toBeCloseTo(0, 5);
    expect(pose.pitch).toBeCloseTo(0, 5);
    expect(pose.roll).toBeCloseTo(0, 5);
  });

  it('recovers yaw', () => {
    const pose = headPoseFromMatrix(rotationMatrix('y', 30));
    expect(pose.yaw).toBeCloseTo(30, 4);
    expect(pose.pitch).toBeCloseTo(0, 4);
  });

  it('recovers pitch magnitude with a negative sign for a rotation about +x', () => {
    const pose = headPoseFromMatrix(rotationMatrix('x', 20));
    expect(pose.pitch).toBeCloseTo(-20, 4);
    expect(pose.yaw).toBeCloseTo(0, 4);
  });

  it('recovers roll', () => {
    const pose = headPoseFromMatrix(rotationMatrix('z', 15));
    expect(pose.roll).toBeCloseTo(15, 4);
  });

  it('rejects malformed matrices', () => {
    expect(() => headPoseFromMatrix([1, 2, 3])).toThrow(RangeError);
  });
});

describe('gazeDirection', () => {
  const shape = (categoryName: string, score: number) => ({ categoryName, score });

  it('keeps the sign of each axis', () => {
    expect(gazeDirection([shape('eyeLookInLeft', 0.6), shape('eyeLookOutRight', 0.6), shape('eyeLookDownLeft', 0.2), shape('eyeLookDownRight', 0.2)])).toEqual({ h: -0.6, v: -0.2 });
    expect(gazeDirection([shape('eyeLookOutLeft', 0.4), shape('eyeLookInRight', 0.4)]).h).toBeCloseTo(0.4, 5);
  });
});

describe('gaze and head pitch conventions', () => {
  const shape = (categoryName: string, score: number) => ({ categoryName, score });

  it('gives a negative vertical gaze when eyeLookDown is high and a positive one for eyeLookUp', () => {
    expect(gazeDirection([shape('eyeLookDownLeft', 0.8), shape('eyeLookDownRight', 0.8)]).v).toBeCloseTo(-0.8, 5);
    expect(gazeDirection([shape('eyeLookUpLeft', 0.5), shape('eyeLookUpRight', 0.5)]).v).toBeCloseTo(0.5, 5);
  });

  it('gives a negative pitch for the head tipped down', () => {
    expect(headPoseFromMatrix(rotationMatrix('x', 30)).pitch).toBeLessThan(0);
    expect(headPoseFromMatrix(rotationMatrix('x', -30)).pitch).toBeGreaterThan(0);
  });
});

describe('gazeOffScore', () => {
  const shape = (categoryName: string, score: number) => ({ categoryName, score });

  it('is zero when no gaze blendshapes are active', () => {
    expect(gazeOffScore([])).toBe(0);
  });

  it('detects a sideways glance', () => {
    const score = gazeOffScore([
      shape('eyeLookOutLeft', 0.8),
      shape('eyeLookInRight', 0.8),
      shape('eyeLookInLeft', 0),
      shape('eyeLookOutRight', 0),
    ]);
    expect(score).toBeCloseTo(0.8, 5);
  });

  it('detects looking down', () => {
    const score = gazeOffScore([shape('eyeLookDownLeft', 0.7), shape('eyeLookDownRight', 0.5)]);
    expect(score).toBeCloseTo(0.6, 5);
  });

  it('cancels opposing horizontal components', () => {
    const score = gazeOffScore([shape('eyeLookOutLeft', 0.5), shape('eyeLookOutRight', 0.5)]);
    expect(score).toBeCloseTo(0, 5);
  });
});

describe('computeFaceMetrics', () => {
  it('combines the individual measurements', () => {
    const lm = blankLandmarks();
    placeEye(lm, LEFT_EYE, 0.2, 0.4, 0.03);
    placeEye(lm, RIGHT_EYE, 0.6, 0.4, 0.02);
    placeMouth(lm, 0.02);
    lm[263] = { x: 0.7, y: 0.4 };
    const metrics = computeFaceMetrics({
      landmarks: lm,
      matrix: rotationMatrix('y', 10),
      blendshapes: [
        { categoryName: 'jawOpen', score: 0.25 },
        { categoryName: 'eyeBlinkLeft', score: 0.2 },
        { categoryName: 'eyeBlinkRight', score: 0.4 },
        { categoryName: 'eyeLookDownLeft', score: 0.6 },
        { categoryName: 'eyeLookDownRight', score: 0.6 },
      ],
      dims: DIMS,
    });
    expect(metrics.earLeft).toBeCloseTo(0.3, 5);
    expect(metrics.earRight).toBeCloseTo(0.2, 5);
    expect(metrics.ear).toBeCloseTo(0.25, 5);
    expect(metrics.yaw).toBeCloseTo(10, 4);
    expect(metrics.jawOpen).toBe(0.25);
    expect(metrics.blinkLeft).toBe(0.2);
    expect(metrics.blinkRight).toBe(0.4);
    expect(metrics.blink).toBeCloseTo(0.3, 5);
    expect(metrics.gazeV).toBeCloseTo(-0.6, 5);
  });

  it('reports zero blink without blendshapes', () => {
    const lm = blankLandmarks();
    const metrics = computeFaceMetrics({ landmarks: lm, matrix: rotationMatrix('x', 0), blendshapes: [], dims: DIMS });
    expect(metrics.blink).toBe(0);
  });
});
