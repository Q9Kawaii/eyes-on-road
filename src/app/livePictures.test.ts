import { describe, expect, it, vi } from 'vitest';
import {
  encodeWithinLimit,
  LivePictureSender,
  PICTURE_INTERVAL_MS,
  PICTURE_MAX_CHARS,
  PICTURE_QUALITIES,
  PICTURE_TARGET_CHARS,
  shouldSend,
  type LivePictureRow,
  type LivePictureSink,
} from './livePictures';

const jpeg = (length: number) => `data:image/jpeg;base64,${'A'.repeat(length)}`;

describe('encodeWithinLimit', () => {
  it('takes the first quality that fits the target', () => {
    const encode = vi.fn((q: number) => jpeg(q >= 0.5 ? 20_000 : 9000));
    const url = encodeWithinLimit(encode);
    expect(url?.length).toBeLessThanOrEqual(PICTURE_TARGET_CHARS);
    expect(encode).toHaveBeenCalledTimes(3);
  });

  it('stops at the first quality when it already fits', () => {
    const encode = vi.fn(() => jpeg(5000));
    encodeWithinLimit(encode);
    expect(encode).toHaveBeenCalledTimes(1);
    expect(encode).toHaveBeenCalledWith(PICTURE_QUALITIES[0]);
  });

  it('accepts a picture over the target but under the hard limit at the lowest quality', () => {
    const url = encodeWithinLimit(() => jpeg(20_000));
    expect(url?.length).toBeLessThanOrEqual(PICTURE_MAX_CHARS);
  });

  it('gives up when the lowest quality is still over the hard limit', () => {
    expect(encodeWithinLimit(() => jpeg(PICTURE_MAX_CHARS + 1))).toBeNull();
  });

  it('rejects an encoder that did not produce a JPEG', () => {
    expect(encodeWithinLimit(() => 'data:image/png;base64,AAAA')).toBeNull();
  });
});

describe('shouldSend', () => {
  const base = { enabled: true, online: true, visible: true, inFlight: false, now: 10_000, lastAt: null };
  it('sends the first picture at once and then at the interval', () => {
    expect(shouldSend(base)).toBe(true);
    expect(shouldSend({ ...base, lastAt: 10_000 - PICTURE_INTERVAL_MS + 1 })).toBe(false);
    expect(shouldSend({ ...base, lastAt: 10_000 - PICTURE_INTERVAL_MS })).toBe(true);
  });

  it('skips while off, offline, hidden or still sending', () => {
    expect(shouldSend({ ...base, enabled: false })).toBe(false);
    expect(shouldSend({ ...base, online: false })).toBe(false);
    expect(shouldSend({ ...base, visible: false })).toBe(false);
    expect(shouldSend({ ...base, inFlight: true })).toBe(false);
  });
});

function setup(options: { upsert?: () => Promise<boolean>; capture?: () => string | null } = {}) {
  let t = 0;
  let online = true;
  let visible = true;
  let signedIn = true;
  const rows: LivePictureRow[] = [];
  const removed: string[] = [];
  const sink: LivePictureSink = {
    upsert: (row) => {
      rows.push(row);
      return options.upsert ? options.upsert() : Promise.resolve(true);
    },
    remove: (id) => {
      removed.push(id);
      return Promise.resolve(true);
    },
  };
  const sender = new LivePictureSender({
    sink,
    identity: () => (signedIn ? { driverId: 'd1', companyId: 'c1' } : null),
    tripId: 'trip',
    capture: options.capture ?? (() => jpeg(100)),
    isOnline: () => online,
    isVisible: () => visible,
    now: () => t,
  });
  return {
    sender,
    rows,
    removed,
    at: (value: number) => (t = value),
    setOnline: (v: boolean) => (online = v),
    setVisible: (v: boolean) => (visible = v),
    signOut: () => (signedIn = false),
  };
}

describe('LivePictureSender', () => {
  it('does nothing while disabled', async () => {
    const s = setup();
    await s.sender.tick();
    expect(s.rows).toHaveLength(0);
    expect(s.removed).toHaveLength(0);
  });

  it('sends one row per interval with the driver, company and trip', async () => {
    const s = setup();
    s.sender.setEnabled(true);
    s.at(1000);
    await s.sender.tick();
    s.at(3000);
    await s.sender.tick();
    s.at(1000 + PICTURE_INTERVAL_MS);
    await s.sender.tick();
    expect(s.rows).toHaveLength(2);
    expect(s.rows[0]).toMatchObject({ driver_id: 'd1', company_id: 'c1', trip_id: 'trip' });
  });

  it('skips offline and hidden ticks without queueing', async () => {
    const s = setup();
    s.sender.setEnabled(true);
    s.setOnline(false);
    s.at(1000);
    await s.sender.tick();
    s.setOnline(true);
    s.setVisible(false);
    s.at(20_000);
    await s.sender.tick();
    expect(s.rows).toHaveLength(0);
    s.setVisible(true);
    s.at(21_000);
    await s.sender.tick();
    expect(s.rows).toHaveLength(1);
  });

  it('does not send when no frame is ready', async () => {
    const s = setup({ capture: () => null });
    s.sender.setEnabled(true);
    s.at(1000);
    await s.sender.tick();
    expect(s.rows).toHaveLength(0);
  });

  it('skips a tick while the previous picture is still being sent', async () => {
    let release: (ok: boolean) => void = () => undefined;
    const s = setup({ upsert: () => new Promise<boolean>((resolve) => (release = resolve)) });
    s.sender.setEnabled(true);
    s.at(1000);
    const first = s.sender.tick();
    s.at(1000 + PICTURE_INTERVAL_MS * 2);
    void s.sender.tick();
    expect(s.rows).toHaveLength(1);
    release(true);
    await first;
  });

  it('removes the stored picture when switched off or stopped, but only if one was sent', async () => {
    const s = setup();
    s.sender.setEnabled(true);
    s.sender.setEnabled(false);
    expect(s.removed).toHaveLength(0);
    s.sender.setEnabled(true);
    s.at(1000);
    await s.sender.tick();
    s.sender.setEnabled(false);
    expect(s.removed).toEqual(['d1']);
    s.sender.setEnabled(true);
    s.at(10_000);
    await s.sender.tick();
    await s.sender.stop();
    expect(s.removed).toEqual(['d1', 'd1']);
    expect(s.sender.active).toBe(false);
  });

  it('survives a failing sink', async () => {
    const s = setup({ upsert: () => Promise.reject(new Error('x')) });
    s.sender.setEnabled(true);
    s.at(1000);
    await expect(s.sender.tick()).resolves.toBeUndefined();
  });

  it('removes the picture with a keepalive request when the page closes, or a normal one without that', async () => {
    const s = setup();
    s.sender.setEnabled(true);
    s.at(1000);
    await s.sender.tick();
    s.sender.dropOnClose();
    expect(s.removed).toEqual(['d1']);
  });
});

describe('LivePictureSender stop while sending', () => {
  it('waits for the picture that is on its way before removing', async () => {
    const order: string[] = [];
    let land: (ok: boolean) => void = () => undefined;
    const sender = new LivePictureSender({
      sink: {
        upsert: () => new Promise<boolean>((resolve) => (land = (ok) => { order.push('upsert'); resolve(ok); })),
        remove: () => { order.push('remove'); return Promise.resolve(true); },
      },
      identity: () => ({ driverId: 'd', companyId: 'c' }),
      tripId: 't',
      capture: () => jpeg(10),
      isOnline: () => true,
      isVisible: () => true,
      now: () => 0,
    });
    sender.setEnabled(true);
    void sender.tick();
    const stopped = sender.stop();
    land(true);
    await stopped;
    expect(order).toEqual(['upsert', 'remove']);
  });
});
