import type { MonitorEnvironment } from '../../app/monitorFeed';
import { CADENCE, LOOK_PHONE, MOUNT, RULES } from '../../detection/config';
import type { DebugFrame, EngineDebugState } from '../../detection/debug';
import type { DetectionEventType } from '../../detection/types';
import { NORMAL_BLINK_MAX, NORMAL_BLINK_MIN } from '../../detection/fatigueScore';
import { PERCLOS_WINDOW_MS } from '../../detection/perclos';
import { BLOCKED_STD_DEV, LOW_LIGHT_MEAN } from '../../vision/frameQuality';
import { el } from '../dom';
import { Sparkline } from './sparkline';
import { Bar, Card, formatSeconds, metricRow, TextSlot, type Tone } from './widgets';

/** Values every card reads on each render. The object is reused between renders. */
export interface CardContext {
  frame: DebugFrame;
  s: Readonly<EngineDebugState>;
  env: MonitorEnvironment;
  /** True when the preview is mirrored, so left and right match the picture. */
  mirrored: boolean;
  isActive: (type: DetectionEventType) => boolean;
}

export interface CardView {
  card: Card;
  update(ctx: CardContext): void;
  reset?(): void;
}

const EAR_SCALE = 0.5;
const PERCLOS_SCALE = 0.4;

const percent = (fraction: number): string => `${Math.round(fraction * 100)}%`;
const secondsText = (ms: number): string => `${Number((ms / 1000).toFixed(1))} s`;

const fixed = (value: number, digits = 2): string => value.toFixed(digits);
const signed = (value: number): string => `${value >= 0 ? '+' : '-'}${Math.abs(value).toFixed(0)}\u00b0`;
const ms = (value: number): string => `${Math.round(value)} ms`;

function big(initial = '--'): TextSlot {
  return new TextSlot('mon-big', initial);
}

function small(initial = '--'): TextSlot {
  return new TextSlot('mon-value', initial);
}

function fatigueCard(): CardView {
  const card = new Card('fatigue', 'Fatigue score', { wide: true });
  const value = new TextSlot('mon-huge', '0');
  const bar = new Bar([{ at: 0.4, label: '40' }, { at: 0.7, label: '70' }], 'mon-bar-thick');
  // Trip fatigue builds over the whole trip and fades slowly, so it stays high after the score itself calms down.
  const tripValue = small('0');
  const tripBar = new Bar([{ at: 0.25 }, { at: 0.5 }]);
  card.body.append(
    el('div', { className: 'mon-hero' }, value.element, el('span', { className: 'mon-unit', text: '/ 100' })),
    bar.element,
    metricRow('Trip fatigue', tripValue, tripBar),
  );
  return {
    card,
    update({ s }) {
      const score = Math.round(s.fatigueScore);
      const tone: Tone = score >= 70 ? 'bad' : score >= 40 ? 'warn' : 'ok';
      value.set(String(score));
      value.tone(tone);
      bar.set(score / 100, tone);
      const trip = Math.round(s.tripFatigue);
      tripValue.set(String(trip));
      tripBar.set(trip / 100, trip >= 50 ? 'bad' : trip >= 25 ? 'warn' : 'ok');
      card.light(s.t, tone === 'bad' ? 'triggered' : tone === 'warn' ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function eyesCard(): CardView {
  const card = new Card('eyes', 'Eyes');
  const earA = small();
  const earB = small();
  const barA = new Bar([{ at: 0.5 }]);
  const barB = new Bar([{ at: 0.5 }]);
  const markA = barA.element.querySelector<HTMLElement>('.mon-bar-mark');
  const markB = barB.element.querySelector<HTMLElement>('.mon-bar-mark');
  const state = big('--');
  const blinkText = small();
  const blinkBar = new Bar([{ at: 0.5 }]);
  const blinkMark = blinkBar.element.querySelector<HTMLElement>('.mon-bar-mark');
  const decision = small('--');
  const closedFor = small('0 ms');
  const lastClosure = small('--');
  const hint = el('p', { className: 'mon-hint' });
  card.body.append(
    state.element,
    metricRow('Left eye EAR', earA, barA),
    metricRow('Right eye EAR', earB, barB),
    metricRow('Blink score', blinkText, blinkBar),
    metricRow('Closed because', decision),
    metricRow('Closed for', closedFor),
    metricRow('Last closure', lastClosure),
    hint,
  );
  let lastThreshold = -1;
  let lastBlinkThreshold = -1;
  return {
    card,
    update({ s, frame, mirrored, isActive }) {
      const face = frame.face;
      const left = face ? (mirrored ? face.earRight : face.earLeft) : 0;
      const right = face ? (mirrored ? face.earLeft : face.earRight) : 0;
      if (s.earThreshold !== lastThreshold) {
        lastThreshold = s.earThreshold;
        if (markA) barA.moveMarker(markA, s.earThreshold / EAR_SCALE);
        if (markB) barB.moveMarker(markB, s.earThreshold / EAR_SCALE);
        hint.textContent = `Closed when EAR is below ${fixed(s.earThreshold)}, or below ${fixed(s.earSoftThreshold)} with a blink score of ${fixed(s.blinkThreshold)} or more. Looking down alone does not close the eyes.`;
      }
      if (s.blinkThreshold !== lastBlinkThreshold) {
        lastBlinkThreshold = s.blinkThreshold;
        if (blinkMark) blinkBar.moveMarker(blinkMark, s.blinkThreshold);
      }
      blinkText.set(face ? fixed(s.blink) : '--');
      blinkBar.set(face ? s.blink : 0, s.blink >= s.blinkThreshold ? 'bad' : 'ok');
      decision.set(!face ? '--' : s.closedBy === 'blink' ? 'Blink score and EAR' : s.closedBy === 'ear' ? 'EAR alone' : 'Open');
      earA.set(face ? fixed(left) : '--');
      earB.set(face ? fixed(right) : '--');
      barA.set(left / EAR_SCALE, left < s.earThreshold ? 'bad' : 'ok');
      barB.set(right / EAR_SCALE, right < s.earThreshold ? 'bad' : 'ok');
      const closed = s.eyesClosed || s.eyesClosedLatched;
      state.set(!s.faceVisible && !closed ? 'NO FACE' : closed ? 'CLOSED' : 'OPEN');
      state.tone(closed ? 'bad' : s.faceVisible ? 'ok' : 'idle');
      closedFor.set(ms(s.closedMs));
      lastClosure.set(s.lastClosureMs > 0 ? ms(s.lastClosureMs) : '--');
      const triggered = isActive('EYES_CLOSED') || isActive('MICROSLEEP');
      card.light(s.t, !s.faceVisible && !closed ? 'idle' : triggered ? 'triggered' : closed ? 'building' : 'ok');
    },
  };
}

function blinkCard(spark: Sparkline): CardView {
  const card = new Card('blinks', 'Blinks', { wide: true });
  const count = big('0');
  const rate = big('--');
  const last = small('--');
  const flash = el('span', { className: 'mon-blink-flash', text: 'BLINK', attrs: { 'aria-hidden': 'true' } });
  card.body.append(
    el(
      'div',
      { className: 'mon-split' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Total' }), count.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Per minute' }), rate.element),
      flash,
    ),
    spark.element,
    metricRow('Last blink', last),
    el('p', { className: 'mon-hint', text: `Normal is ${NORMAL_BLINK_MIN} to ${NORMAL_BLINK_MAX} per minute. Dashed line is the closed-eye threshold.` }),
  );
  let flashOn = false;
  return {
    card,
    update({ s }) {
      count.set(String(s.blinkCount));
      rate.set(s.blinkRate === null ? '--' : String(Math.round(s.blinkRate)));
      last.set(s.blinkCount > 0 ? ms(s.lastBlinkMs) : '--');
      if (s.blinkLatched !== flashOn) {
        flashOn = s.blinkLatched;
        flash.dataset.on = String(flashOn);
      }
      card.light(s.t, s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function microsleepCard(): CardView {
  const card = new Card('microsleep', 'Eyes closed / microsleep');
  const firstText = small('0.0 s');
  const secondText = small('0.0 s');
  const first = new Bar([], 'mon-bar-thick');
  const second = new Bar([], 'mon-bar-thick');
  const firstLabel = new TextSlot('mon-label', 'Eyes closed alert');
  const secondLabel = new TextSlot('mon-label', 'Microsleep');
  card.body.append(
    el('div', { className: 'mon-row' }, firstLabel.element, firstText.element, first.element),
    el('div', { className: 'mon-row' }, secondLabel.element, secondText.element, second.element),
    el('p', { className: 'mon-hint', text: 'The thin marker holds the longest recent closure.' }),
  );
  let peak = 0;
  let peakUntil = 0;
  return {
    card,
    update({ s, isActive }) {
      if (s.closedMs >= peak) {
        peak = s.closedMs;
        peakUntil = s.t + 1500;
      } else if (s.t > peakUntil) {
        peak = s.closedMs;
      }
      firstText.set(`${formatSeconds(s.closedMs)} / ${formatSeconds(s.eyesClosedLimitMs)}`);
      secondText.set(`${formatSeconds(s.closedMs)} / ${formatSeconds(s.microsleepLimitMs)}`);
      first.set(s.closedMs / s.eyesClosedLimitMs, isActive('EYES_CLOSED') || isActive('MICROSLEEP') ? 'bad' : 'warn');
      second.set(s.closedMs / s.microsleepLimitMs, isActive('MICROSLEEP') ? 'bad' : 'warn');
      first.setPeak(peak > 0 ? peak / s.eyesClosedLimitMs : -1);
      second.setPeak(peak > 0 ? peak / s.microsleepLimitMs : -1);
      const triggered = isActive('EYES_CLOSED') || isActive('MICROSLEEP');
      card.light(s.t, !s.faceVisible && s.closedMs === 0 ? 'idle' : triggered ? 'triggered' : s.closedMs > 0 ? 'building' : 'ok');
    },
    reset() {
      peak = 0;
      peakUntil = 0;
    },
  };
}

function perclosCard(): CardView {
  const card = new Card('perclos', `PERCLOS (${secondsText(PERCLOS_WINDOW_MS)})`);
  const value = big('0.0%');
  const bar = new Bar(
    [
      { at: RULES.perclosLevel1 / PERCLOS_SCALE, label: percent(RULES.perclosLevel1) },
      { at: RULES.perclosLevel2 / PERCLOS_SCALE, label: percent(RULES.perclosLevel2) },
    ],
    'mon-bar-thick mon-bar-labelled',
  );
  const note = new TextSlot('mon-hint', '');
  card.body.append(value.element, bar.element, el('p', { className: 'mon-hint' }, note.element));
  return {
    card,
    update({ s, isActive }) {
      const pct = s.perclos * 100;
      value.set(`${pct.toFixed(1)}%`);
      const tone: Tone = s.perclos >= RULES.perclosLevel2 ? 'bad' : s.perclos >= RULES.perclosLevel1 ? 'warn' : 'ok';
      value.tone(tone);
      bar.set(s.perclos / PERCLOS_SCALE, tone);
      note.set(s.perclosWarm ? `Share of the last ${secondsText(PERCLOS_WINDOW_MS)} with eyes closed` : `Warming up for ${secondsText(RULES.perclosWarmupMs)}, alerts start after that`);
      card.light(s.t, isActive('FATIGUE') ? 'triggered' : s.perclos >= RULES.perclosLevel1 ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function yawnCard(): CardView {
  const card = new Card('yawn', 'Yawn');
  const marText = small();
  const jawText = small();
  const marBar = new Bar([{ at: RULES.yawnMar }]);
  const jawBar = new Bar([{ at: RULES.yawnJaw }]);
  const marMark = marBar.element.querySelector<HTMLElement>('.mon-bar-mark');
  const timer = small('0.0 s');
  const timerBar = new Bar([]);
  const count = big('0');
  card.body.append(
    el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Yawns in 10 min' }), count.element),
    metricRow('Mouth ratio (MAR)', marText, marBar),
    metricRow('Jaw open', jawText, jawBar),
    metricRow('Yawning for', timer, timerBar),
  );
  let lastThreshold = -1;
  return {
    card,
    update({ s, frame, isActive }) {
      const face = frame.face;
      if (s.marThreshold !== lastThreshold) {
        lastThreshold = s.marThreshold;
        if (marMark) marBar.moveMarker(marMark, s.marThreshold);
      }
      marText.set(face ? fixed(face.mar) : '--');
      jawText.set(face ? fixed(face.jawOpen) : '--');
      marBar.set(face ? face.mar : 0, s.mouthOpen ? 'warn' : 'ok');
      jawBar.set(face ? face.jawOpen : 0, s.mouthOpen ? 'warn' : 'ok');
      timer.set(`${formatSeconds(s.yawnMs)} / ${formatSeconds(s.yawnLimitMs)}`);
      timerBar.set(s.yawnMs / s.yawnLimitMs, isActive('YAWN') ? 'bad' : 'warn');
      count.set(String(s.yawnsRecent));
      card.light(s.t, isActive('YAWN') ? 'triggered' : s.mouthOpen ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function headCard(): CardView {
  const card = new Card('head', 'Head pose');
  const yaw = big();
  const pitch = big();
  const roll = big();
  const yawDelta = small();
  const pitchDelta = small();
  const nodText = small('0.0 s');
  const nodBar = new Bar([]);
  card.body.append(
    el(
      'div',
      { className: 'mon-triple' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Yaw' }), yaw.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Pitch' }), pitch.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Roll' }), roll.element),
    ),
    metricRow('Yaw from baseline', yawDelta),
    metricRow('Pitch from baseline', pitchDelta),
    metricRow(`Head drop beyond ${RULES.nodPitchDeg}\u00b0 for`, nodText, nodBar),
  );
  return {
    card,
    update({ s, frame, isActive }) {
      const face = frame.face;
      yaw.set(face ? `${face.yaw.toFixed(0)}\u00b0` : '--');
      pitch.set(face ? `${face.pitch.toFixed(0)}\u00b0` : '--');
      roll.set(face ? `${face.roll.toFixed(0)}\u00b0` : '--');
      yawDelta.set(face ? signed(s.yawDelta) : '--');
      pitchDelta.set(face ? signed(s.pitchDelta) : '--');
      nodText.set(`${formatSeconds(s.nodMs)} / ${formatSeconds(s.nodLimitMs)}`);
      nodBar.set(s.nodMs / s.nodLimitMs, isActive('HEAD_NOD') ? 'bad' : 'warn');
      card.light(s.t, isActive('HEAD_NOD') ? 'triggered' : s.nodMs > 0 ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function gazeCard(): CardView {
  const card = new Card('gaze', 'Looking away');
  const state = big('--');
  const gazeText = small();
  const gazeBar = new Bar([{ at: RULES.lookAwayGaze }]);
  const timerText = small('0.0 s');
  const timerBar = new Bar([]);
  const level2 = timerBar.addMarker(RULES.lookAwayMs / RULES.lookAwayLevel2Ms);
  card.body.append(
    state.element,
    metricRow('Gaze off baseline', gazeText, gazeBar),
    metricRow('Away for', timerText, timerBar),
    el('p', { className: 'mon-hint', text: `Away when gaze moves from your calibrated look by ${RULES.lookAwayGaze} or yaw passes ${RULES.lookAwayYawDeg}\u00b0.` }),
  );
  return {
    card,
    update({ s, frame, isActive }) {
      const face = frame.face;
      gazeText.set(face ? fixed(s.gazeDelta) : '--');
      gazeBar.set(face ? s.gazeDelta : 0, s.lookingAway ? 'warn' : 'ok');
      state.set(!s.faceVisible ? 'NO FACE' : s.lookingAway ? 'AWAY' : 'ROAD');
      state.tone(!s.faceVisible ? 'idle' : s.lookingAway ? 'warn' : 'ok');
      timerText.set(`${formatSeconds(s.awayMs)} / ${formatSeconds(s.awayLimitMs)}`);
      const max = s.awayLevel2LimitMs;
      timerBar.moveMarker(level2, s.awayLimitMs / max);
      timerBar.set(s.awayMs / max, isActive('LOOK_AWAY') ? 'bad' : 'warn');
      card.light(s.t, isActive('LOOK_AWAY') ? 'triggered' : s.lookingAway ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function phoneCard(): CardView {
  const card = new Card('phone', 'Phone use');
  const score = big('--');
  const found = big('NO');
  const windowText = small('0.0 s');
  const windowBar = new Bar([]);
  const note = new TextSlot('mon-hint', '');
  card.body.append(
    el(
      'div',
      { className: 'mon-split' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Last score' }), score.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Phone seen' }), found.element),
    ),
    metricRow(`Seen in last ${secondsText(RULES.phoneWindowMs)}`, windowText, windowBar),
    el('p', { className: 'mon-hint' }, note.element),
  );
  let heldScore = 0;
  let heldUntil = 0;
  return {
    card,
    update({ s, frame }) {
      if (frame.phoneScore > 0) {
        heldScore = frame.phoneScore;
        heldUntil = s.t + 1200;
      } else if (s.t > heldUntil) {
        heldScore = 0;
      }
      score.set(frame.phoneAvailable ? (heldScore > 0 ? fixed(heldScore) : '--') : 'n/a');
      const seen = heldScore > 0;
      found.set(seen ? 'YES' : 'NO');
      found.tone(seen ? 'bad' : 'ok');
      windowText.set(`${formatSeconds(s.phoneMs)} / ${formatSeconds(s.phoneLimitMs)}`);
      windowBar.set(s.phoneMs / s.phoneLimitMs, s.phoneActive ? 'bad' : 'warn');
      note.set(frame.phoneAvailable ? `Checked at most every ${CADENCE.phoneEveryMs} ms` : 'The phone model is not loaded');
      card.light(s.t, !frame.phoneAvailable ? 'idle' : s.phoneActive ? 'triggered' : s.phoneMs > 0 ? 'building' : 'ok');
    },
  };
}

function lookPhoneCard(): CardView {
  const card = new Card('lookphone', 'Looking at phone');
  const state = big('--');
  const gazeDown = small('--');
  const gazeBar = new Bar([{ at: LOOK_PHONE.gazeDown }]);
  const timerText = small('0.0 s');
  const timerBar = new Bar([]);
  const note = new TextSlot('mon-hint', '');
  card.body.append(
    state.element,
    metricRow('Gaze below road baseline', gazeDown, gazeBar),
    metricRow('Looking for', timerText, timerBar),
    el('p', { className: 'mon-hint' }, note.element),
  );
  return {
    card,
    update({ s, frame, isActive }) {
      const face = frame.face;
      const triggered = isActive('LOOKING_AT_PHONE');
      const stateText = !s.faceVisible
        ? 'NO FACE'
        : s.lookPhone === 'screen'
          ? 'SCREEN'
          : s.lookPhone === 'lap'
            ? 'LAP'
            : 'NO';
      state.set(stateText);
      state.tone(!s.faceVisible ? 'idle' : s.lookPhone === 'no' ? 'ok' : 'bad');
      const down = Math.max(0, -s.gazeDownDelta);
      gazeDown.set(face ? fixed(down) : '--');
      gazeBar.set(face ? down / (LOOK_PHONE.gazeDown * 2) : 0, down >= LOOK_PHONE.gazeDown ? 'warn' : 'ok');
      timerText.set(`${formatSeconds(s.lookPhoneMs)} / ${formatSeconds(s.lookPhoneLimitMs)}`);
      timerBar.set(s.lookPhoneMs / s.lookPhoneLimitMs, triggered ? 'bad' : 'warn');
      const parts: string[] = [];
      if (!s.lookPhoneScreenAvailable) {
        parts.push('Screen check off: the phone is almost straight ahead of the road view, so looking at it cannot be told from looking at the road.');
      }
      parts.push(s.phoneGazeDown ? 'A phone is in view and the eyes point down.' : `Lap: eyes ${LOOK_PHONE.gazeDown} below the road view, or head tipped down beyond ${LOOK_PHONE.pitchDeg}\u00b0 with a smaller drop. Staring at the phone with lowered lids is not an eye closure.`);
      note.set(parts.join(' '));
      card.light(s.t, triggered ? 'triggered' : s.lookPhone !== 'no' ? 'building' : s.faceVisible ? 'ok' : 'idle');
    },
  };
}

function faceCard(): CardView {
  const card = new Card('face', 'Face presence');
  const state = big('--');
  const lost = small('0 ms');
  const bar = new Bar([]);
  card.body.append(state.element, metricRow('Lost for', lost, bar));
  return {
    card,
    update({ s, isActive }) {
      state.set(s.faceVisible ? 'DETECTED' : 'LOST');
      state.tone(s.faceVisible ? 'ok' : 'bad');
      lost.set(`${formatSeconds(s.faceLostMs)} / ${formatSeconds(s.faceLostLimitMs)}`);
      const triggered = isActive('NO_FACE') || isActive('CAMERA_BLOCKED');
      bar.set(s.faceLostMs / s.faceLostLimitMs, triggered ? 'bad' : 'warn');
      card.light(s.t, triggered ? 'triggered' : !s.faceVisible ? 'building' : 'ok');
    },
  };
}

function standCard(): CardView {
  const card = new Card('stand', 'Stand');
  const state = big('--');
  const angle = small('--');
  const bar = new Bar([{ at: 1 }]);
  const note = new TextSlot('mon-hint', '');
  card.body.append(
    state.element,
    metricRow('Angle from reference', angle, bar),
    el('p', { className: 'mon-hint' }, note.element),
  );
  return {
    card,
    update({ s, env, isActive }) {
      const mount = env.mount;
      if (!mount || mount.status === 'unavailable') {
        state.set('--');
        state.tone('idle');
        angle.set('--');
        bar.set(0, 'warn');
        note.set('Motion sensors not available');
        card.light(s.t, 'idle');
        return;
      }
      const removed = mount.status === 'removed' || isActive('DEVICE_REMOVED');
      state.set(removed ? 'REMOVED' : mount.status === 'mounted' ? 'IN STAND' : 'MEASURING');
      state.tone(removed ? 'bad' : mount.status === 'mounted' ? 'ok' : 'idle');
      angle.set(mount.angleDeg === null ? '--' : `${mount.angleDeg.toFixed(0)}° / ${MOUNT.removedAngleDeg}°`);
      bar.set(mount.angleDeg === null ? 0 : mount.angleDeg / MOUNT.removedAngleDeg, removed ? 'bad' : 'warn');
      note.set(
        removed
          ? `The phone is out of its stand. It clears after it stays within ${MOUNT.restoredAngleDeg}° for ${MOUNT.restoredHoldMs / 1000} s.`
          : mount.status === 'calibrating'
            ? 'Taking the reference orientation. Keep the phone still.'
            : `Removed when tilted more than ${MOUNT.removedAngleDeg}° for ${MOUNT.removedHoldMs / 1000} s, or when handled.`,
      );
      card.light(s.t, removed ? 'triggered' : mount.status === 'mounted' ? 'ok' : 'building');
    },
  };
}

function cameraCard(): CardView {
  const card = new Card('camera', 'Camera quality');
  const lum = big('--');
  const bar = new Bar([{ at: LOW_LIGHT_MEAN / 255 }]);
  const low = el('span', { className: 'mon-flag', text: 'LOW LIGHT' });
  const blocked = el('span', { className: 'mon-flag', text: 'BLOCKED' });
  card.body.append(
    el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Luminance (0 to 255)' }), lum.element),
    bar.element,
    el('div', { className: 'mon-flags' }, low, blocked),
    el('p', { className: 'mon-hint', text: `Low light below ${LOW_LIGHT_MEAN}. Blocked when the frame is a flat, dark image (spread under ${BLOCKED_STD_DEV}).` }),
  );
  let lowOn = false;
  let blockedOn = false;
  return {
    card,
    update({ s, isActive }) {
      lum.set(s.luminance === null ? '--' : String(Math.round(s.luminance)));
      bar.set((s.luminance ?? 0) / 255, s.lowLight || s.blocked ? 'warn' : 'ok');
      if (s.lowLight !== lowOn) {
        lowOn = s.lowLight;
        low.dataset.on = String(lowOn);
      }
      if (s.blocked !== blockedOn) {
        blockedOn = s.blocked;
        blocked.dataset.on = String(blockedOn);
      }
      const triggered = isActive('CAMERA_BLOCKED') || isActive('LOW_LIGHT');
      card.light(s.t, s.luminance === null ? 'idle' : triggered ? 'triggered' : s.lowLight || s.blocked ? 'building' : 'ok');
    },
  };
}

function performanceCard(): CardView {
  const card = new Card('performance', 'Performance');
  const fps = big('--');
  const worker = big('--');
  const main = big('--');
  const backend = small('--');
  const dropped = small('0');
  const profile = small('--');
  const delegate = small('--');
  card.body.append(
    el(
      'div',
      { className: 'mon-triple' },
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Frames / s' }), fps.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Worker ms' }), worker.element),
      el('div', { className: 'mon-stat' }, el('span', { className: 'mon-label', text: 'Main ms' }), main.element),
    ),
    metricRow('Models run in', backend),
    metricRow('Dropped frames', dropped),
    metricRow('Quality profile', profile),
    metricRow('Delegate', delegate),
    el('p', { className: 'mon-hint', text: `At most ${CADENCE.targetFps} frames a second are analysed. Worker ms is model time off the main thread; Main ms is everything the page itself does per frame.` }),
  );
  return {
    card,
    update({ s, frame, env }) {
      fps.set(frame.fps > 0 ? frame.fps.toFixed(0) : '--');
      worker.set(frame.backend === 'worker' && frame.workerMs > 0 ? frame.workerMs.toFixed(0) : frame.backend === 'main' ? 'n/a' : '--');
      main.set(frame.mainMs > 0 ? frame.mainMs.toFixed(0) : '--');
      backend.set(frame.backend === 'worker' ? 'worker' : frame.backend === 'main' ? 'main thread' : '--');
      dropped.set(String(frame.droppedFrames));
      profile.set(env.profile);
      delegate.set(env.delegate);
      const slow = frame.processingMs > 50 || env.profile === 'reduced';
      card.light(s.t, frame.fps === 0 ? 'idle' : slow ? 'building' : 'ok');
    },
  };
}

/** Builds all detector cards in display order. The sparkline belongs to the blinks card. */
export function createCards(spark: Sparkline): CardView[] {
  return [
    fatigueCard(),
    eyesCard(),
    blinkCard(spark),
    microsleepCard(),
    perclosCard(),
    yawnCard(),
    headCard(),
    gazeCard(),
    phoneCard(),
    lookPhoneCard(),
    faceCard(),
    standCard(),
    cameraCard(),
    performanceCard(),
  ];
}
