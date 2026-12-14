import { TripSession, type HudState } from '../app/tripSession';
import { POLICY } from '../alerts/policy';
import type { DriverState } from '../detection/types';
import { button, el, eventLabel, formatDuration } from './dom';
import { applyDriveTheme } from './driveTheme';
import { onLongPress } from './longPress';
import { MonitorView } from './monitor/view';
import type { ScreenFactory } from './screen';

const STATE_TEXT: Record<DriverState, string> = { ok: 'OK', caution: 'CAUTION', danger: 'DANGER' };

export const driveScreen: ScreenFactory = (ctx) => {
  const { runtime } = ctx;
  const { settings, baseline } = ctx.store.state;
  let session: TripSession | null = null;
  let previewOn = false;
  let previousState: DriverState | null = null;
  let stopping = false;
  let monitorOn = false;
  let monitor: MonitorView | null = null;
  const cleanups: (() => void)[] = [];
  cleanups.push(applyDriveTheme(settings.driveTheme));

  const ringLabel = el('span', { className: 'ring-label' });
  const scoreValue = el('span', { className: 'score-value' });
  const ring = el('div', { className: 'ring ring-ok', attrs: { role: 'img' } },
    el('div', { className: 'ring-inner' }, ringLabel, el('span', { className: 'score-line' }, scoreValue, el('span', { className: 'score-unit', text: ' / 100' }))),
  );
  const scoreCaption = el('p', { className: 'score-caption', text: 'Fatigue score' });
  const elapsed = el('p', { className: 'trip-time', attrs: { 'aria-label': 'Trip time' } });
  const indicators = el('ul', { className: 'indicators', attrs: { 'aria-label': 'System status' } });
  const announcer = el('p', { className: 'visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });
  const errorText = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const previewSlot = el('div', { className: 'drive-preview' });

  // Level 1 and 2: a banner that never blocks the screen.
  const banner = el('p', { className: 'alert-banner', attrs: { role: 'status', hidden: '' } });

  // Level 3: a large banner at the top. One tap silences the siren; it stops by itself once the driver looks recovered.
  const sirenMessage = el('span', { className: 'alert-siren-message' });
  const sirenMain = el('button', { className: 'alert-siren-main', attrs: { type: 'button' } },
    sirenMessage,
    el('span', { className: 'alert-siren-hint', text: `Tap to silence for ${POLICY.silenceMs / 1000} s` }),
  );
  sirenMain.addEventListener('click', () => session?.silence());
  const sirenFalseAlarm = button('False alarm', () => reportFalseAlarm(true), 'button-secondary');
  const sirenBanner = el('div', { className: 'alert-siren', attrs: { role: 'alert', hidden: '' } }, sirenMain, sirenFalseAlarm);

  const resumeText = el('p', { className: 'alert-text' });
  const resumeOverlay = el('div', { className: 'alert-overlay alert-resume', attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Monitoring resumed', hidden: '' } },
    el('h2', { text: 'Monitoring was paused' }),
    resumeText,
    button('Resume', () => {
      void ctx.alarm.unlock();
      session?.dismissResume();
    }, 'button-primary button-huge'),
  );

  const previewToggle = button('Show preview', () => {
    previewOn = !previewOn;
    previewToggle.textContent = previewOn ? 'Hide preview' : 'Show preview';
    previewToggle.setAttribute('aria-pressed', String(previewOn));
    runtime.mount(previewSlot, previewOn);
    previewSlot.hidden = !previewOn;
  }, 'button-secondary');
  previewToggle.setAttribute('aria-pressed', 'false');
  previewSlot.hidden = true;

  const monitorToggle = button('Show monitor', () => toggleMonitor(), 'button-secondary');
  monitorToggle.setAttribute('aria-pressed', 'false');
  const monitorSlot = el('section', { className: 'drive-monitor', attrs: { hidden: '', 'aria-label': 'Live detector monitor' } });

  const falseAlarmButton = button('Report false alarm', () => reportFalseAlarm(false), 'button-quiet');
  falseAlarmButton.disabled = true;

  const stopButton = el('button', { className: 'button-danger stop-button', attrs: { type: 'button', 'aria-label': 'Hold to stop trip' } },
    el('span', { className: 'stop-fill' }),
    el('span', { className: 'stop-text', text: 'Hold to stop trip' }),
  );
  cleanups.push(onLongPress(stopButton, () => void stopTrip()));

  const element = el('main', { className: 'drive drive-ok' },
    el('header', { className: 'drive-top' }, indicators),
    el('section', { className: 'drive-center' }, ring, scoreCaption, elapsed),
    previewSlot,
    errorText,
    el('footer', { className: 'drive-actions' }, previewToggle, monitorToggle, falseAlarmButton, stopButton),
    monitorSlot,
    banner,
    sirenBanner,
    resumeOverlay,
    announcer,
  );
  // Keep the video decoding even though no preview is shown.
  runtime.mount(previewSlot, false);

  /** Connects the detector panel to the running trip, if both exist. */
  function connectMonitor(): void {
    if (!monitor || !session) return;
    monitor.reset();
    monitor.attach(session);
    session.setFeed(monitor.feed);
  }

  function createMonitor(): MonitorView {
    const view = new MonitorView(runtime);
    let overlayOn = true;
    const overlayButton = button('Overlay on', () => {
      overlayOn = !overlayOn;
      overlayButton.textContent = overlayOn ? 'Overlay on' : 'Overlay off';
      overlayButton.setAttribute('aria-pressed', String(overlayOn));
      view.setOverlayVisible(overlayOn);
    }, 'button-secondary');
    overlayButton.setAttribute('aria-pressed', 'true');
    view.controls.append(overlayButton);
    return view;
  }

  function toggleMonitor(): void {
    monitorOn = !monitorOn;
    monitorToggle.textContent = monitorOn ? 'Hide monitor' : 'Show monitor';
    monitorToggle.setAttribute('aria-pressed', String(monitorOn));
    monitorSlot.hidden = !monitorOn;
    if (monitorOn) {
      monitor ??= createMonitor();
      monitorSlot.replaceChildren(monitor.element);
      monitor.mountVideo();
      // The video lives in the monitor preview while it is open.
      previewSlot.hidden = true;
      previewToggle.disabled = true;
      connectMonitor();
    } else {
      session?.setFeed(null);
      monitor?.attach(null);
      runtime.mount(previewSlot, previewOn);
      previewSlot.hidden = !previewOn;
      previewToggle.disabled = false;
    }
  }

  let lastAlertId: string | null = null;
  const reported = new Set<string>();

  /** Flags the most recent alert. From the siren banner the siren is also silenced. */
  function reportFalseAlarm(silence: boolean): void {
    if (!session || !lastAlertId) return;
    const id = lastAlertId;
    reported.add(id);
    void session.markFalseAlarm(id);
    if (silence) session.silence();
    announcer.textContent = 'Alert reported as a false alarm';
    falseAlarmButton.disabled = true;
  }

  /** Writes text only when it differs, so a steady value causes no DOM work. */
  const setText = (node: HTMLElement, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
  };
  const setHidden = (node: HTMLElement, hidden: boolean): void => {
    if (node.hidden !== hidden) node.hidden = hidden;
  };
  const setClass = (node: HTMLElement, className: string): void => {
    if (node.className !== className) node.className = className;
  };
  let lastIndicators = '';
  let lastRing = '';
  const indicator = (text: string, tone: 'ok' | 'warn' | 'bad'): HTMLElement =>
    el('li', { className: `indicator indicator-${tone}`, text });

  const render = (hud: HudState) => {
    const { state, fatigueScore, lastEvent } = hud.status;
    setClass(element, `drive drive-${state}`);
    setClass(ring, `ring ring-${state}`);
    const ringText = `Driver status ${STATE_TEXT[state].toLowerCase()}, fatigue score ${fatigueScore} of 100`;
    if (ringText !== lastRing) {
      lastRing = ringText;
      ring.setAttribute('aria-label', ringText);
    }
    setText(ringLabel, STATE_TEXT[state]);
    setText(scoreValue, String(fatigueScore));
    setText(elapsed, formatDuration(hud.elapsedMs));
    if (previousState !== state) {
      announcer.textContent = `Status ${STATE_TEXT[state].toLowerCase()}`;
      previousState = state;
    }

    const items: [string, 'ok' | 'warn' | 'bad'][] = [];
    const { online, pendingSync, account } = ctx.store.state;
    if (hud.wakeLock === 'held') items.push(['Screen awake', 'ok']);
    else items.push([hud.wakeLock === 'unsupported' ? 'Screen may turn off' : 'Screen lock lost', 'warn']);
    if (!online) items.push(['Offline', 'warn']);
    if (account.signedIn && pendingSync > 0) items.push([`${pendingSync} waiting to sync`, 'warn']);
    if (hud.reducedQuality) items.push(['Reduced quality', 'warn']);
    if (hud.camera === 'reconnecting' || hud.camera === 'failed') items.push(['Camera reconnecting', 'bad']);
    const key = items.map(([text, tone]) => `${tone}:${text}`).join('|');
    if (key !== lastIndicators) {
      lastIndicators = key;
      indicators.replaceChildren(...items.map(([text, tone]) => indicator(text, tone)));
    }

    const level = hud.alert.level;
    const label = lastEvent ? eventLabel(lastEvent.type) : 'Alert';
    if (lastEvent && lastEvent.level > 0) lastAlertId = lastEvent.id;
    falseAlarmButton.disabled = lastAlertId === null || reported.has(lastAlertId);
    sirenFalseAlarm.disabled = lastAlertId !== null && reported.has(lastAlertId);

    const siren = level === 3;
    setHidden(sirenBanner, !siren);
    if (siren) {
      setText(sirenMessage, lastEvent?.type === 'MICROSLEEP' ? 'Microsleep detected. Find a safe place to stop.' : 'Drowsiness detected. Find a safe place to stop.');
      sirenBanner.dataset.silenced = String(hud.alert.silenced);
    }
    setHidden(banner, level === 0 || siren);
    if (level === 1 || level === 2) {
      banner.dataset.level = String(level);
      setText(banner, label);
    }

    setHidden(resumeOverlay, hud.resume === null);
    if (hud.resume) {
      setText(resumeText, `Monitoring stopped for ${Math.max(1, Math.round(hud.resume.hiddenMs / 1000))} s while the app was in the background. Keep this screen open while driving.`);
    }
  };

  async function stopTrip(): Promise<void> {
    if (!session || stopping) return;
    stopping = true;
    const finished = session;
    try {
      const record = await finished.stop();
      session = null;
      ctx.navigate({ name: 'summary', param: record.id });
    } catch {
      errorText.textContent = 'The trip could not be saved. Try stopping again.';
      stopping = false;
    }
  }

  const begin = async () => {
    if (!baseline || runtime.camera.state !== 'active') {
      ctx.navigate({ name: 'setup' });
      return;
    }
    const next = new TripSession({
      runtime,
      alarm: ctx.alarm,
      voice: ctx.voice,
      haptics: ctx.haptics,
      flash: ctx.flash,
      outbox: ctx.syncEnabled() ? ctx.outbox : null,
      settings,
      baseline: baseline.baseline,
    });
    cleanups.push(next.on('hud', render));
    cleanups.push(next.on('error', () => { errorText.textContent = 'Some data could not be saved on this device.'; }));
    session = next;
    try {
      await next.start();
      if (monitorOn) connectMonitor();
    } catch {
      session = null;
      errorText.textContent = 'Monitoring could not be started. Go back and check the camera.';
    }
  };
  void begin();

  // Connection and sync indicators change independently of the engine.
  const unsubscribe = ctx.store.subscribe(() => session?.refresh());
  cleanups.push(unsubscribe);

  return {
    element,
    dispose: () => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      session?.setFeed(null);
      monitor?.dispose();
      if (session?.active) void session.stop();
    },
  };
};
