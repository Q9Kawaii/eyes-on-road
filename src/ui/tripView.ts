import { breakSuggestion } from '../app/tripSummary';
import type { DetectionEvent } from '../detection/types';
import type { TripRecord } from '../storage/db';
import { button, el, eventLabel, formatDateTime, formatDuration, formatDurationShort } from './dom';

function stat(label: string, value: string): HTMLElement {
  return el('div', { className: 'stat' }, el('dd', { className: 'stat-value', text: value }), el('dt', { className: 'stat-label', text: label }));
}

/** Trip figures, alerts by type and rest advice. */
export function tripOverview(trip: TripRecord): HTMLElement {
  const alerts = Object.entries(trip.alertsByType).sort((a, b) => b[1] - a[1]);
  const advice = breakSuggestion(trip);
  return el(
    'div',
    { className: 'stack' },
    el('p', { text: formatDateTime(trip.startedAt) }),
    el(
      'dl',
      { className: 'stat-grid' },
      stat('Duration', formatDuration(trip.durationMs)),
      stat('Alerts', String(trip.alertCount)),
      stat('Highest fatigue score', String(trip.fatigueMax)),
      stat('Average fatigue score', String(trip.fatigueAvg)),
    ),
    advice ? el('p', { className: 'notice notice-warn', text: advice, attrs: { role: 'note' } }) : null,
    el(
      'section',
      { className: 'card' },
      el('h2', { text: 'Alerts by type' }),
      alerts.length === 0
        ? el('p', { text: 'No alerts during this trip.' })
        : el(
            'ul',
            { className: 'list' },
            ...alerts.map(([type, count]) =>
              el('li', { className: 'list-row' }, el('span', { text: eventLabel(type) }), el('strong', { text: String(count) })),
            ),
          ),
    ),
  );
}

/**
 * Chronological event list for one trip. When `onFalseAlarm` is given, alerts
 * that are not yet flagged get a button for reporting a false alarm.
 */
export function eventTimeline(
  trip: TripRecord,
  events: readonly DetectionEvent[],
  onFalseAlarm?: (event: DetectionEvent) => void,
): HTMLElement {
  const start = new Date(trip.startedAt).getTime();
  return el(
    'section',
    { className: 'card' },
    el('h2', { text: 'Event timeline' }),
    events.length === 0
      ? el('p', { text: 'No events were recorded.' })
      : el(
          'ul',
          { className: 'list' },
          ...events.map((event) =>
            el(
              'li',
              { className: 'list-row timeline-row' },
              el('span', { text: `${formatDuration(new Date(event.startedAt).getTime() - start)}  ${eventLabel(event.type)}` }),
              el(
                'span',
                { className: 'timeline-meta' },
                el('span', { className: 'muted', text: formatDurationShort(event.durationMs) }),
                event.falseAlarm
                  ? el('span', { className: 'pill', text: 'False alarm' })
                  : onFalseAlarm && event.level > 0
                    ? button('Report false alarm', () => onFalseAlarm(event), 'button-quiet button-small')
                    : null,
              ),
            ),
          ),
        ),
  );
}
