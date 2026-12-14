import { describe, expect, it } from 'vitest';
import type { LandmarkPoint } from '../../detection/debug';
import { computeViewport, headDirection, landmarkBounds, toCanvasX, toCanvasY, type Bounds, type Direction } from './geometry';

describe('computeViewport', () => {
  it('maps a video onto a canvas of the same aspect without offsets', () => {
    const vp = computeViewport(640, 480, 320, 240, false);
    expect(vp.scale).toBe(0.5);
    expect(vp.offsetX).toBe(0);
    expect(toCanvasX(vp, 640)).toBe(320);
    expect(toCanvasY(vp, 480)).toBe(240);
  });

  it('crops the sides of a wide video shown in a squarer canvas, as object-fit cover does', () => {
    const vp = computeViewport(640, 360, 300, 300, false);
    expect(vp.scale).toBeCloseTo(300 / 360);
    expect(vp.offsetX).toBeLessThan(0);
    expect(toCanvasX(vp, 320)).toBeCloseTo(150);
  });

  it('mirrors horizontally around the canvas centre', () => {
    const vp = computeViewport(640, 480, 640, 480, true);
    expect(toCanvasX(vp, 0)).toBe(640);
    expect(toCanvasX(vp, 640)).toBe(0);
    expect(toCanvasX(vp, 320)).toBe(320);
  });

  it('falls back to a unit scale before the video has a size', () => {
    expect(computeViewport(0, 0, 100, 100, false).scale).toBe(1);
  });
});

describe('landmarkBounds', () => {
  it('finds the extremes', () => {
    const into: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const points: LandmarkPoint[] = [{ x: 0.4, y: 0.3 }, { x: 0.7, y: 0.2 }, { x: 0.5, y: 0.9 }];
    expect(landmarkBounds(points, into)).toBe(true);
    expect(into).toEqual({ minX: 0.4, minY: 0.2, maxX: 0.7, maxY: 0.9 });
  });

  it('reports no bounds for an empty list', () => {
    expect(landmarkBounds([], { minX: 0, minY: 0, maxX: 0, maxY: 0 })).toBe(false);
  });
});

describe('headDirection', () => {
  function pointsWithNose(noseX: number, noseY: number): LandmarkPoint[] {
    const pts: LandmarkPoint[] = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
    pts[33] = { x: 0.4, y: 0.4 };
    pts[263] = { x: 0.6, y: 0.4 };
    pts[1] = { x: noseX, y: noseY };
    return pts;
  }

  it('is near zero when facing forward', () => {
    const out: Direction = { dx: 9, dy: 9 };
    // Eye line at y 0.4 with a 0.2 spacing: a forward nose sits about 0.62 spacings lower.
    expect(headDirection(pointsWithNose(0.5, 0.4 + 0.2 * 0.62), 100, 100, out)).toBe(true);
    expect(out.dx).toBeCloseTo(0);
    expect(out.dy).toBeCloseTo(0);
  });

  it('leans toward the side the nose moves to', () => {
    const out: Direction = { dx: 0, dy: 0 };
    headDirection(pointsWithNose(0.58, 0.4 + 0.2 * 0.62), 100, 100, out);
    expect(out.dx).toBeGreaterThan(0.3);
    headDirection(pointsWithNose(0.42, 0.4 + 0.2 * 0.62), 100, 100, out);
    expect(out.dx).toBeLessThan(-0.3);
  });

  it('rejects landmarks that are too close together', () => {
    const pts = pointsWithNose(0.5, 0.5);
    pts[263] = { x: 0.4, y: 0.4 };
    expect(headDirection(pts, 100, 100, { dx: 0, dy: 0 })).toBe(false);
  });
});
