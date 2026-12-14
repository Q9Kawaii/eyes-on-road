import { listCameras } from '../camera/devices';
import type { Sensitivity } from '../detection/types';
import type { DriveTheme } from '../storage/db';
import { describeCalibration } from '../shared/relativeTime';
import { deleteAllLocalData, downloadLocalData } from '../storage/dataExport';
import { button, clear, el, field } from './dom';
import { page, type ScreenFactory } from './screen';

const SENSITIVITY_OPTIONS: readonly { value: Sensitivity; label: string }[] = [
  { value: 'low', label: 'Low: fewer alerts, later warnings' },
  { value: 'medium', label: 'Medium: recommended' },
  { value: 'high', label: 'High: earlier warnings, more alerts' },
];

const DRIVE_THEME_OPTIONS: readonly { value: DriveTheme; label: string }[] = [
  { value: 'auto', label: 'Auto: dim when the device is in dark mode' },
  { value: 'light', label: 'Light' },
  { value: 'dim', label: 'Dim: low glare for night driving' },
];

export const settingsScreen: ScreenFactory = (ctx) => {
  const { settings, account } = ctx.store.state;
  const status = el('p', { className: 'field-hint', attrs: { role: 'status' } });

  const sensitivity = el('select', {}, ...SENSITIVITY_OPTIONS.map((o) => el('option', { text: o.label, attrs: { value: o.value } })));
  sensitivity.value = settings.sensitivity;
  sensitivity.addEventListener('change', () => void ctx.updateSettings({ sensitivity: sensitivity.value as Sensitivity }));

  const driveTheme = el('select', {}, ...DRIVE_THEME_OPTIONS.map((o) => el('option', { text: o.label, attrs: { value: o.value } })));
  driveTheme.value = settings.driveTheme;
  driveTheme.addEventListener('change', () => void ctx.updateSettings({ driveTheme: driveTheme.value as DriveTheme }));

  const voice = el('input', { attrs: { type: 'checkbox' } });
  voice.checked = settings.voiceEnabled;
  voice.addEventListener('change', () => void ctx.updateSettings({ voiceEnabled: voice.checked }));

  const volume = el('input', { attrs: { type: 'range', min: '0.1', max: '1', step: '0.05', 'aria-label': 'Alarm volume' } });
  volume.value = String(settings.volume);
  volume.addEventListener('change', () => void ctx.updateSettings({ volume: Number(volume.value) }));

  const vibration = el('input', { attrs: { type: 'checkbox' } });
  vibration.checked = settings.vibrationEnabled;
  vibration.disabled = !ctx.haptics.supported;
  vibration.addEventListener('change', () => void ctx.updateSettings({ vibrationEnabled: vibration.checked }));

  const camera = el('select', { attrs: { 'aria-label': 'Camera' } }, el('option', { text: 'Default camera', attrs: { value: '' } }));
  void listCameras().then((devices) => {
    for (const device of devices) camera.append(el('option', { text: device.label, attrs: { value: device.deviceId } }));
    camera.value = settings.cameraDeviceId ?? '';
  });
  camera.addEventListener('change', () => void ctx.updateSettings({ cameraDeviceId: camera.value || null }));

  const test = button('Test alarm', () => {
    ctx.alarm.setVolume(Number(volume.value));
    void ctx.alarm.testTone().then((ok) => {
      status.textContent = ok ? 'Test tone played.' : 'Audio could not be started. Check the volume and silent mode.';
    });
  }, 'button-secondary');

  const confirmArea = el('div', { className: 'stack' });
  const showDeleteConfirm = () => {
    clear(confirmArea);
    confirmArea.append(
      el('p', { className: 'notice notice-warn', text: 'This removes all trips, events, settings and your consent from this device. It cannot be undone. Data already sent to a company is not affected.' }),
      button('Delete everything', () => {
        void deleteAllLocalData().then(async () => {
          await ctx.reload();
          ctx.navigate({ name: 'consent' });
        });
      }, 'button-danger'),
      button('Cancel', () => clear(confirmArea), 'button-quiet'),
    );
  };

  const calibrationStatus = el('p', { attrs: { role: 'status' } });
  const clearCalibrationButton = button('Clear calibration', () => showClearConfirm(), 'button-quiet');
  const calibrationConfirm = el('div', { className: 'stack' });
  const renderCalibration = () => {
    const { baseline } = ctx.store.state;
    calibrationStatus.textContent = describeCalibration(baseline);
    clearCalibrationButton.disabled = baseline === null;
  };
  function showClearConfirm(): void {
    clear(calibrationConfirm);
    calibrationConfirm.append(
      el('p', { className: 'notice notice-warn', text: 'The next trip will ask you to calibrate again. Your trips and settings are not affected.' }),
      button('Clear calibration', () => {
        void ctx.resetBaseline().then(() => clear(calibrationConfirm));
      }, 'button-danger'),
      button('Cancel', () => clear(calibrationConfirm), 'button-quiet'),
    );
  }
  renderCalibration();
  const unsubscribe = ctx.store.subscribe(renderCalibration);

  const element = page(
    'Settings',
    el('section', { className: 'card stack' },
      el('h2', { text: 'Alerts' }),
      field('Sensitivity', sensitivity),
      el('label', { className: 'check-row' }, voice, el('span', { text: 'Spoken warnings' })),
      el('label', { className: 'check-row' }, vibration, el('span', { text: ctx.haptics.supported ? 'Vibration' : 'Vibration (not supported on this device)' })),
      field('Alarm volume', volume),
      test,
      status,
    ),
    el('section', { className: 'card stack' },
      el('h2', { text: 'Appearance' }),
      field('Drive screen', driveTheme, 'Only the drive screen changes. Everything else stays light.'),
    ),
    el('section', { className: 'card stack' },
      el('h2', { text: 'Camera' }),
      field('Camera', camera),
    ),
    el('section', { className: 'card stack' },
      el('h2', { text: 'Calibration' }),
      calibrationStatus,
      el('p', { className: 'field-hint', text: 'Use after moving the phone, changing glasses or seat. Cancelling keeps your current calibration.' }),
      button('Recalibrate now', () => ctx.navigate({ name: 'setup', param: 'recalibrate' }), 'button-secondary'),
      clearCalibrationButton,
      calibrationConfirm,
    ),
    el('section', { className: 'card stack' },
      el('h2', { text: 'Your data' }),
      button('Export data (JSON)', () => void downloadLocalData()),
      button('Delete all local data', showDeleteConfirm, 'button-quiet'),
      confirmArea,
    ),
    el('section', { className: 'card stack' },
      el('h2', { text: 'Account' }),
      el('p', { text: `${account.fullName || 'Driver'}${account.driverCode ? ` (Driver ID ${account.driverCode})` : ''}${account.companyName ? `, ${account.companyName}` : ''}` }),
      button('Sign out', () => void ctx.signOut()),
      el('p', { className: 'field-hint', text: 'You will need the company code, Driver ID and PIN to sign in again. Trips waiting to be sent are discarded when you sign out.' }),
    ),
    button('Back', () => ctx.navigate({ name: 'home' }), 'button-primary'),
  );
  return { element, dispose: unsubscribe };
};
