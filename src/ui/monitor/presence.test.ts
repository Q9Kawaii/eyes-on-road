import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Presence } from './presence';

type Callback = (entries: { isIntersecting: boolean }[]) => void;

let callback: Callback | null = null;
const disconnect = vi.fn();

beforeEach(() => {
  callback = null;
  disconnect.mockClear();
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: Callback) {
        callback = cb;
      }
      observe(): void {}
      disconnect = disconnect;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Presence', () => {
  it('counts as visible until the observer says otherwise', () => {
    const p = new Presence({} as Element);
    expect(p.visible).toBe(true);
  });

  it('is not visible while the element is out of view', () => {
    const p = new Presence({} as Element);
    callback?.([{ isIntersecting: false }]);
    expect(p.visible).toBe(false);
    callback?.([{ isIntersecting: true }]);
    expect(p.visible).toBe(true);
  });

  it('is not visible while the page is in the background', () => {
    const p = new Presence({} as Element);
    (document as { hidden: boolean }).hidden = true;
    expect(p.visible).toBe(false);
  });

  it('stays visible without IntersectionObserver support', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const p = new Presence({} as Element);
    expect(p.visible).toBe(true);
  });

  it('stops observing on dispose', () => {
    const p = new Presence({} as Element);
    p.dispose();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
