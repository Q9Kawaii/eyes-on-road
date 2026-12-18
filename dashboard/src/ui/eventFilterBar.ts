import type { DbEvent } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { CATEGORIES, labelOf } from '../analytics/eventCategories';
import { categoryCount, categoryMode, countByType, DEFAULT_FILTERS, isDefault, isTypeShown, toggleCategory, toggleType, type FilterStore } from '../analytics/eventFilters';
import { markIcon } from './marks';

export interface EventFilterBar {
  element: HTMLElement;
  /** Recounts the chips for a changed event list. */
  setEvents(events: readonly Pick<DbEvent, 'type' | 'level' | 'false_alarm'>[]): void;
}

function chip(className: string, ...children: (Node | string)[]): HTMLButtonElement {
  return el('button', { className: `ef-chip ${className}`, attrs: { type: 'button', 'aria-pressed': 'true' } }, ...children);
}

/**
 * Chips that switch event categories and types on or off, plus two switches for false alarms and level 0
 * events. The choice lives in the store, so the same filter holds on every page that lists events.
 */
export function eventFilterBar(store: FilterStore, initial: readonly Pick<DbEvent, 'type' | 'level' | 'false_alarm'>[]): EventFilterBar {
  let events = initial;
  const refreshers: (() => void)[] = [];

  const count = (value: number): HTMLElement => el('span', { className: 'ef-count', text: String(value) });

  const flag = (label: string, key: 'hideFalseAlarms' | 'onlyAlerts', counter: () => number): HTMLElement => {
    const number = count(0);
    const node = chip('ef-flag', el('span', { text: label }), number);
    node.addEventListener('click', () => store.set({ ...store.state, [key]: !store.state[key] }));
    refreshers.push(() => {
      node.setAttribute('aria-pressed', String(store.state[key]));
      number.textContent = String(counter());
    });
    return node;
  };

  const flags = el(
    'div',
    { className: 'ef-flags', attrs: { role: 'group', 'aria-label': 'Quick filters' } },
    flag('Hide false alarms', 'hideFalseAlarms', () => events.filter((e) => e.false_alarm).length),
    flag('Only alerts (level 1 and up)', 'onlyAlerts', () => events.filter((e) => e.level >= 1).length),
  );

  const groups = CATEGORIES.map((category) => {
    const total = count(0);
    const head = chip(`ef-cat-chip c-${category.id}`, markIcon(category.shape), el('span', { text: category.label }), total);
    head.setAttribute('aria-label', `${category.label}, all types`);
    head.addEventListener('click', () => store.set(toggleCategory(store.state, category)));
    const typeChips = category.types.map((type) => {
      const number = count(0);
      const node = chip(`ef-type-chip c-${category.id}`, el('span', { text: labelOf(type) }), number);
      node.addEventListener('click', () => store.set(toggleType(store.state, type)));
      refreshers.push(() => {
        node.setAttribute('aria-pressed', String(isTypeShown(store.state, type)));
        const n = countByType(events, store.state).get(type) ?? 0;
        number.textContent = String(n);
        node.classList.toggle('is-empty', n === 0);
      });
      return el('li', {}, node);
    });
    refreshers.push(() => {
      const mode = categoryMode(store.state, category);
      head.setAttribute('aria-pressed', mode === 'all' ? 'true' : mode === 'none' ? 'false' : 'mixed');
      total.textContent = String(categoryCount(category, countByType(events, store.state)));
    });
    return el('div', { className: 'ef-group', attrs: { role: 'group', 'aria-label': category.label } }, head, el('ul', { className: 'ef-types' }, ...typeChips));
  });

  const reset = el('button', { className: 'button-quiet ef-reset', text: 'Reset filters', attrs: { type: 'button' } });
  reset.addEventListener('click', () => store.set(DEFAULT_FILTERS));
  refreshers.push(() => {
    reset.hidden = isDefault(store.state);
  });

  const element = el('div', { className: 'ef' }, flags, el('div', { className: 'ef-groups' }, ...groups), reset);
  const refresh = (): void => refreshers.forEach((fn) => fn());
  store.onChange(refresh);
  refresh();

  return {
    element,
    setEvents(next) {
      events = next;
      refresh();
    },
  };
}
