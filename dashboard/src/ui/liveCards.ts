import { LOOK_PHONE, MOUNT, RULES } from '../../../src/detection/config';
import { el } from '../../../src/ui/dom';
import { Bar, Card, metricRow, TextSlot, type Tone } from '../../../src/ui/monitor/widgets';
import type { LiveReadings } from '../../../src/shared/liveStatus';
import { liveTrip } from '../analytics/liveTrip';

/** One live detector card: the same layout as the driver app's live monitor, fed by the readouts the app sends. */
interface LiveCard {
  card: Card;
  update(r: Partial<LiveReadings>, now: number): void;
}

const fixed = (value: number, digits = 2): string => value.toFixed(digits);
const signed = (value: number): string => `${value >= 0 ? '+' : '-'}${Math.abs(value).toFixed(0)}\u00b0`;
const has = (r: Partial<LiveReadings>, key: keyof LiveReadings): boolean => r[key] !== undefined && r[key] !== null;

const big = (initial = '--'): TextSlot => new TextSlot('mon-big', initial);
const small = (initial = '--'): TextSlot => new TextSlot('mon-value', initial);

function fatigueCard(): LiveCard {
  const card = new Card('fatigue', 'Fatigue score', { wide: true });
  const value = new TextSlot('mon-huge', '--');
  const bar = new Bar([{ at: 0.4, label: '40' }, { at: 0.7, label: '70' }], 'mon-bar-thick');
  // Trip fatigue and the sentence come from newer app versions. Older rows do not have them.
  const tripValue = small();
  const tripBar = new Bar([{ at: 0.25 }, { at: 0.5 }]);
  const tripRow = metricRow('Trip fatigue', tripValue, tripBar);
  const trend = small();
  const trendRow = metricRow('Trend', trend);
  const note = el('p', { className: 'mon-hint' });
  card.body.append(el('div', { className: 'mon-hero' }, value.element, el('span', { className: 'mon-unit', text: '/ 100' })), bar.element, tripRow, trendRow, note);
  return {
    card,
    update(r, now) {
      const t = liveTrip(r);
      tripRow.hidden = t.trip === null;
      trendRow.hidden = t.trip === null;
      tripValue.set(t.trip === null ? '--' : String(t.trip));
      tripBar.set((t.trip ?? 0) / 100, (t.trip ?? 0) >= 50 ? 'bad' : (t.trip ?? 0) >= 25 ? 'warn' : 'ok');
      trend.set(t.trend ?? 'Unknown');
      note.textContent = t.note;
      const score = r.fatigue ?? 0;
      const tone: Tone = score >= 70 ? 'bad' : score >= 40 ? 'warn' : 'ok';
      value.set(has(r, 'fatigue') ? String(score) : '--');
      value.tone(tone);
      bar.set(score / 100, tone);
      card.light(now, !has(r, 'fatigue') ? 'idle' : tone === 'bad' ? 'triggered' : tone === 'warn' ? 'building' : 'ok');
    },
  };
}

function eyesCard(): LiveCard {
  const card = new Card('eyes', 'Eyes');
  const state = big();
  const ear = small();
  const earBar = new Bar([{ at: 0.4 }]);
  const mark = earBar.element.querySelector<HTMLElement>('.mon-bar-mark');
  const blink = small();
  const hint = el('p', { className: 'mon-hint' });
  card.body.append(state.element, metricRow('Eye aspect ratio', ear, earBar), metricRow('Blinks per minute', blink), hint);
  return {
    card,
    update(r, now) {
      const face = r.face === true;
      const closed = r.eyesClosed === true;
      state.set(!face && !closed ? 'NO FACE' : closed ? 'CLOSED' : 'OPEN');
      state.tone(closed ? 'bad' : face ? 'ok' : 'idle');
      ear.set(r.ear == null ? '--' : fixed(r.ear));
      const limit = r.earLimit ?? 0;
      if (mark && limit > 0) earBar.moveMarker(mark, limit / 0.5);
      earBar.set((r.ear ?? 0) / 0.5, closed ? 'bad' : 'ok');
      blink.set(r.blinkRate == null ? '--' : String(r.blinkRate));
      hint.textContent = limit > 0 ? `Closed below ${fixed(limit)}` : '';
      const triggered = (r.alerts ?? []).some((a) => a === 'EYES_CLOSED' || a === 'MICROSLEEP');
      card.light(now, !face && !closed ? 'idle' : triggered ? 'triggered' : closed ? 'building' : 'ok');
    },
  };
}

function perclosCard(): LiveCard {
  const card = new Card('perclos', 'PERCLOS (60 s)');
  const value = big('0.0%');
  const bar = new Bar(
    [
      { at: RULES.perclosLevel1 / 0.4, label: `${Math.round(RULES.perclosLevel1 * 100)}%` },
      { at: RULES.perclosLevel2 / 0.4, label: `${Math.round(RULES.perclosLevel2 * 100)}%` },
    ],
    'mon-bar-thick mon-bar-labelled',
  );
  card.body.append(value.element, bar.element, el('p', { className: 'mon-hint', text: 'Share of the last 60 s with eyes closed' }));
  return {
    card,
    update(r, now) {
      const p = r.perclos ?? 0;
      const tone: Tone = p >= RULES.perclosLevel2 ? 'bad' : p >= RULES.perclosLevel1 ? 'warn' : 'ok';
      value.set(`${(p * 100).toFixed(1)}%`);
      value.tone(tone);
      bar.set(p / 0.4, tone);
      const triggered = (r.alerts ?? []).includes('FATIGUE');
      card.light(now, !has(r, 'perclos') ? 'idle' : triggered ? 'triggered' : p >= RULES.perclosLevel1 ? 'building' : 'ok');
    },
  };
}

function headCard(): LiveCard {
  const card = new Card('head', 'Head pose');
  const yaw = big();
  const pitch = big();
  card.body.append(
    el(
      'div',
      { className: 'mon-split' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Yaw from baseline' }), yaw.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Pitch from baseline' }), pitch.element),
    ),
  );
  return {
    card,
    update(r, now) {
      const face = r.face === true;
      yaw.set(face && r.yaw !== undefined ? signed(r.yaw) : '--');
      pitch.set(face && r.pitch !== undefined ? signed(r.pitch) : '--');
      const triggered = (r.alerts ?? []).includes('HEAD_NOD');
      card.light(now, !face ? 'idle' : triggered ? 'triggered' : 'ok');
    },
  };
}

function gazeCard(): LiveCard {
  const card = new Card('gaze', 'Looking away');
  const state = big();
  const gaze = small();
  const bar = new Bar([{ at: RULES.lookAwayGaze }]);
  card.body.append(state.element, metricRow('Gaze off baseline', gaze, bar));
  return {
    card,
    update(r, now) {
      const face = r.face === true;
      const away = r.lookAway === true;
      state.set(!face ? 'NO FACE' : away ? 'AWAY' : 'ROAD');
      state.tone(!face ? 'idle' : away ? 'warn' : 'ok');
      gaze.set(face && r.gaze !== undefined ? fixed(r.gaze) : '--');
      bar.set(face ? (r.gaze ?? 0) : 0, away ? 'warn' : 'ok');
      const triggered = (r.alerts ?? []).includes('LOOK_AWAY');
      card.light(now, !face ? 'idle' : triggered ? 'triggered' : away ? 'building' : 'ok');
    },
  };
}

function phoneCard(): LiveCard {
  const card = new Card('phone', 'Phone use');
  const found = big('NO');
  card.body.append(found.element);
  return {
    card,
    update(r, now) {
      const seen = r.phone === true;
      found.set(seen ? 'PHONE SEEN' : 'NO');
      found.tone(seen ? 'bad' : 'ok');
      const triggered = (r.alerts ?? []).includes('PHONE_USE');
      card.light(now, triggered ? 'triggered' : seen ? 'building' : has(r, 'phone') ? 'ok' : 'idle');
    },
  };
}

function lookPhoneCard(): LiveCard {
  const card = new Card('lookphone', 'Looking at phone');
  const state = big();
  const down = small();
  const bar = new Bar([{ at: 0.5 }]);
  const note = el('p', { className: 'mon-hint' });
  card.body.append(state.element, metricRow('Gaze below road baseline', down, bar), note);
  return {
    card,
    update(r, now) {
      const face = r.face === true;
      const mode = r.lookPhone ?? 'no';
      state.set(!face ? 'NO FACE' : mode === 'screen' ? 'SCREEN' : mode === 'lap' ? 'LAP' : 'NO');
      state.tone(!face ? 'idle' : mode === 'no' ? 'ok' : 'bad');
      const below = Math.max(0, -(r.gazeDown ?? 0));
      down.set(face ? fixed(below) : '--');
      bar.set(face ? below / (LOOK_PHONE.gazeDown * 2) : 0, below >= LOOK_PHONE.gazeDown ? 'warn' : 'ok');
      const off = r.lookScreenOk === false;
      note.textContent = off ? 'Screen check off: the phone is almost straight ahead of the road view for this driver.' : '';
      const triggered = (r.alerts ?? []).includes('LOOKING_AT_PHONE');
      card.light(now, triggered ? 'triggered' : mode !== 'no' ? 'building' : face ? 'ok' : 'idle');
    },
  };
}

function faceCard(): LiveCard {
  const card = new Card('face', 'Face presence');
  const state = big();
  card.body.append(state.element);
  return {
    card,
    update(r, now) {
      const face = r.face === true;
      state.set(has(r, 'face') ? (face ? 'DETECTED' : 'LOST') : '--');
      state.tone(!has(r, 'face') ? 'idle' : face ? 'ok' : 'bad');
      const triggered = (r.alerts ?? []).some((a) => a === 'NO_FACE' || a === 'CAMERA_BLOCKED');
      card.light(now, !has(r, 'face') ? 'idle' : triggered ? 'triggered' : face ? 'ok' : 'building');
    },
  };
}

function standCard(): LiveCard {
  const card = new Card('stand', 'Stand');
  const state = big();
  const angle = small();
  const bar = new Bar([{ at: 1 }]);
  card.body.append(state.element, metricRow('Angle from reference', angle, bar));
  return {
    card,
    update(r, now) {
      const stand = r.stand ?? 'off';
      if (stand === 'off' || stand === 'unavailable') {
        state.set('--');
        state.tone('idle');
        angle.set('--');
        bar.set(0, 'warn');
        card.light(now, 'idle');
        return;
      }
      const removed = stand === 'removed' || (r.alerts ?? []).includes('DEVICE_REMOVED');
      state.set(removed ? 'REMOVED' : stand === 'mounted' ? 'IN STAND' : 'MEASURING');
      state.tone(removed ? 'bad' : stand === 'mounted' ? 'ok' : 'idle');
      angle.set(r.standAngle == null ? '--' : `${r.standAngle}\u00b0 / ${MOUNT.removedAngleDeg}\u00b0`);
      bar.set((r.standAngle ?? 0) / MOUNT.removedAngleDeg, removed ? 'bad' : 'warn');
      card.light(now, removed ? 'triggered' : stand === 'mounted' ? 'ok' : 'building');
    },
  };
}

function cameraCard(): LiveCard {
  const card = new Card('camera', 'Camera quality');
  const lum = big();
  const bar = new Bar([{ at: 0.2 }]);
  const note = el('p', { className: 'mon-hint' });
  card.body.append(el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Luminance (0 to 255)' }), lum.element), bar.element, note);
  return {
    card,
    update(r, now) {
      lum.set(r.light == null ? '--' : String(r.light));
      bar.set((r.light ?? 0) / 255, r.lowLight || r.blocked ? 'warn' : 'ok');
      note.textContent = r.blocked ? 'The camera looks covered.' : r.lowLight ? 'Low light.' : '';
      const triggered = (r.alerts ?? []).some((a) => a === 'CAMERA_BLOCKED' || a === 'LOW_LIGHT');
      card.light(now, r.light == null ? 'idle' : triggered ? 'triggered' : r.lowLight || r.blocked ? 'building' : 'ok');
    },
  };
}

function deviceCard(): LiveCard {
  const card = new Card('device', 'Phone');
  const fps = big();
  const battery = big();
  const speed = small();
  const link = small();
  card.body.append(
    el(
      'div',
      { className: 'mon-split' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Frames / s' }), fps.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Battery' }), battery.element),
    ),
    metricRow('Speed', speed),
    metricRow('Connection', link),
  );
  return {
    card,
    update(r, now) {
      fps.set(r.fps ? String(r.fps) : '--');
      battery.set(r.battery == null ? '--' : `${r.battery}%${r.charging ? ' (charging)' : ''}`);
      battery.tone(r.battery != null && r.battery < 20 && !r.charging ? 'bad' : 'ok');
      speed.set(r.speed == null ? 'not reported' : `${r.speed} km/h`);
      link.set(r.offline ? 'offline' : 'online');
      const low = r.battery != null && r.battery < 20 && !r.charging;
      card.light(now, !r.fps ? 'idle' : low || r.offline ? 'building' : 'ok');
    },
  };
}

/** The detector cards for one driver. `update` writes only values that changed. */
export class LiveCards {
  readonly element: HTMLElement;
  private readonly cards: LiveCard[];

  constructor() {
    this.cards = [
      fatigueCard(),
      eyesCard(),
      perclosCard(),
      headCard(),
      gazeCard(),
      phoneCard(),
      lookPhoneCard(),
      faceCard(),
      standCard(),
      cameraCard(),
      deviceCard(),
    ];
    this.element = el('div', { className: 'mon-grid' }, ...this.cards.map((c) => c.card.element));
  }

  /** Shows the readouts. Stale data is greyed out and every light goes idle. */
  update(readings: Partial<LiveReadings>, stale: boolean, now: number = performance.now()): void {
    const stateValue = stale ? 'true' : 'false';
    if (this.element.dataset.stale !== stateValue) this.element.dataset.stale = stateValue;
    for (const view of this.cards) {
      view.update(readings, now);
      if (stale) view.card.reset();
    }
  }
}

