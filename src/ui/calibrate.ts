import { CALIBRATION_DURATION_MS, Calibrator, type CalibrationFailure } from '../detection/calibration';
import { PreviewAnalyzer } from '../vision/previewAnalyzer';
import { button, el } from './dom';
import { page, type ScreenFactory } from './screen';

export const FAILURE_TEXT: Record<CalibrationFailure, string> = {
  TOO_FEW_SAMPLES: 'Not enough camera frames were captured. Close other apps that use the camera and try again.',
  FACE_MISSING: 'Your face was not visible for too much of the time. Adjust the camera and try again.',
  ANGLE_TOO_WIDE: 'The phone is too far to the side. Move it closer to the centre of the windscreen so it can see both eyes.',
  EYES_NOT_OPEN: 'Your eyes looked closed. Look at the road with your eyes open naturally and try again.',
};

export const calibrateScreen: ScreenFactory = (ctx, route) => {
  const { runtime } = ctx;
  /** Redoing an existing calibration: success returns home and cancelling keeps the old baseline. */
  const replacing = route.param === 'replace';
  let analyzer: PreviewAnalyzer | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const frame = el('div', { className: 'preview-frame preview-small' });
  const instruction = el('p', {
    className: 'lead',
    text: 'Mount the phone where it will stay. Sit as you drive and look at the road ahead, not at the phone.',
  });
  const outdatedNote = ctx.store.state.baselineOutdated && !replacing
    ? el('p', {
        className: 'muted',
        text: 'Your earlier calibration was made with an older version of the detector, so it was set aside. A new one takes 10 seconds.',
      })
    : null;
  const countdown = el('p', { className: 'countdown', attrs: { role: 'timer', 'aria-live': 'off' } });
  const bar = el('progress', { attrs: { max: '100', value: '0', 'aria-label': 'Calibration progress' } });
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const actions = el('div', { className: 'stack' });

  const stopRun = () => {
    analyzer?.stop();
    analyzer = null;
    if (timer) clearInterval(timer);
    timer = null;
  };

  const showIdle = (failure?: CalibrationFailure) => {
    stopRun();
    countdown.textContent = '';
    bar.value = 0;
    message.textContent = failure ? FAILURE_TEXT[failure] : '';
    actions.replaceChildren(
      button(failure ? 'Try again' : 'Begin calibration', () => void run(), 'button-primary button-large'),
      replacing
        ? button('Cancel', () => ctx.navigate({ name: 'home' }), 'button-quiet')
        : button('Back to setup', () => ctx.navigate({ name: 'setup' }), 'button-quiet'),
    );
  };

  const run = async () => {
    message.textContent = '';
    actions.replaceChildren(button('Cancel', () => (replacing ? ctx.navigate({ name: 'home' }) : showIdle()), 'button-quiet'));
    try {
      const models = await runtime.loadModels();
      if (disposed) return;
      const calibrator = new Calibrator();
      const startedAt = performance.now();
      const update = () => {
        const now = performance.now();
        const progress = calibrator.progress(now);
        bar.value = Math.round(progress * 100);
        const remaining = Math.max(0, Math.ceil((CALIBRATION_DURATION_MS - progress * CALIBRATION_DURATION_MS) / 1000));
        countdown.textContent = progress > 0 ? `${remaining} s` : 'Starting';
        const stalled = progress === 0 && now - startedAt > CALIBRATION_DURATION_MS * 1.5;
        if (progress >= 1 || stalled) finish(calibrator);
      };
      analyzer = new PreviewAnalyzer(runtime.video, models.landmarker, (data) => calibrator.add(data.t, data.face));
      analyzer.start();
      timer = setInterval(update, 100);
    } catch {
      showIdle('TOO_FEW_SAMPLES');
    }
  };

  const finish = (calibrator: Calibrator) => {
    stopRun();
    const result = calibrator.result();
    if (!result.ok) {
      showIdle(result.reason);
      return;
    }
    void ctx.storeBaseline(result.baseline).then(() => {
      if (!disposed) ctx.navigate({ name: replacing ? 'home' : 'drive' });
    });
  };

  runtime.mount(frame, true);
  showIdle();

  const element = page('Calibration', frame, instruction, outdatedNote, countdown, bar, message, actions);
  return {
    element,
    dispose: () => {
      disposed = true;
      stopRun();
    },
  };
};
