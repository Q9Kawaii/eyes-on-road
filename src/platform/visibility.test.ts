import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VisibilityMonitor } from './visibility';

/** A minimal stand-in for document and window, enough for the monitor's listeners. */
function fakeDom() {
  const docListeners = new Map<string, () => void>();
  const winListeners = new Map<string, () => void>();
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (type: string, fn: () => void) => docListeners.set(type, fn),
    removeEventListener: (type: string) => docListeners.delete(type),
  };
  const win = {
    addEventListener: (type: string, fn: () => void) => winListeners.set(type, fn),
    removeEventListener: (type: string) => winListeners.delete(type),
  };
  return {
    doc,
    win,
    setVisibility(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      docListeners.get('visibilitychange')?.();
    },
    fire(type: 'blur' | 'focus') {
      winListeners.get(type)?.();
    },
  };
}

describe('VisibilityMonitor', () => {
  let dom: ReturnType<typeof fakeDom>;
  let now = 0;
  const clock = () => now;

  beforeEach(() => {
    dom = fakeDom();
    now = 0;
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('window', dom.win);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('reports a lost focus that did not hide the page', () => {
    const onUnfocused = vi.fn();
    const monitor = new VisibilityMonitor({ onHidden: vi.fn(), onVisible: vi.fn(), onUnfocused }, clock);
    monitor.start();
    now = 1000;
    dom.fire('blur');
    now = 6000;
    dom.fire('focus');
    expect(onUnfocused).toHaveBeenCalledWith(6000, 5000);
  });

  it('folds a lost focus into the hide that followed it', () => {
    const onHidden = vi.fn();
    const onVisible = vi.fn();
    const onUnfocused = vi.fn();
    const monitor = new VisibilityMonitor({ onHidden, onVisible, onUnfocused }, clock);
    monitor.start();
    now = 1000;
    dom.fire('blur');
    now = 1300;
    dom.setVisibility('hidden');
    expect(onHidden).toHaveBeenCalledWith(1300, 300);
    now = 9000;
    dom.setVisibility('visible');
    dom.fire('focus');
    expect(onVisible).toHaveBeenCalledWith(9000, 7700);
    expect(onUnfocused).not.toHaveBeenCalled();
  });
});
