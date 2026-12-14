import { CameraError } from '../camera/errors';
import type { CameraDevice } from '../camera/devices';
import { detectPlatform } from '../platform/inAppBrowser';
import { requestNotificationPermission } from '../platform/notifications';
import { requestMotionPermission } from '../sensors/motion';
import { allChecksPass, evaluateMount, type MountCheck } from '../vision/mountChecks';
import { PreviewAnalyzer } from '../vision/previewAnalyzer';
import { button, clear, el, field } from './dom';
import { inAppBanner } from './inAppBanner';
import { page, statusPills, type ScreenFactory } from './screen';

const PHONE_GUIDE = [
  'Use a stand or dash mount that holds the phone firmly and does not block your view of the road.',
  'Place the phone near the steering wheel, at about eye level or slightly below, 40 to 70 cm from your face.',
  'Use the front camera. Keep the lens clean and aim it at your face, not at the passenger seat.',
  'Keep the phone plugged in to a charger. Detection uses a lot of power.',
  'Turn off silent mode and set the media volume so the alarm is loud.',
];

const WEBCAM_GUIDE = [
  'Mount the webcam on the dashboard or the upper edge of the instrument cluster, facing you.',
  'Route the USB cable so it cannot snag on the gear lever or your hands.',
  'The camera should see your whole face, including both eyes, with no steering wheel spoke across it.',
  'At night an infrared webcam works best. Ordinary webcams need some light on the face.',
  'Power the computer from the vehicle and keep it from overheating in direct sunlight.',
];

const PERMISSION_STEPS: Record<'android' | 'ios' | 'other', string[]> = {
  android: ['Tap the lock icon next to the address.', 'Choose Permissions, then Camera, then Allow.', 'Come back to this page and tap Try again.'],
  ios: ['Tap aA in the address bar.', 'Choose Website Settings, then Camera, then Allow.', 'Tap Try again.'],
  other: ['Click the camera or lock icon in the address bar.', 'Set Camera to Allow for this site.', 'Click Try again.'],
};

function deviceLabel(device: CameraDevice): string {
  const kind =
    device.facing === 'front' ? 'Front camera' : device.facing === 'rear' ? 'Rear camera' : 'Webcam';
  return device.label && device.label !== 'Camera' ? `${kind}: ${device.label}` : kind;
}

export const setupScreen: ScreenFactory = (ctx, route) => {
  const recalibrating = route.param === 'recalibrate';
  const { runtime } = ctx;
  const pills = statusPills(ctx);
  let analyzer: PreviewAnalyzer | null = null;
  let disposed = false;
  let faceFound = false;
  let modelsReady = false;
  let cameraReady = false;

  const previewStatus = el('p', { className: 'preview-status', text: 'Waiting for camera permission', attrs: { role: 'status' } });
  const frame = el('div', { className: 'preview-frame' }, previewStatus);
  const recovery = el('section', { className: 'notice notice-warn recovery', attrs: { hidden: '' } });
  const message = el('p', { className: 'error-text', attrs: { role: 'alert' } });
  const checkList = el('ul', { className: 'checklist', attrs: { 'aria-label': 'Camera placement checks' } });
  const picker = el('select', { attrs: { 'aria-label': 'Camera' } });
  const readyNote = el('p', { className: 'ready-note', attrs: { role: 'status' } });
  const audioStatus = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  const start = button(recalibrating ? 'Continue to calibration' : 'Start trip', () => void beginTrip(), 'button-primary button-large');
  start.disabled = true;

  const updateStart = () => {
    start.disabled = !(cameraReady && modelsReady && faceFound);
  };

  const renderChecks = (checks: readonly MountCheck[]) => {
    clear(checkList);
    for (const check of checks) {
      checkList.append(
        el(
          'li',
          { className: check.ok ? 'check check-ok' : 'check check-fail' },
          el('span', { className: 'check-state', text: check.ok ? 'OK' : 'Check' }),
          el('span', { className: 'check-text' }, el('strong', { text: check.label }), check.ok ? null : ` ${check.hint}`),
        ),
      );
    }
    readyNote.textContent = allChecksPass(checks) ? 'Placement looks good.' : '';
    faceFound = checks.some((c) => c.id === 'face' && c.ok);
    updateStart();
  };
  renderChecks(evaluateMount({ face: null, center: null, luminance: null, frameWidth: 0 }));

  const setPreviewStatus = (text: string | null) => {
    previewStatus.hidden = text === null;
    if (text !== null) previewStatus.textContent = text;
  };

  const hideRecovery = () => {
    recovery.hidden = true;
    clear(recovery);
  };

  const showError = (error: unknown) => {
    const kind = error instanceof CameraError ? error.kind : 'Unknown';
    message.textContent = error instanceof CameraError ? error.message : 'The camera could not be started.';
    setPreviewStatus(kind === 'PermissionDenied' ? 'Camera blocked' : kind === 'NotFound' ? 'No camera found' : 'Camera unavailable');
    clear(recovery);
    if (kind === 'PermissionDenied') {
      recovery.append(
        el('h2', { text: 'Allow camera access' }),
        el('ol', { className: 'steps' }, ...PERMISSION_STEPS[detectPlatform(navigator.userAgent)].map((text) => el('li', { text }))),
      );
    }
    recovery.append(button('Try again', () => void openCamera(picker.value || ctx.store.state.settings.cameraDeviceId), 'button-primary'));
    recovery.hidden = false;
  };

  const openCamera = async (deviceId: string | null) => {
    message.textContent = '';
    hideRecovery();
    setPreviewStatus('Waiting for camera permission');
    cameraReady = false;
    analyzer?.stop();
    updateStart();
    try {
      await runtime.startCamera(deviceId);
      if (disposed) return;
      cameraReady = true;
      setPreviewStatus(null);
      runtime.mount(frame, true);
      const devices = await runtime.camera.enumerate();
      fillPicker(devices);
      void startAnalysis();
    } catch (error) {
      showError(error);
    }
  };

  const fillPicker = (devices: readonly CameraDevice[]) => {
    clear(picker);
    picker.disabled = devices.length === 0;
    if (devices.length === 0) picker.append(el('option', { text: 'No camera available yet', attrs: { value: '', disabled: '', selected: '' } }));
    for (const device of devices) {
      picker.append(el('option', { text: deviceLabel(device), attrs: { value: device.deviceId } }));
    }
    const current = runtime.device?.deviceId ?? devices[0]?.deviceId;
    if (current) picker.value = current;
  };

  const startAnalysis = async () => {
    try {
      const models = await runtime.loadModels();
      if (disposed || !cameraReady) return;
      modelsReady = true;
      analyzer?.stop();
      analyzer = new PreviewAnalyzer(runtime.video, models.landmarker, (frameData) => {
        renderChecks(
          evaluateMount({
            face: frameData.face,
            center: frameData.center,
            luminance: frameData.luminance,
            frameWidth: frameData.frameWidth,
          }),
        );
      });
      analyzer.start();
      updateStart();
    } catch {
      message.textContent = 'The detection models could not be loaded. Reload the page and try again.';
    }
  };

  fillPicker([]);
  const stopStreamListener = runtime.camera.on('stream', () => {
    if (!cameraReady) setPreviewStatus('Starting camera');
  });
  picker.addEventListener('change', () => void openCamera(picker.value));

  const testAlarm = button(
    'Test alarm',
    () => {
      ctx.alarm.setVolume(ctx.store.state.settings.volume);
      void ctx.alarm.testTone().then((ok) => {
        audioStatus.textContent = ok
          ? 'A tone should be playing. If you cannot hear it, raise the volume and turn off silent mode.'
          : 'Audio could not be started. Check the volume and silent mode, then try again.';
      });
    },
    'button-secondary',
  );

  async function beginTrip(): Promise<void> {
    // iOS asks for motion sensor access only inside a tap, so the request starts first. A refusal turns the stand detection off.
    const motionAccess = requestMotionPermission();
    // The audio context can only be unlocked inside a tap, so it happens here.
    await ctx.alarm.unlock();
    await motionAccess;
    void requestNotificationPermission();
    const deviceId = runtime.device?.deviceId ?? null;
    await ctx.updateSettings({ cameraDeviceId: deviceId });
    // Pick up changes the employer made since the last trip, unless the device is offline.
    await ctx.refreshAlertSettings();
    if (recalibrating) ctx.navigate({ name: 'calibrate', param: 'replace' });
    else ctx.navigate({ name: ctx.store.state.baseline ? 'drive' : 'calibrate' });
  }

  const element = page(
    'Set up the camera',
    pills.element,
    inAppBanner(),
    el('div', { className: 'setup-layout' },
      el('div', { className: 'stack' }, frame, field('Camera', picker), message, recovery),
      el('div', { className: 'stack' },
        el('section', { className: 'card' }, el('h2', { text: 'Placement checks' }), checkList, readyNote),
        el('section', { className: 'card stack' },
          el('h2', { text: 'Sound' }),
          el('p', { text: 'Check that you can hear the alarm before you drive.' }),
          testAlarm,
          audioStatus,
        ),
      ),
    ),
    el('section', { className: 'card' },
      el('h2', { text: 'Mounting guide' }),
      guide('Phone in a stand', PHONE_GUIDE, runtime.device?.source !== 'webcam'),
      guide('USB webcam', WEBCAM_GUIDE, runtime.device?.source === 'webcam'),
    ),
    start,
    button('Back', () => ctx.navigate({ name: 'home' }), 'button-quiet'),
  );

  void openCamera(ctx.store.state.settings.cameraDeviceId);

  return {
    element,
    dispose: () => {
      disposed = true;
      stopStreamListener();
      analyzer?.stop();
      pills.dispose();
    },
  };
};

function guide(title: string, steps: readonly string[], open: boolean): HTMLElement {
  const details = el(
    'details',
    { className: 'guide' },
    el('summary', { text: title }),
    el('ol', { className: 'steps' }, ...steps.map((text) => el('li', { text }))),
  );
  details.open = open;
  return details;
}
