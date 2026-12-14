import { Flash } from '../alerts/flash';
import { LiveSession } from '../app/liveSession';
import { CameraError } from '../camera/errors';
import { CALIBRATION_DURATION_MS, Calibrator, type CalibrationFailure } from '../detection/calibration';
import type { AlertLevel, Baseline } from '../detection/types';
import { PreviewAnalyzer } from '../vision/previewAnalyzer';
import { FAILURE_TEXT } from './calibrate';
import { button, el } from './dom';
import { MonitorView } from './monitor/view';
import { appFooter } from './installFooter';
import { appHeader, type ScreenFactory } from './screen';

/** Live detection monitor: shows every detector working, and saves nothing. */
export const liveScreen: ScreenFactory = (ctx) => {
  const { runtime } = ctx;
  const view = new MonitorView(runtime);
  let session: LiveSession | null = null;
  let analyzer: PreviewAnalyzer | null = null;
  let calibrationTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;
  let baseline: Baseline | null = ctx.store.state.baseline?.baseline ?? null;
  let soundOn = true;
  let overlayOn = true;

  const flashInner = el('div', { className: 'mon-flash-inner' });
  const flashHost = el('div', { className: 'mon-flash', attrs: { 'aria-hidden': 'true' } }, flashInner);
  const flash = new Flash(flashInner);

  const status = el('p', { className: 'mon-status-line', attrs: { role: 'status' } });
  // A small hint for level 1 alerts, and a larger notice while the siren plays. Neither blocks the screen.
  const hint = el('p', { className: 'alert-banner', attrs: { role: 'status', hidden: '' } });
  const showAlertLevel = (level: AlertLevel): void => {
    hint.hidden = level === 0;
    if (level === 0) return;
    hint.dataset.level = String(level);
    hint.textContent = level === 1 ? 'Warning' : level === 2 ? 'Alert' : 'Microsleep detected. Find a safe place to stop.';
  };
  const errorText = el('p', { className: 'error-text', attrs: { role: 'alert' } });

  const soundButton = button('', () => toggleSound(), 'button-secondary');
  const overlayButton = button('', () => toggleOverlay(), 'button-secondary');
  const recalibrateButton = button('Recalibrate', () => showCalibration(), 'button-secondary');
  const backButton = button('Back', () => ctx.navigate({ name: 'home' }), 'button-quiet');
  recalibrateButton.disabled = true;

  const renderToggles = () => {
    soundButton.textContent = soundOn ? 'Sound on' : 'Sound off';
    soundButton.setAttribute('aria-pressed', String(soundOn));
    overlayButton.textContent = overlayOn ? 'Overlay on' : 'Overlay off';
    overlayButton.setAttribute('aria-pressed', String(overlayOn));
  };

  function toggleSound(): void {
    soundOn = !soundOn;
    renderToggles();
    session?.setSound(soundOn);
    ctx.alarm.setVolume(ctx.store.state.settings.volume);
    // Switching on inside a tap also unlocks audio and confirms that it works.
    if (soundOn) void ctx.alarm.testTone();
  }

  function toggleOverlay(): void {
    overlayOn = !overlayOn;
    renderToggles();
    view.setOverlayVisible(overlayOn);
  }

  // Calibration panel, shown when there is no stored calibration or on request.
  const calibrationText = el('p', {
    className: 'lead',
    text: 'Mount the phone where it will stay. Sit as you drive and look at the road ahead, not at the phone. This takes 10 seconds and is remembered for your trips.',
  });
  const countdown = el('p', { className: 'countdown', attrs: { role: 'timer', 'aria-live': 'off' } });
  const progress = el('progress', { attrs: { max: '100', value: '0', 'aria-label': 'Calibration progress' } });
  const calibrationMessage = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const calibrationActions = el('div', { className: 'stack' });
  const calibrationPanel = el('section', { className: 'card stack mon-calibrate', attrs: { hidden: '' } },
    el('h2', { text: 'Quick calibration' }),
    calibrationText,
    countdown,
    progress,
    calibrationMessage,
    calibrationActions,
  );

  function stopCalibration(): void {
    analyzer?.stop();
    analyzer = null;
    if (calibrationTimer) clearInterval(calibrationTimer);
    calibrationTimer = null;
  }

  function stopSession(): void {
    session?.stop();
    session = null;
    showAlertLevel(0);
    view.attach(null);
  }

  function showCalibration(failure?: CalibrationFailure): void {
    stopSession();
    stopCalibration();
    baseline = null;
    recalibrateButton.disabled = true;
    calibrationPanel.hidden = false;
    countdown.textContent = '';
    progress.value = 0;
    calibrationMessage.textContent = failure ? FAILURE_TEXT[failure] : '';
    status.textContent = 'Calibrate to start monitoring';
    calibrationActions.replaceChildren(button(failure ? 'Try again' : 'Begin 10 s calibration', () => void runCalibration(), 'button-primary button-large'));
  }

  async function runCalibration(): Promise<void> {
    calibrationMessage.textContent = '';
    calibrationActions.replaceChildren(button('Cancel', () => showCalibration(), 'button-quiet'));
    try {
      const models = await runtime.loadModels();
      if (disposed) return;
      const calibrator = new Calibrator();
      const startedAt = performance.now();
      const tick = () => {
        const now = performance.now();
        const done = calibrator.progress(now);
        progress.value = Math.round(done * 100);
        const remaining = Math.max(0, Math.ceil((CALIBRATION_DURATION_MS - done * CALIBRATION_DURATION_MS) / 1000));
        countdown.textContent = done > 0 ? `${remaining} s` : 'Starting';
        const stalled = done === 0 && now - startedAt > CALIBRATION_DURATION_MS * 1.5;
        if (done >= 1 || stalled) finishCalibration(calibrator);
      };
      analyzer = new PreviewAnalyzer(runtime.video, models.landmarker, (data) => calibrator.add(data.t, data.face));
      analyzer.start();
      calibrationTimer = setInterval(tick, 100);
    } catch {
      showCalibration('TOO_FEW_SAMPLES');
    }
  }

  function finishCalibration(calibrator: Calibrator): void {
    stopCalibration();
    const result = calibrator.result();
    if (!result.ok) {
      showCalibration(result.reason);
      return;
    }
    baseline = result.baseline;
    void ctx.storeBaseline(result.baseline);
    calibrationPanel.hidden = true;
    void startMonitoring();
  }

  async function startMonitoring(): Promise<void> {
    if (!baseline || disposed) return;
    stopSession();
    view.reset();
    ctx.alarm.setVolume(ctx.store.state.settings.volume);
    const live = ctx.livePush();
    const next = new LiveSession({
      runtime,
      alarm: ctx.alarm,
      flash,
      baseline,
      sensitivity: ctx.store.state.settings.sensitivity,
      feed: view.feed,
      onAlertLevel: showAlertLevel,
      live,
    });
    next.setSound(soundOn);
    session = next;
    try {
      await next.start();
      if (disposed || session !== next) return;
      view.attach(next);
      recalibrateButton.disabled = false;
      status.textContent = live
        ? 'Monitoring. Detector readouts are shared live with your employer. No video or images leave this phone.'
        : 'Monitoring. Nothing on this screen is saved or uploaded.';
    } catch {
      session = null;
      errorText.textContent = 'Monitoring could not be started. Reload the page and try again.';
    }
  }

  function showCameraError(error: unknown): void {
    status.textContent = 'Camera unavailable';
    errorText.textContent = error instanceof CameraError ? error.message : 'The camera could not be started.';
    calibrationPanel.hidden = true;
  }

  async function boot(): Promise<void> {
    errorText.textContent = '';
    try {
      if (runtime.camera.state !== 'active') {
        status.textContent = 'Starting the camera';
        await runtime.startCamera(ctx.store.state.settings.cameraDeviceId);
      }
    } catch (error) {
      if (!disposed) showCameraError(error);
      return;
    }
    if (disposed) return;
    view.mountVideo();
    status.textContent = 'Loading detection models';
    try {
      await runtime.loadModels();
    } catch {
      if (!disposed) errorText.textContent = 'The detection models could not be loaded. Reload the page and try again.';
      return;
    }
    if (disposed) return;
    if (baseline) void startMonitoring();
    else showCalibration();
  }

  view.controls.append(soundButton, overlayButton, recalibrateButton, backButton);
  renderToggles();

  const element = el('main', { className: 'live' },
    appHeader(),
    el('header', { className: 'live-head' },
      el('h1', { text: 'Live detection monitor', attrs: { tabindex: '-1' } }),
      status,
    ),
    errorText,
    calibrationPanel,
    view.element,
    flashHost,
    hint,
    appFooter(),
  );
  // Audio can only start after a tap, so the first touch anywhere unlocks it.
  element.addEventListener('pointerdown', () => void ctx.alarm.unlock(), { once: true });
  void boot();

  return {
    element,
    dispose: () => {
      disposed = true;
      stopCalibration();
      stopSession();
      ctx.alarm.stop();
      flash.hide();
      view.dispose();
    },
  };
};
