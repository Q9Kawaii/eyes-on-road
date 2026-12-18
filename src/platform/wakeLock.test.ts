import { describe, expect, it, vi } from 'vitest';
import type { KeepAwake } from './keepAwakeVideo';
import { FALLBACK_AFTER_FAILURES, HIDE_GRACE_MS, WAKE_RETRY_MS, WakeLockManager, type SentinelLike, type WakeLockEnv } from './wakeLock';

class FakeSentinel implements SentinelLike {
  released = false;
  private listeners: (() => void)[] = [];
  addEventListener(_type: 'release', listener: () => void): void {
    this.listeners.push(listener);
  }
  async release(): Promise<void> {
    this.system();
  }
  /** The system releases the lock. */
  system(): void {
    if (this.released) return;
    this.released = true;
    for (const listener of this.listeners) listener();
  }
}

class FakeVideo implements KeepAwake {
  playing = false;
  starts = 0;
  allow = true;
  async start(): Promise<boolean> {
    this.starts += 1;
    this.playing = this.allow;
    return this.allow;
  }
  stop(): void {
    this.playing = false;
  }
}

function setup(options: { api?: boolean; fail?: number; video?: boolean } = {}) {
  const sentinels: FakeSentinel[] = [];
  let remainingFailures = options.fail ?? 0;
  let visible = true;
  let time = 0;
  const visibilityListeners: (() => void)[] = [];
  const gestureListeners: (() => void)[] = [];
  const timers: (() => void)[] = [];
  const request = vi.fn(async () => {
    if (remainingFailures > 0) {
      remainingFailures -= 1;
      throw new Error('NotAllowedError');
    }
    const sentinel = new FakeSentinel();
    sentinels.push(sentinel);
    return sentinel;
  });
  const fallback = options.video === false ? null : new FakeVideo();
  const env: WakeLockEnv = {
    request: options.api === false ? null : request,
    visible: () => visible,
    now: () => time,
    onVisibilityChange: (l) => {
      visibilityListeners.push(l);
      return () => visibilityListeners.splice(visibilityListeners.indexOf(l), 1);
    },
    onGesture: (l) => {
      gestureListeners.push(l);
      return () => gestureListeners.splice(gestureListeners.indexOf(l), 1);
    },
    every: (_ms, task) => {
      timers.push(task);
      return () => timers.splice(timers.indexOf(task), 1);
    },
    fallback,
  };
  const changes: boolean[] = [];
  const manager = new WakeLockManager((held) => changes.push(held), env);
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    manager,
    request,
    sentinels,
    fallback,
    changes,
    flush,
    tick: async () => {
      for (const task of [...timers]) task();
      await flush();
    },
    gesture: async () => {
      for (const l of [...gestureListeners]) l();
      await flush();
    },
    setVisible: async (value: boolean) => {
      visible = value;
      for (const l of [...visibilityListeners]) l();
      await flush();
    },
    advance: (ms: number) => {
      time += ms;
    },
    listeners: () => visibilityListeners.length + gestureListeners.length + timers.length,
  };
}

describe('WakeLockManager', () => {
  it('holds the lock after a request', async () => {
    const t = setup();
    expect(await t.manager.request()).toBe(true);
    expect(t.manager.held).toBe(true);
    expect(t.manager.via).toBe('api');
    expect(t.manager.atRisk).toBe(false);
  });

  it('requests again at once when the system releases it while visible', async () => {
    const t = setup();
    await t.manager.request();
    t.sentinels[0]?.system();
    await t.flush();
    expect(t.request).toHaveBeenCalledTimes(2);
    expect(t.manager.held).toBe(true);
  });

  it('does not request again on release while hidden, and does so when visible again', async () => {
    const t = setup();
    await t.manager.request();
    await t.setVisible(false);
    t.sentinels[0]?.system();
    await t.flush();
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.manager.held).toBe(false);
    await t.setVisible(true);
    expect(t.request).toHaveBeenCalledTimes(2);
    expect(t.manager.held).toBe(true);
  });

  it('retries on the timer while the lock is refused and stops once it is held', async () => {
    const t = setup({ fail: 2, video: false });
    expect(await t.manager.request()).toBe(false);
    await t.tick();
    expect(t.manager.held).toBe(false);
    await t.tick();
    expect(t.manager.held).toBe(true);
    const calls = t.request.mock.calls.length;
    await t.tick();
    expect(t.request).toHaveBeenCalledTimes(calls);
    expect(WAKE_RETRY_MS).toBeGreaterThan(0);
  });

  it('retries on a user gesture', async () => {
    const t = setup({ fail: 1, video: false });
    await t.manager.request();
    expect(t.manager.held).toBe(false);
    await t.gesture();
    expect(t.manager.held).toBe(true);
  });

  it('starts the video backup after repeated failures and drops it once the real lock works', async () => {
    const t = setup({ fail: FALLBACK_AFTER_FAILURES });
    await t.manager.request();
    expect(t.fallback?.playing).toBe(false);
    await t.tick();
    expect(t.fallback?.playing).toBe(true);
    expect(t.manager.via).toBe('video');
    expect(t.manager.held).toBe(true);
    await t.tick();
    expect(t.manager.via).toBe('api');
    expect(t.fallback?.playing).toBe(false);
  });

  it('uses the video at once when the API is missing', async () => {
    const t = setup({ api: false });
    expect(await t.manager.request()).toBe(true);
    expect(t.manager.via).toBe('video');
  });

  it('flags a risk when neither works for several attempts, and clears it on success', async () => {
    const t = setup({ fail: 100 });
    t.fallback && (t.fallback.allow = false);
    await t.manager.request();
    await t.tick();
    expect(t.manager.atRisk).toBe(false);
    await t.tick();
    expect(t.manager.atRisk).toBe(true);
    t.fallback && (t.fallback.allow = true);
    await t.tick();
    expect(t.manager.atRisk).toBe(false);
  });

  it('reports the lock as held at hide time when it was lost just before', async () => {
    const t = setup();
    await t.manager.request();
    await t.setVisible(false);
    // The system releases the lock as the page hides.
    t.sentinels[0]?.system();
    expect(t.manager.heldAtHide()).toBe(true);
    t.advance(HIDE_GRACE_MS + 1);
    expect(t.manager.heldAtHide()).toBe(false);
  });

  it('reports not held at hide time when it was never acquired', async () => {
    const t = setup({ fail: 100, video: false });
    await t.manager.request();
    expect(t.manager.heldAtHide()).toBe(false);
  });

  it('stops everything on release', async () => {
    const t = setup({ api: false });
    await t.manager.request();
    expect(t.listeners()).toBeGreaterThan(0);
    await t.manager.release();
    expect(t.listeners()).toBe(0);
    expect(t.fallback?.playing).toBe(false);
    expect(t.manager.held).toBe(false);
    await t.setVisible(true);
    expect(t.fallback?.playing).toBe(false);
  });

  it('releases a lock that arrives after release was called', async () => {
    const t = setup();
    const pending = t.manager.request();
    await t.manager.release();
    await pending;
    expect(t.manager.held).toBe(false);
    expect(t.sentinels.every((s) => s.released)).toBe(true);
  });
});
