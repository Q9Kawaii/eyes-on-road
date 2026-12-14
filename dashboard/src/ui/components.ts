import { append, button, clear, el } from '../../../src/ui/dom';
import { brandMark, icon } from '../../../src/ui/icons';
import { riskLevel, type RiskLevel } from '../analytics/metrics';

/** Skeleton placeholders shaped like a page of cards and a table, shown while data loads. */
export function loadingState(label = 'Loading'): HTMLElement {
  const block = (className: string): HTMLElement => el('div', { className: `skeleton-block ${className}`, attrs: { 'aria-hidden': 'true' } });
  return el(
    'div',
    { className: 'skeleton', attrs: { role: 'status', 'aria-live': 'polite', 'aria-busy': 'true' } },
    el('span', { className: 'visually-hidden', text: label }),
    el('div', { className: 'skeleton-kpis', attrs: { 'aria-hidden': 'true' } }, block('skeleton-kpi'), block('skeleton-kpi'), block('skeleton-kpi'), block('skeleton-kpi')),
    block('skeleton-panel'),
    el('div', { className: 'skeleton-lines', attrs: { 'aria-hidden': 'true' } }, block('skeleton-line'), block('skeleton-line'), block('skeleton-line skeleton-short')),
  );
}

/** Centred spinner for the moments before any page content exists, such as signing in. */
export function splash(label = 'Loading'): HTMLElement {
  return el('div', { className: 'splash', attrs: { role: 'status', 'aria-live': 'polite' } }, el('div', { className: 'spinner', attrs: { 'aria-hidden': 'true' } }), el('p', { text: label }));
}

/** Product mark and name above the card on sign in and similar pages. */
export function authBrand(): HTMLElement {
  return el('p', { className: 'auth-brand' }, brandMark(), el('span', { text: 'EyesOnRoad' }));
}

export function emptyState(text: string): HTMLElement {
  return el('div', { className: 'state state-empty' }, icon('inbox', 'state-icon'), el('p', { text }));
}

export function errorState(message: string, retry?: () => void): HTMLElement {
  return el(
    'div',
    { className: 'state', attrs: { role: 'alert' } },
    el('p', { text: message }),
    retry ? button('Try again', retry) : null,
  );
}

export function notice(text: string, tone: 'info' | 'warn' | 'error' = 'info'): HTMLElement {
  return el('div', { className: tone === 'info' ? 'notice' : `notice notice-${tone}`, attrs: tone === 'error' ? { role: 'alert' } : {} }, el('p', { text }));
}

export function kpi(label: string, value: string, note?: string): HTMLElement {
  return el(
    'div',
    { className: 'panel' },
    el('dl', { className: 'kpi' }, el('dt', { text: label }), el('dd', {}, value, note ? el('span', { className: 'kpi-note', text: note }) : null)),
  );
}

export function riskBadge(score: number, level: RiskLevel = riskLevel(score)): HTMLElement {
  return el('span', { className: `badge badge-${level}`, text: `${level} (${score})`, attrs: { title: `Risk score ${score} of 100` } });
}

/** Warns that a driver often drives without a connection, so the live view is often unavailable. */
export function offlineBadge(): HTMLElement {
  return el('span', {
    className: 'badge badge-medium badge-offline',
    text: 'Often offline',
    attrs: { title: 'More than 30% of trip time offline, or 3 or more trips started offline, in the last 30 days' },
  });
}

/** Page title with a one line description on the left and the page actions on the right. */
export function pageHead(title: string, description: string | null, ...actions: (Node | null)[]): HTMLElement {
  return el(
    'div',
    { className: 'page-head' },
    el('div', { className: 'page-title' }, el('h1', { text: title, attrs: { tabindex: '-1' } }), description ? el('p', { className: 'page-desc', text: description }) : null),
    el('div', { className: 'toolbar' }, ...actions),
  );
}

/** Primary page action that takes the user to the first form on the page. */
export function jumpToForm(label: string, root: () => HTMLElement): HTMLElement {
  return button(
    label,
    () => {
      const form = root().querySelector('form');
      form?.scrollIntoView({ block: 'center' });
      form?.querySelector('input')?.focus();
    },
    'button-primary',
  );
}

export function backLink(label: string, href: string): HTMLElement {
  return el('a', { className: 'crumb', text: label, attrs: { href } });
}

const loadTokens = new WeakMap<HTMLElement, number>();

/**
 * Shows a loading state, runs the loader, then renders its result into the
 * container. Failures show a message with a retry button. A newer call for the
 * same container supersedes an older one that is still in flight.
 */
export function loadInto<T>(container: HTMLElement, load: () => Promise<T>, render: (data: T) => (Node | null)[], emptyLabel?: string): void {
  const run = (): void => {
    const current = (loadTokens.get(container) ?? 0) + 1;
    loadTokens.set(container, current);
    clear(container);
    container.append(loadingState(emptyLabel));
    load().then(
      (data) => {
        if (loadTokens.get(container) !== current) return;
        clear(container);
        append(container, render(data));
      },
      (error: unknown) => {
        if (loadTokens.get(container) !== current) return;
        clear(container);
        container.append(errorState(error instanceof Error ? error.message : 'The data could not be loaded.', run));
      },
    );
  };
  run();
}

/** Percent with no decimals, or a dash when there is nothing to measure. */
export function formatPercent(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value * 100)}%`;
}

export function formatHours(hours: number): string {
  return hours >= 10 ? hours.toFixed(0) : hours.toFixed(1);
}
