import { describe, expect, it, vi } from 'vitest';
import { AppUpdater, repairAndReload, waitForInstall, type RegistrationLike } from './updater';

class FakeWorker extends EventTarget {
  state = 'installing';
  become(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

function registration(over: Partial<{ waiting: unknown; installing: FakeWorker | null; update: () => Promise<unknown> }> = {}): RegistrationLike {
  return { waiting: null, installing: null, update: () => Promise.resolve(), ...over };
}

describe('AppUpdater.check', () => {
  it('is unavailable without a registration', async () => {
    expect(await new AppUpdater().check()).toBe('unavailable');
  });

  it('reports the latest version when nothing is waiting', async () => {
    const u = new AppUpdater();
    u.setRegistration(registration());
    expect(await u.check()).toBe('latest');
  });

  it('reports an update that is already waiting', async () => {
    const u = new AppUpdater();
    u.setRegistration(registration({ waiting: {} }));
    expect(await u.check()).toBe('available');
  });

  it('reports an update that the registration helper announced', async () => {
    const u = new AppUpdater();
    u.setRegistration(registration());
    u.markNeedRefresh();
    expect(await u.check()).toBe('available');
  });

  it('waits for a new worker to finish installing', async () => {
    const worker = new FakeWorker();
    const reg: { waiting: unknown; installing: FakeWorker | null; update: () => Promise<unknown> } = { waiting: null, installing: worker, update: () => Promise.resolve() };
    const u = new AppUpdater({ installWaitMs: 1000 });
    u.setRegistration(reg);
    const pending = u.check();
    reg.waiting = {};
    reg.installing = null;
    worker.become('installed');
    expect(await pending).toBe('available');
  });

  it('gives up waiting for an install that never ends', async () => {
    vi.useFakeTimers();
    const reg = registration({ installing: new FakeWorker() });
    const u = new AppUpdater({ installWaitMs: 500 });
    u.setRegistration(reg);
    const pending = u.check();
    await vi.advanceTimersByTimeAsync(600);
    expect(await pending).toBe('latest');
    vi.useRealTimers();
  });

  it('reports an error when the check fails and nothing is waiting', async () => {
    const u = new AppUpdater();
    u.setRegistration(registration({ update: () => Promise.reject(new Error('offline')) }));
    expect(await u.check()).toBe('error');
  });
});

describe('AppUpdater.applyNow', () => {
  it('applies a waiting update and reloads', async () => {
    const apply = vi.fn(() => Promise.resolve());
    const u = new AppUpdater();
    u.setApply(apply);
    u.markNeedRefresh();
    expect(await u.applyNow()).toBe(true);
    expect(apply).toHaveBeenCalledWith(true);
  });

  it('refuses during a trip', async () => {
    const apply = vi.fn(() => Promise.resolve());
    const u = new AppUpdater();
    u.setApply(apply);
    u.markNeedRefresh();
    u.setTripActive(true);
    expect(u.blocked).toBe(true);
    expect(await u.applyNow()).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    u.setTripActive(false);
    expect(await u.applyNow()).toBe(true);
  });

  it('does nothing without an update', async () => {
    const apply = vi.fn(() => Promise.resolve());
    const u = new AppUpdater();
    u.setApply(apply);
    expect(await u.applyNow()).toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('waitForInstall', () => {
  it('returns at once without an installing worker', async () => {
    await expect(waitForInstall(registration(), 100)).resolves.toBeUndefined();
  });
});

describe('repairAndReload', () => {
  it('unregisters workers, deletes caches and reloads, even when a step fails', async () => {
    const unregister = vi.fn(() => Promise.resolve(true));
    const deleted: string[] = [];
    const reload = vi.fn();
    await repairAndReload({
      registrations: () => Promise.resolve([{ unregister }, { unregister }]),
      cacheKeys: () => Promise.resolve(['a', 'b']),
      deleteCache: (key) => {
        deleted.push(key);
        return Promise.resolve(true);
      },
      reload,
    });
    expect(unregister).toHaveBeenCalledTimes(2);
    expect(deleted).toEqual(['a', 'b']);
    expect(reload).toHaveBeenCalledTimes(1);

    const reload2 = vi.fn();
    const deleted2: string[] = [];
    await repairAndReload({
      registrations: () => Promise.reject(new Error('x')),
      cacheKeys: () => Promise.resolve(['c']),
      deleteCache: (key) => {
        deleted2.push(key);
        return Promise.resolve(true);
      },
      reload: reload2,
    });
    expect(deleted2).toEqual(['c']);
    expect(reload2).toHaveBeenCalled();
  });
});
