import { CALIBRATION_DURATION_MS, Calibrator, type CalibrationFailure } from '../detection/calibration';
import { PreviewAnalyzer } from '../vision/previewAnalyzer';
import { loadCarriedEvidence } from '../app/carryOver';
import { TripSession, type HudState } from '../app/tripSession';
import type { PauseCause } from '../app/monitoringWatchdog';
import { POLICY } from '../alerts/policy';
import { CALM_SENTENCE } from '../shared/fatigueTrend';
import type { Baseline, DriverState } from '../detection/types';
import { button, el, eventLabel, formatDuration } from './dom';
import { FAILURE_TEXT } from './calibrate';
import { applyDriveTheme } from './driveTheme';
import { onLongPress } from './longPress';
import { MonitorView } from './monitor/view';
import type { ScreenFactory } from './screen';

const SETTINGS_REFRESH_MS = 5 * 60_000;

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
  // Trip fatigue builds over the drive and fades slowly. The note appears only when there is something to say.
  const tripLine = el('p', { className: 'trip-fatigue' });
  const tripNote = el('p', { className: 'trip-note', attrs: { hidden: '' } });
  const elapsed = el('p', { className: 'trip-time', attrs: { 'aria-label': 'Trip time' } });
  const indicators = el('ul', { className: 'indicators', attrs: { 'aria-label': 'System status' } });
  const announcer = el('p', { className: 'visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });
  const errorText = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  // Stays on screen while the screen cannot be held awake: a phone that turns its screen off stops the monitoring.
  const screenWarning = el('section', { className: 'notice notice-warn drive-screen-warning', attrs: { role: 'alert', hidden: '' } },
    el('h2', { text: 'The screen may turn off' }),
    el('p', { text: 'The phone is not keeping the screen on, and monitoring stops when it turns off. Turn off battery saver, keep this app open and in front, and raise the screen timeout in the phone settings.' }),
  );
  // The driver is always told while pictures are being sent.
  const pictureNotice = el('p', { className: 'notice drive-picture-notice', text: 'Live picture shared with your employer every 5 s', attrs: { role: 'status', hidden: '' } });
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

  // Detection comes back by itself after a pause; this notice only tells the driver, and goes away on its own.
  const resumeText = el('span', { className: 'drive-resume-text' });
  const resumeNotice = el('section', { className: 'notice drive-resume-notice', attrs: { role: 'status', hidden: '' } },
    resumeText,
    button('OK', () => {
      void ctx.alarm.unlock();
      session?.dismissResume();
    }, 'button-quiet'),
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

  const recalibrateButton = button('Recalibrate', () => void startRecalibration(), 'button-quiet');

  // In-place calibration: detection is paused, the driver looks at the road for 10 seconds, then detection resumes.
  const calibrationCountdown = el('p', { className: 'countdown', attrs: { role: 'timer', 'aria-live': 'off' } });
  const calibrationBar = el('progress', { attrs: { max: '100', value: '0', 'aria-label': 'Calibration progress' } });
  const calibrationMessage = el('p', { className: 'alert-text', attrs: { role: 'alert' } });
  const calibrationActions = el('div', { className: 'stack' });
  const calibrationOverlay = el('div', { className: 'alert-overlay alert-resume', attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Recalibration', hidden: '' } },
    el('h2', { text: 'Recalibrating' }),
    el('p', { className: 'alert-text', text: 'Detection is paused. Look at the road ahead, not at the phone.' }),
    calibrationCountdown,
    calibrationBar,
    calibrationMessage,
    calibrationActions,
  );

  const stopButton = el('button', { className: 'button-danger stop-button', attrs: { type: 'button', 'aria-label': 'Hold to stop trip' } },
    el('span', { className: 'stop-fill' }),
    el('span', { className: 'stop-text', text: 'Hold to stop trip' }),
  );
  cleanups.push(onLongPress(stopButton, () => void stopTrip()));

  const element = el('main', { className: 'drive drive-ok' },
    el('header', { className: 'drive-top' }, indicators, screenWarning, resumeNotice, pictureNotice),
    el('section', { className: 'drive-center' }, ring, scoreCaption, tripLine, tripNote, elapsed),
    previewSlot,
    errorText,
    el('footer', { className: 'drive-actions' }, previewToggle, monitorToggle, falseAlarmButton, recalibrateButton, stopButton),
    monitorSlot,
    banner,
    sirenBanner,
    calibrationOverlay,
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

  let calibrating = false;
  let calibrationAnalyzer: PreviewAnalyzer | null = null;
  let calibrationTimer: ReturnType<typeof setInterval> | null = null;
  cleanups.push(() => stopCalibrationRun());

  function stopCalibrationRun(): void {
    calibrationAnalyzer?.stop();
    calibrationAnalyzer = null;
    if (calibrationTimer) clearInterval(calibrationTimer);
    calibrationTimer = null;
  }

  /** Leaves the calibration overlay and continues detection, with the new baseline when there is one. */
  function endRecalibration(next?: Baseline): void {
    stopCalibrationRun();
    calibrating = false;
    calibrationOverlay.hidden = true;
    session?.resumeDetection(next);
    announcer.textContent = next ? 'Recalibrated. Monitoring resumed.' : 'Monitoring resumed.';
  }

  function offerCalibration(failure?: CalibrationFailure): void {
    stopCalibrationRun();
    calibrationCountdown.textContent = '';
    calibrationBar.value = 0;
    calibrationMessage.textContent = failure ? FAILURE_TEXT[failure] : '';
    calibrationActions.replaceChildren(
      button(failure ? 'Try again' : 'Begin 10 s calibration', () => void runRecalibration(), 'button-primary button-huge'),
      button('Cancel', () => endRecalibration(), 'button-quiet'),
    );
  }

  async function startRecalibration(): Promise<void> {
    if (!session || calibrating || stopping || session.isAlerting()) return;
    calibrating = true;
    session.pauseDetection();
    calibrationOverlay.hidden = false;
    offerCalibration();
  }

  async function runRecalibration(): Promise<void> {
    calibrationMessage.textContent = '';
    calibrationActions.replaceChildren(button('Cancel', () => endRecalibration(), 'button-quiet'));
    try {
      const models = await runtime.loadModels();
      if (!calibrating) return;
      const calibrator = new Calibrator();
      const startedAt = performance.now();
      const tick = () => {
        const now = performance.now();
        const done = calibrator.progress(now);
        calibrationBar.value = Math.round(done * 100);
        const remaining = Math.max(0, Math.ceil((CALIBRATION_DURATION_MS - done * CALIBRATION_DURATION_MS) / 1000));
        calibrationCountdown.textContent = done > 0 ? `${remaining} s` : 'Starting';
        const stalled = done === 0 && now - startedAt > CALIBRATION_DURATION_MS * 1.5;
        if (done < 1 && !stalled) return;
        stopCalibrationRun();
        const result = calibrator.result();
        if (!result.ok) {
          offerCalibration(result.reason);
          return;
        }
        void ctx.storeBaseline(result.baseline).then(() => endRecalibration(result.baseline));
      };
      calibrationAnalyzer = new PreviewAnalyzer(runtime.video, models.landmarker, (data) => calibrator.add(data.t, data.face));
      calibrationAnalyzer.start();
      calibrationTimer = setInterval(tick, 100);
    } catch {
      offerCalibration('TOO_FEW_SAMPLES');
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
    setText(tripLine, `Trip fatigue ${hud.status.tripFatigue}`);
    const note = hud.comparison?.now && hud.comparison.sentence !== CALM_SENTENCE ? hud.comparison.sentence : '';
    setText(tripNote, note);
    setHidden(tripNote, note === '');
    setText(elapsed, formatDuration(hud.elapsedMs));
    if (previousState !== state) {
      announcer.textContent = `Status ${STATE_TEXT[state].toLowerCase()}`;
      previousState = state;
    }

    const items: [string, 'ok' | 'warn' | 'bad'][] = [];
    const { online, pendingSync, account } = ctx.store.state;
    if (hud.wakeLock === 'held') items.push(['Screen awake', 'ok']);
    else items.push([hud.wakeLock === 'unsupported' ? 'Screen may turn off' : 'Screen lock lost', 'warn']);
    setHidden(screenWarning, !hud.screenAtRisk);
    setHidden(pictureNotice, !hud.sharingPictures);
    if (hud.offline) items.push(['Offline: live view unavailable', 'warn']);
    else if (!online) items.push(['Offline', 'warn']);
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

    // Recalibration is offered only while no alert is active, and never over the calibration itself.
    setHidden(recalibrateButton, level > 0 || calibrating);
    setHidden(resumeNotice, hud.resume === null);
    if (hud.resume) setText(resumeText, resumeMessage(hud.resume.pausedMs, hud.resume.cause));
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
    const driverId = ctx.auth.state.userId;
    const carriedEvidence = await loadCarriedEvidence(driverId);
    const next = new TripSession({
      runtime,
      alarm: ctx.alarm,
      voice: ctx.voice,
      haptics: ctx.haptics,
      flash: ctx.flash,
      outbox: ctx.syncEnabled() ? ctx.outbox : null,
      live: ctx.livePush(),
      livePictures: ctx.livePictures(),
      driverId,
      carriedEvidence,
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

  // Connection and sync indicators change independently of the engine, and so can the employer's picture setting.
  const unsubscribe = ctx.store.subscribe((state) => {
    session?.setLivePictures(state.settings.livePictures);
    session?.refresh();
  });
  cleanups.push(unsubscribe);
  // The employer may switch live pictures on or off during a trip, so the setting is read again now and then.
  void ctx.refreshAlertSettings();
  const settingsTimer = setInterval(() => void ctx.refreshAlertSettings(), SETTINGS_REFRESH_MS);
  cleanups.push(() => clearInterval(settingsTimer));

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

const PAUSE_REASONS: Record<PauseCause, string> = {
  background: 'while the app was in the background',
  call: 'during a possible phone call',
  camera: 'while the camera was unavailable',
  stalled: 'while detection was restarted',
};

/** The notice shown once detection is back after a pause. */
export function resumeMessage(pausedMs: number, cause: PauseCause): string {
  const seconds = Math.max(1, Math.round(pausedMs / 1000));
  const span = seconds >= 120 ? `${Math.round(seconds / 60)} min` : `${seconds} s`;
  const keepOpen = cause === 'background' ? ' Keep this screen open while driving.' : '';
  return `Monitoring resumed automatically. It was paused for ${span} ${PAUSE_REASONS[cause]}.${keepOpen}`;
}
