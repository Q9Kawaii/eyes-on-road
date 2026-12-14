import { append, button, clear, el } from '../../../src/ui/dom';
import { riskLevel, type RiskLevel } from '../analytics/metrics';

export function loadingState(label = 'Loading'): HTMLElement {
  return el('div', { className: 'state', attrs: { role: 'status', 'aria-live': 'polite' } }, el('div', { className: 'spinner', attrs: { 'aria-hidden': 'true' } }), el('p', { text: label }));
}

export function emptyState(text: string): HTMLElement {
  return el('div', { className: 'state' }, el('p', { text }));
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

export function pageHead(title: string, ...actions: (Node | null)[]): HTMLElement {
  return el('div', { className: 'page-head' }, el('h1', { text: title, attrs: { tabindex: '-1' } }), el('div', { className: 'toolbar' }, ...actions));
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
