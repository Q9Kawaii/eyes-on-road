import { describe, expect, it, vi } from 'vitest';
import type { DbLivePicture } from '../../../src/shared/dbTypes';
import { isImageDataUrl, isPictureStale, mergePicture, pictureAgeMs, pictureCaption, PictureFeed, type PictureChange, type PictureSource } from './livePictures';

const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const NOW = Date.parse('2026-03-10T09:30:30Z');

function pic(driver: string, takenAt: string, image = IMAGE): DbLivePicture {
  return { driver_id: driver, company_id: 'c', trip_id: 't', image, taken_at: takenAt };
}

describe('staleness', () => {
  it('is fresh up to 15 seconds and stale after', () => {
    expect(isPictureStale('2026-03-10T09:30:20Z', NOW)).toBe(false);
    expect(isPictureStale('2026-03-10T09:30:15Z', NOW)).toBe(false);
    expect(isPictureStale('2026-03-10T09:30:14Z', NOW)).toBe(true);
    expect(isPictureStale('garbage', NOW)).toBe(true);
  });

  it('never reports a negative age', () => {
    expect(pictureAgeMs('2026-03-10T09:31:00Z', NOW)).toBe(0);
    expect(pictureAgeMs('garbage', NOW)).toBeNull();
  });

  it('words the age', () => {
    expect(pictureCaption('2026-03-10T09:30:23Z', NOW)).toBe('taken 7 s ago');
    expect(pictureCaption('2026-03-10T09:28:00Z', NOW)).toBe('taken 2 min ago');
    expect(pictureCaption('2026-03-10T07:00:00Z', NOW)).toBe('taken 2 h ago');
    expect(pictureCaption('garbage', NOW)).toBe('taken at an unknown time');
  });
});

describe('mergePicture', () => {
  it('keeps only the latest picture per driver', () => {
    const rows = new Map<string, DbLivePicture>();
    expect(mergePicture(rows, pic('a', '2026-03-10T09:30:00Z'))).toBe(true);
    expect(mergePicture(rows, pic('a', '2026-03-10T09:29:00Z'))).toBe(false);
    expect(mergePicture(rows, pic('a', '2026-03-10T09:30:05Z'))).toBe(true);
    expect(rows.size).toBe(1);
    expect(rows.get('a')?.taken_at).toBe('2026-03-10T09:30:05Z');
  });

  it('refuses anything that is not an image data URL', () => {
    expect(isImageDataUrl('https://example.com/x.jpg')).toBe(false);
    expect(isImageDataUrl('data:text/html;base64,AAAA')).toBe(false);
    expect(isImageDataUrl(IMAGE)).toBe(true);
    expect(mergePicture(new Map(), pic('a', '2026-03-10T09:30:00Z', 'javascript:alert(1)'))).toBe(false);
  });
});

describe('PictureFeed', () => {
  it('loads, then follows changes and deletes', async () => {
    let push: (c: PictureChange) => void = () => undefined;
    const source: PictureSource = {
      fetch: () => Promise.resolve([pic('a', '2026-03-10T09:30:00Z')]),
      subscribe: (onChange, onState) => {
        push = onChange;
        onState('live');
        return () => undefined;
      },
    };
    const feed = new PictureFeed(source);
    const changed = vi.fn();
    feed.onChange(changed);
    feed.start();
    await vi.waitFor(() => expect(feed.get('a')).toBeDefined());
    push({ kind: 'upsert', row: pic('a', '2026-03-10T09:30:10Z') });
    expect(feed.get('a')?.taken_at).toBe('2026-03-10T09:30:10Z');
    push({ kind: 'delete', driverId: 'a' });
    expect(feed.get('a')).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(3);
    feed.dispose();
  });
});
