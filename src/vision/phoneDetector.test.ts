import type { Detection } from '@mediapipe/tasks-vision';
import { describe, expect, it } from 'vitest';
import type { PhoneBox } from '../detection/debug';
import { collectPhoneBoxes, hasPhone } from './phoneDetector';

function detection(name: string, score: number, withBox = true): Detection {
  return {
    categories: [{ categoryName: name, score, index: 0, displayName: '' }],
    boundingBox: withBox ? { originX: 10, originY: 20, width: 30, height: 40, angle: 0 } : undefined,
    keypoints: [],
  };
}

describe('collectPhoneBoxes', () => {
  it('keeps confident phones as pixel boxes with their score', () => {
    const out: PhoneBox[] = [];
    collectPhoneBoxes([detection('cell phone', 0.72), detection('cell phone', 0.4), detection('cup', 0.9)], out);
    expect(out).toEqual([{ x: 10, y: 20, width: 30, height: 40, score: 0.72 }]);
  });

  it('skips detections without a box', () => {
    const out: PhoneBox[] = [];
    collectPhoneBoxes([detection('cell phone', 0.9, false)], out);
    expect(out).toHaveLength(0);
  });

  it('agrees with hasPhone', () => {
    const list = [detection('cell phone', 0.6)];
    const out: PhoneBox[] = [];
    collectPhoneBoxes(list, out);
    expect(hasPhone(list)).toBe(out.length > 0);
  });
});
