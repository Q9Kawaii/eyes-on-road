import type { DbEvent, DbTrip } from '../../../src/shared/dbTypes';
import { el } from '../../../src/ui/dom';
import { categoryOf, labelOf } from '../analytics/eventCategories';
import { describeEvent, formatClock, formatSpan, levelText } from '../analytics/eventReading';
import { formatElapsed } from '../analytics/timeline';
import { markIcon } from './marks';

/** Chronological list of events with clock time and elapsed time. Stacks on narrow screens. */
export function eventList(trip: DbTrip, events: readonly DbEvent[]): HTMLElement {
  if (events.length === 0) return el('p', { className: 'state', text: 'No events match the filters.', attrs: { role: 'status' } });
  const origin = Date.parse(trip.started_at);
  const sorted = [...events].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  return el(
    'ol',
    { className: 'tl-list', attrs: { 'aria-label': 'Events in time order' } },
    ...sorted.map((event) => {
      const category = categoryOf(event.type);
      const elapsed = Date.parse(event.started_at) - origin;
      return el(
        'li',
        { className: `tl-item${event.false_alarm ? ' is-false' : ''} ${category ? `c-${category.id}` : ''}` },
        el('div', { className: 'tl-item-time' }, el('strong', { text: formatClock(event.started_at) }), el('span', { className: 'tl-elapsed', text: Number.isFinite(elapsed) ? `+${formatElapsed(elapsed)}` : '' })),
        el(
          'div',
          { className: 'tl-item-body' },
          el('div', { className: 'tl-item-head' }, category ? markIcon(category.shape) : null, el('strong', { text: labelOf(event.type) }), el('span', { className: 'tl-item-meta', text: `${formatSpan(event.duration_ms)}  |  ${levelText(event.level)}` }), event.false_alarm ? el('span', { className: 'pill-false', text: 'False alarm' }) : null),
          el('p', { className: 'tl-item-reading', text: describeEvent(event) }),
        ),
      );
    }),
  );
}
