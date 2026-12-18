import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { applyFilters, FilterStore } from '../analytics/eventFilters';
import { eventFilterBar } from './eventFilterBar';
import { eventList } from './eventList';
import { eventsTable } from './eventsTable';
import { timelineChart } from './timelineChart';

type View = 'chart' | 'list';

/**
 * The timeline panel and the events panel of one trip. One filter bar drives the chart, the list and the table.
 */
export function tripExplorer(trip: DbTrip, events: readonly DbEvent[], store: FilterStore = new FilterStore()): HTMLElement[] {
  const bar = eventFilterBar(store, events);
  const summary = el('p', { className: 'fine-print', attrs: { role: 'status', 'aria-live': 'polite' } });
  const body = el('div', { className: 'tl-body' });
  const table = el('div');
  let view: View = 'chart';

  const chartButton = el('button', { className: 'tl-view', text: 'Chart', attrs: { type: 'button' } });
  const listButton = el('button', { className: 'tl-view', text: 'List', attrs: { type: 'button' } });
  const toggle = el('div', { className: 'tl-views', attrs: { role: 'group', 'aria-label': 'Timeline view' } }, chartButton, listButton);
  chartButton.addEventListener('click', () => {
    view = 'chart';
    draw();
  });
  listButton.addEventListener('click', () => {
    view = 'list';
    draw();
  });

  function draw(): void {
    const shown = applyFilters(events, store.state);
    summary.textContent = `Showing ${shown.length} of ${events.length} events. The filters apply to the chart, the list and the events table.`;
    chartButton.setAttribute('aria-pressed', String(view === 'chart'));
    listButton.setAttribute('aria-pressed', String(view === 'list'));
    body.replaceChildren(view === 'chart' ? (shown.length === 0 ? el('p', { className: 'state', text: 'No events match the filters.', attrs: { role: 'status' } }) : timelineChart(trip, shown, events)) : eventList(trip, shown));
    table.replaceChildren(eventsTable(shown, 'Events of this trip', false));
  }

  store.onChange(draw);
  draw();
  return [
    el('section', { className: 'panel' }, el('h2', { text: 'Timeline' }), bar.element, summary, toggle, body),
    el('section', { className: 'panel' }, el('h2', { text: 'Events' }), table),
  ];
}

/** Filter bar and events table for a list of events from many trips, such as one driver's recent events. */
export function filteredEventsTable(events: readonly DbEvent[], caption: string, store: FilterStore = new FilterStore()): HTMLElement {
  const bar = eventFilterBar(store, events);
  const table = el('div');
  const draw = (): void => {
    table.replaceChildren(eventsTable(applyFilters(events, store.state), caption, true));
  };
  store.onChange(draw);
  draw();
  return el('div', {}, bar.element, table);
}
