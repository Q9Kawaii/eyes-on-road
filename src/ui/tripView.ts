import { breakSuggestion } from '../app/tripSummary';
import type { DetectionEvent } from '../detection/types';
import { compareFatigue, trendLabel, type WindowStats } from '../shared/fatigueTrend';
import type { StoredMinute, TripRecord } from '../storage/db';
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

const PERCENT = (value: number | null): string => (value === null ? 'No data' : `${Math.round(value * 100)}%`);

function windowCells(stats: WindowStats | null): string[] {
  if (!stats) return ['Not enough data', '', '', ''];
  return [
    String(Math.round(stats.fatigue)),
    PERCENT(stats.perclos),
    stats.blinkRate === null ? 'No data' : String(Math.round(stats.blinkRate)),
    String(stats.yawns),
  ];
}

/** The start, half an hour earlier and the end of a trip side by side, with a plain sentence. */
export function pastVersusPresent(minutes: readonly StoredMinute[], ended: boolean): HTMLElement {
  const title = el('h2', { text: 'Past versus present' });
  if (minutes.length === 0) {
    return el('section', { className: 'card' }, title, el('p', { className: 'muted', text: 'The minute history was not recorded for this trip.' }));
  }
  const result = compareFatigue(minutes);
  const row = (label: string, stats: WindowStats | null): HTMLElement => {
    const cells = windowCells(stats);
    return el(
      'tr',
      {},
      el('th', { text: label, attrs: { scope: 'row' } }),
      ...(stats ? cells.map((text) => el('td', { text })) : [el('td', { className: 'muted', text: cells[0] ?? '', attrs: { colspan: '4' } })]),
    );
  };
  return el(
    'section',
    { className: 'card stack' },
    title,
    el('p', { className: 'notice', text: result.sentence, attrs: { role: 'note' } }),
    el(
      'div',
      { className: 'table-scroll' },
      el(
        'table',
        { className: 'compare-table' },
        el('caption', { className: 'visually-hidden', text: 'Fatigue over 10 minute windows of the trip. Blinks are per minute.' }),
        el(
          'thead',
          {},
          el('tr', {}, ...['Window', 'Fatigue', 'PERCLOS', 'Blinks', 'Yawns'].map((h) => el('th', { text: h, attrs: { scope: 'col' } }))),
        ),
        el('tbody', {}, row('Start', result.start), row('30 min ago', result.earlier), row(ended ? 'End of trip' : 'Now', result.now)),
      ),
    ),
    el(
      'p',
      { className: 'muted' },
      result.tripFatigue === null ? '' : `Trip fatigue ${ended ? 'at the end' : 'now'}: ${result.tripFatigue}. Trend: ${trendLabel(result.trend).toLowerCase()}.`,
    ),
  );
}
