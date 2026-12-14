import type { AppContext } from '../app/context';
import type { Route } from '../app/router';
import { append, clear, el } from './dom';
import { brandMark } from './icons';
import { appFooter } from './installFooter';

export interface Screen {
  element: HTMLElement;
  /** Releases timers, listeners and subscriptions when the screen is replaced. */
  dispose?: () => void;
}

export type ScreenFactory = (ctx: AppContext, route: Route) => Screen;

/** The product mark and name that open every screen but the drive screen. */
export function appHeader(): HTMLElement {
  return el('header', { className: 'app-header' }, el('span', { className: 'brand' }, brandMark(), 'EyesOnRoad'));
}

/** Standard page container with the product header, a heading and the footer. */
export function page(title: string, ...children: (Node | string | null)[]): HTMLElement {
  return el('main', { className: 'screen' }, appHeader(), el('h1', { text: title, attrs: { tabindex: '-1' } }), ...children, appFooter());
}

/** Connection and offline readiness pills shown on every screen but the drive HUD. */
export function statusPills(ctx: AppContext): { element: HTMLElement; dispose: () => void } {
  const container = el('div', { className: 'pills', attrs: { role: 'status', 'aria-live': 'polite' } });
  const render = () => {
    const { online, offlineReady, pendingSync, account } = ctx.store.state;
    clear(container);
    append(container, [
      el('span', { className: online ? 'pill pill-ok' : 'pill pill-warn', text: online ? 'Online' : 'Offline' }),
      offlineReady ? el('span', { className: 'pill pill-ok', text: 'Ready for offline use' }) : null,
      account.signedIn
        ? el('span', {
            className: pendingSync > 0 ? 'pill pill-warn' : 'pill',
            text: pendingSync > 0 ? `${pendingSync} waiting to sync` : 'Synced',
          })
        : el('span', { className: 'pill', text: 'Local only' }),
    ]);
  };
  render();
  return { element: container, dispose: ctx.store.subscribe(render) };
}
