import { el } from '../../../src/ui/dom';
import { ageMs, classifyLive, formatAge, splitLive, type DbLiveStatus } from '../../../src/shared/liveStatus';
import { liveTrip, tripSummary } from '../analytics/liveTrip';
import { isAway, recentLine, STATE_TEXT, stateLine, trackSince, type StateSince } from '../analytics/liveState';
import { displayName } from '../analytics/metrics';
import { canSeeFleet, type DashContext, type View, type ViewFactory } from '../context';
import { LiveFeed } from '../data/liveFeed';
import { PictureFeed } from '../data/livePictures';
import { hrefFor } from '../router';
import { backLink, emptyState, notice, pageHead } from '../ui/components';
import { typeChip } from '../ui/eventsTable';
import { LiveCards } from '../ui/liveCards';
import { PictureView } from '../ui/livePicture';

const MAX_ALERT_CHIPS = 4;

/** Driver names by id. Falls back to a generic label when the member list cannot be read. */
async function loadNames(ctx: DashContext): Promise<Map<string, string>> {
  try {
    return new Map((await ctx.api.loadMembers()).map((m) => [m.id, displayName(m)]));
  } catch {
    return new Map();
  }
}

function connectionText(feed: LiveFeed): string {
  if (feed.error) return `The live status could not be read: ${feed.error}`;
  return feed.realtimeState === 'live' ? 'Updating live.' : 'Updating every 5 seconds.';
}

interface RowRefs {
  element: HTMLElement;
  age: HTMLElement;
  fatigue: HTMLElement;
  trip: HTMLElement;
  note: HTMLElement;
  alerts: HTMLElement;
  state: HTMLElement;
  picture: PictureView;
}

function row(driverId: string, name: string, kind: 'live' | 'recent'): RowRefs {
  const age = el('span', { className: 'lv-meta' });
  const fatigue = el('span', { className: 'lv-meta' });
  const trip = el('span', { className: 'lv-meta lv-trip' });
  const note = el('p', { className: 'lv-note', attrs: { hidden: '' } });
  const alerts = el('ul', { className: 'lv-chips', attrs: { 'aria-label': 'Open alerts' } });
  const state = el('span', { className: 'lv-meta' });
  const badge = kind === 'live' ? el('span', { className: 'badge badge-low', text: 'Live' }) : el('span', { className: 'badge badge-muted', text: 'Not live' });
  const picture = new PictureView('small');
  const element = el(
    'li',
    { className: 'lv-row' },
    el('div', { className: 'lv-who' }, kind === 'live' ? picture.element : null, el('a', { className: 'lv-name', text: name, attrs: { href: hrefFor({ name: 'liveDriver', param: driverId }) } })),
    badge,
    state,
    age,
    kind === 'live' ? el('span', { className: 'lv-meta' }, fatigue, trip, alerts) : el('span'),
    note,
  );
  return { element, age, fatigue, trip, note, alerts, state, picture };
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Drivers on the road now, and sessions that stopped recently. */
export const liveView: ViewFactory = (ctx) => {
  const head = el('div');
  const connection = el('p', { className: 'lv-conn', attrs: { role: 'status' } });
  const liveBody = el('div');
  const recentBody = el('div');
  const element = el('div', {}, head, connection, liveBody, recentBody);
  head.append(pageHead('Live', 'Drivers on the road right now. The phone sends detector readouts. Optional live pictures are small stills, latest only.'));

  if (!canSeeFleet(ctx.access())) {
    element.append(notice('Fleet views need a manager role.', 'warn'));
    return { element };
  }

  let names = new Map<string, string>();
  const feed = new LiveFeed(ctx.liveSource());
  const pictures = new PictureFeed(ctx.livePictureSource());
  const since = new Map<string, StateSince>();
  const rows = new Map<string, RowRefs>();
  let layout = '';

  const nameOf = (id: string): string => names.get(id) ?? 'Driver';

  const render = (): void => {
    const now = Date.now();
    setText(connection, connectionText(feed));
    if (!feed.ready) return;
    const { live, recent } = splitLive(feed.rows, now);
    for (const item of feed.rows) since.set(item.driver_id, trackSince(since.get(item.driver_id), item.state, item.updated_at));
    const sinceOf = (id: string): string | null => since.get(id)?.since ?? null;
    const key = [...live.map((r) => `l:${r.driver_id}`), ...recent.map((r) => `r:${r.driver_id}:${r.state}`), `n:${names.size}`].join('|');
    if (key !== layout) {
      layout = key;
      rows.clear();
      const section = (title: string, items: DbLiveStatus[], kind: 'live' | 'recent', empty: string): HTMLElement => {
        const list = el('ul', { className: 'lv-grid', attrs: { 'aria-label': title } });
        for (const item of items) {
          const refs = row(item.driver_id, nameOf(item.driver_id), kind);
          rows.set(`${kind}:${item.driver_id}`, refs);
          list.append(refs.element);
        }
        return el('section', { className: 'panel' }, el('h2', { text: items.length > 0 ? `${title} (${items.length})` : title }), items.length > 0 ? list : emptyState(empty));
      };
      liveBody.replaceChildren(section('Live now', live, 'live', 'No drivers are on the road right now. A driver appears here while a trip or the live monitor runs on a phone with a connection.'));
      recentBody.replaceChildren(section('Recently ended', recent, 'recent', 'No sessions ended in the last 12 hours.'));
    }
    for (const item of live) {
      const refs = rows.get(`live:${item.driver_id}`);
      if (!refs) continue;
      setText(refs.state, stateLine(item.state, sinceOf(item.driver_id)));
      refs.state.dataset.away = String(isAway(item.state));
      refs.picture.update(pictures.get(item.driver_id), now);
      setText(refs.age, formatAge(ageMs(item.updated_at, now)));
      setText(refs.fatigue, `Fatigue ${item.readings.fatigue ?? '--'}`);
      const trip = liveTrip(item.readings);
      setText(refs.trip, tripSummary(item.readings));
      refs.trip.hidden = trip.trip === null;
      setText(refs.note, trip.note);
      refs.note.hidden = trip.note === '';
      const alerts = item.readings.alerts ?? [];
      const chips = alerts.slice(0, MAX_ALERT_CHIPS).map((type) => el('li', {}, typeChip(type)));
      const alertKey = alerts.join(',');
      if (refs.alerts.dataset.key !== alertKey) {
        refs.alerts.dataset.key = alertKey;
        refs.alerts.replaceChildren(...chips);
      }
    }
    for (const item of recent) {
      const refs = rows.get(`recent:${item.driver_id}`);
      if (!refs) continue;
      setText(refs.state, recentLine(item.state, sinceOf(item.driver_id)));
      setText(refs.age, formatAge(ageMs(item.updated_at, now)));
    }
  };

  const stop = feed.onChange(render);
  const stopPictures = pictures.onChange(render);
  void loadNames(ctx).then((loaded) => {
    names = loaded;
    render();
  });
  feed.start();
  pictures.start();
  const timer = setInterval(render, 1000);
  render();

  return {
    element,
    dispose: () => {
      clearInterval(timer);
      stop();
      stopPictures();
      feed.dispose();
      pictures.dispose();
    },
  };
};

function clockTime(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** One driver's live readouts, laid out like the driver app's live monitor. */
export const liveDriverView: ViewFactory = (ctx, route): View => {
  const driverId = route.param ?? '';
  const status = el('span');
  const heading = pageHead('Driver', 'Live readouts from the driver app. Optional live pictures are small stills, latest only.', status);
  const banner = el('p', { className: 'notice notice-warn lv-banner', attrs: { role: 'status', hidden: '' } });
  const connection = el('p', { className: 'lv-conn' });
  const cards = new LiveCards();
  const picture = new PictureView('large', 'No picture yet. Live pictures are sent only when they are switched on for this driver in the alert settings.');
  const active = el('ul', { className: 'lv-chips', attrs: { 'aria-label': 'Open alerts' } });
  const events = el('ul', { className: 'lv-events', attrs: { 'aria-label': 'Recent events, newest first' } });
  const eventsEmpty = el('p', { className: 'fine-print', text: 'No events yet on this session.' });
  const element = el(
    'div',
    { className: 'lv-detail' },
    backLink('All live drivers', hrefFor({ name: 'live', param: null })),
    heading,
    banner,
    connection,
    el('section', { className: 'panel' }, el('h2', { text: 'Latest picture' }), ...picture.nodes, el('p', { className: 'fine-print', text: 'A small, low-quality still sent about every 5 seconds during the trip. Only the latest is kept and it is deleted when the trip ends.' })),
    el('section', { className: 'panel' }, el('h2', { text: 'Open alerts' }), active, el('p', { className: 'fine-print', text: 'Alerts appear here while they are active.' })),
    cards.element,
    el('section', { className: 'panel' }, el('h2', { text: 'Recent events' }), events, eventsEmpty),
  );

  if (!canSeeFleet(ctx.access())) {
    return { element: el('div', {}, notice('Fleet views need a manager role.', 'warn')) };
  }

  const feed = new LiveFeed(ctx.liveSource());
  const pictures = new PictureFeed(ctx.livePictureSource());
  let tracked: StateSince | undefined;
  let alertKey = '\u0000';
  let eventKey = '\u0000';
  let badgeKey = '';

  const setBadge = (key: string, className: string, text: string): void => {
    if (key === badgeKey) return;
    badgeKey = key;
    status.className = `badge ${className}`;
    status.textContent = text;
  };

  const render = (): void => {
    setText(connection, connectionText(feed));
    const found = feed.get(driverId);
    if (!found) {
      banner.hidden = !feed.ready;
      setText(banner, 'There is no live status for this driver. It appears while a trip or the live monitor is running on their phone.');
      setBadge('none', 'badge-muted', 'No data');
      cards.update({}, true);
      return;
    }
    const now = Date.now();
    tracked = trackSince(tracked, found.state, found.updated_at);
    picture.update(pictures.get(driverId), now);
    const kind = classifyLive(found, now);
    const age = ageMs(found.updated_at, now);
    if (isAway(found.state) && kind !== 'ended') {
      banner.hidden = false;
      const line = stateLine(found.state, tracked.since);
      const note = found.state === 'closed' ? 'The readings below are the last ones before it closed.' : 'The readings below are the last ones before it left the screen.';
      setText(banner, kind === 'live' ? `${line}. ${note}` : `${line}. No update for ${formatAge(age).replace(' ago', '')}. ${note}`);
      setBadge(`away:${found.state}:${kind}`, 'badge-medium', kind === 'live' ? STATE_TEXT[found.state] : `${STATE_TEXT[found.state]}, no update`);
    } else if (kind === 'live') {
      banner.hidden = true;
      setBadge(`live:${found.state}`, 'badge-low', found.state === 'driving' ? 'Live' : `Live, ${STATE_TEXT[found.state].toLowerCase()}`);
    } else if (kind === 'stale') {
      banner.hidden = false;
      setText(banner, `Offline or stale: no update for ${formatAge(age).replace(' ago', '')}. The phone may have lost its connection or the app was closed. Showing the last readings.`);
      setBadge('stale', 'badge-medium', 'Offline');
    } else {
      banner.hidden = false;
      setText(banner, `This session ended ${formatAge(age)}. Showing the last readings.`);
      setBadge('ended', 'badge-muted', 'Ended');
    }
    cards.update(found.readings, kind !== 'live');

    const alerts = kind === 'live' ? (found.readings.alerts ?? []) : [];
    const nextAlertKey = alerts.join(',');
    if (nextAlertKey !== alertKey) {
      alertKey = nextAlertKey;
      active.replaceChildren(...alerts.map((type) => el('li', {}, typeChip(type))));
    }
    const list = found.readings.events ?? [];
    const nextEventKey = list.map((e) => `${e.type}@${e.at}`).join(',');
    if (nextEventKey !== eventKey) {
      eventKey = nextEventKey;
      events.replaceChildren(
        ...list.map((e) =>
          el('li', { className: 'lv-event' }, el('span', {}, typeChip(e.type)), el('span', { className: 'lv-meta', text: `${e.level > 0 ? `Level ${e.level}` : 'Info'}  ${clockTime(e.at)}` })),
        ),
      );
      eventsEmpty.hidden = list.length > 0;
    }
  };

  const stop = feed.onChange(render);
  const stopPictures = pictures.onChange(render);
  void loadNames(ctx).then((names) => {
    const heading1 = element.querySelector('h1');
    const name = names.get(driverId);
    if (heading1 && name) heading1.textContent = name;
  });
  feed.start();
  pictures.start();
  const timer = setInterval(render, 1000);
  render();

  return {
    element,
    dispose: () => {
      clearInterval(timer);
      stop();
      stopPictures();
      feed.dispose();
      pictures.dispose();
    },
  };
};

