import { TripSession, type HudState } from '../app/tripSession';
import type { DriverState } from '../detection/types';
import { button, el, eventLabel, formatDuration } from './dom';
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

  const alertTitle = el('h2', { className: 'alert-title' });
  const awakeButton = button("I'm awake", () => session?.acknowledge(), 'button-primary button-huge');
  const falseAlarmOverlayButton = button('False alarm', () => reportFalseAlarm(true), 'button-secondary button-large');
  const alertOverlay = el('div', { className: 'alert-overlay', attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'alert-title', hidden: '' } },
    alertTitle,
    el('p', { className: 'alert-text', text: 'Stay alert. If you are tired, stop in a safe place and rest.' }),
    awakeButton,
    falseAlarmOverlayButton,
  );
  alertTitle.id = 'alert-title';

  const banner = el('p', { className: 'alert-banner', attrs: { role: 'status', hidden: '' } });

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
    alertOverlay,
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

  /** Flags the most recent alert. From the alarm overlay the driver is also acknowledged. */
  function reportFalseAlarm(acknowledge: boolean): void {
    if (!session || !lastAlertId) return;
    const id = lastAlertId;
    reported.add(id);
    void session.markFalseAlarm(id);
    if (acknowledge) session.acknowledge();
    announcer.textContent = 'Alert reported as a false alarm';
    falseAlarmButton.disabled = true;
  }

  const indicator = (text: string, tone: 'ok' | 'warn' | 'bad'): HTMLElement =>
    el('li', { className: `indicator indicator-${tone}`, text });

  const render = (hud: HudState) => {
    const { state, fatigueScore, lastEvent } = hud.status;
    element.className = `drive drive-${state}`;
    ring.className = `ring ring-${state}`;
    ring.setAttribute('aria-label', `Driver status ${STATE_TEXT[state].toLowerCase()}, fatigue score ${fatigueScore} of 100`);
    ringLabel.textContent = STATE_TEXT[state];
    scoreValue.textContent = String(fatigueScore);
    elapsed.textContent = formatDuration(hud.elapsedMs);
    if (previousState !== state) {
      announcer.textContent = `Status ${STATE_TEXT[state].toLowerCase()}`;
      previousState = state;
    }

    const items: HTMLElement[] = [];
    const { online, pendingSync, account } = ctx.store.state;
    if (hud.wakeLock === 'held') items.push(indicator('Screen awake', 'ok'));
    else items.push(indicator(hud.wakeLock === 'unsupported' ? 'Screen may turn off' : 'Screen lock lost', 'warn'));
    if (!online) items.push(indicator('Offline', 'warn'));
    if (account.signedIn && pendingSync > 0) items.push(indicator(`${pendingSync} waiting to sync`, 'warn'));
    if (hud.reducedQuality) items.push(indicator('Reduced quality', 'warn'));
    if (hud.camera === 'reconnecting' || hud.camera === 'failed') items.push(indicator('Camera reconnecting', 'bad'));
    indicators.replaceChildren(...items);

    const needsAck = hud.alert.needsAcknowledge;
    const alerting = hud.alert.level > 0;
    const label = lastEvent ? eventLabel(lastEvent.type) : 'Alert';
    if (lastEvent && lastEvent.level > 0) lastAlertId = lastEvent.id;
    falseAlarmButton.disabled = lastAlertId === null || reported.has(lastAlertId);
    falseAlarmOverlayButton.disabled = lastAlertId !== null && reported.has(lastAlertId);
    alertOverlay.hidden = !needsAck;
    alertTitle.textContent = label;
    if (needsAck && document.activeElement !== awakeButton) awakeButton.focus();
    banner.hidden = !alerting || needsAck;
    banner.textContent = alerting ? label : '';

    resumeOverlay.hidden = hud.resume === null;
    if (hud.resume) {
      resumeText.textContent = `Monitoring stopped for ${Math.max(1, Math.round(hud.resume.hiddenMs / 1000))} s while the app was in the background. Keep this screen open while driving.`;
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
