import {
  clampVolume,
  DEFAULT_ALERT_SETTINGS,
  isSensitivity,
  SENSITIVITIES,
  SENSITIVITY_HINT,
  SENSITIVITY_LABEL,
  type AlertSettings,
} from '../../../src/shared/alertSettings';
import { formatAgo } from '../../../src/shared/relativeTime';
import type { StoredAlertSettings } from '../../../src/sync/alertSettings';
import { button, el, field } from '../../../src/ui/dom';
import type { DashContext } from '../context';
import { notice } from '../ui/components';
import { errorText } from '../ui/errors';

/** "Last changed 3 days ago by Mia", or a note that the defaults apply. Exported for tests. */
export function describeLastChange(stored: Pick<StoredAlertSettings, 'explicit' | 'updatedAt'>, by: string | null, now: Date = new Date()): string {
  if (!stored.explicit) return 'Not changed yet. The default settings apply.';
  const ago = stored.updatedAt ? formatAgo(stored.updatedAt, now) : null;
  if (!ago) return by ? `Last changed by ${by}.` : 'Last changed at an unknown time.';
  return by ? `Last changed ${ago} by ${by}.` : `Last changed ${ago}.`;
}

/**
 * Card for one driver's alert settings: sensitivity, spoken warnings, volume and vibration. The driver
 * app reads them when the driver signs in, when it opens and before each trip.
 */
export function alertSettingsCard(ctx: DashContext, driverId: string, driverName: string): HTMLElement {
  const body = el('div', { className: 'stack' });
  const card = el(
    'section',
    { className: 'panel', attrs: { id: 'alert-settings', 'aria-labelledby': 'alert-settings-title' } },
    el('h2', { text: 'Alert settings', attrs: { id: 'alert-settings-title' } }),
    el('p', { text: `How the driver app warns ${driverName}. The driver cannot change these. The app applies them when the driver signs in, opens the app and starts a trip.` }),
    body,
  );

  const show = (stored: StoredAlertSettings, by: string | null): void => {
    const sensitivity = el('select', { attrs: { name: 'sensitivity', 'aria-describedby': 'sensitivity-hint' } }, ...SENSITIVITIES.map((value) => el('option', { text: SENSITIVITY_LABEL[value], attrs: { value } })));
    sensitivity.value = stored.settings.sensitivity;
    const hint = el('span', { className: 'field-hint', text: SENSITIVITY_HINT[stored.settings.sensitivity], attrs: { id: 'sensitivity-hint' } });
    sensitivity.addEventListener('change', () => {
      hint.textContent = isSensitivity(sensitivity.value) ? SENSITIVITY_HINT[sensitivity.value] : '';
    });

    const voice = el('input', { attrs: { type: 'checkbox', name: 'voice' } });
    voice.checked = stored.settings.voiceEnabled;
    const vibration = el('input', { attrs: { type: 'checkbox', name: 'vibration' } });
    vibration.checked = stored.settings.vibrationEnabled;
    const pictures = el('input', { attrs: { type: 'checkbox', name: 'livePictures', 'aria-describedby': 'live-pictures-hint' } });
    pictures.checked = stored.settings.livePictures;
    const picturesHint = el('span', {
      className: 'field-hint',
      text: 'Send a small, low-quality picture of the driver every 5 seconds during trips. Only the latest picture is kept and it is deleted when the trip ends. The driver is told on their screen.',
      attrs: { id: 'live-pictures-hint' },
    });
    const volume = el('input', { attrs: { type: 'range', name: 'volume', min: '0', max: '1', step: '0.05' } });
    volume.value = String(stored.settings.volume);
    const volumeLabel = el('span', { className: 'field-hint', text: `${Math.round(stored.settings.volume * 100)}%` });
    volume.addEventListener('input', () => {
      volumeLabel.textContent = `${Math.round(clampVolume(Number(volume.value)) * 100)}%`;
    });

    const output = el('div', { attrs: { 'aria-live': 'polite' } });
    const lastChange = el('p', { className: 'field-hint', text: describeLastChange(stored, by) });
    const save = el('button', { className: 'button-primary', text: 'Save alert settings', attrs: { type: 'submit' } });
    const reset = button('Restore defaults', () => {
      const d = DEFAULT_ALERT_SETTINGS;
      sensitivity.value = d.sensitivity;
      hint.textContent = SENSITIVITY_HINT[d.sensitivity];
      voice.checked = d.voiceEnabled;
      vibration.checked = d.vibrationEnabled;
      pictures.checked = d.livePictures;
      volume.value = String(d.volume);
      volumeLabel.textContent = `${Math.round(d.volume * 100)}%`;
    }, 'button-secondary');

    const form = el(
      'form',
      { className: 'form', attrs: { novalidate: '' } },
      field('Sensitivity', sensitivity),
      hint,
      el('label', { className: 'check-row' }, voice, el('span', { text: 'Spoken warnings' })),
      field('Volume', volume),
      volumeLabel,
      el('label', { className: 'check-row' }, vibration, el('span', { text: 'Vibration' })),
      el('label', { className: 'check-row' }, pictures, el('span', { text: 'Live pictures' })),
      picturesHint,
      el('div', { className: 'toolbar' }, save, reset),
      output,
      lastChange,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const userId = ctx.auth.state.userId;
      if (!userId) return output.replaceChildren(notice('Your session has expired. Sign in again.', 'error'));
      const next: AlertSettings = {
        sensitivity: isSensitivity(sensitivity.value) ? sensitivity.value : DEFAULT_ALERT_SETTINGS.sensitivity,
        voiceEnabled: voice.checked,
        volume: clampVolume(Number(volume.value)),
        vibrationEnabled: vibration.checked,
        livePictures: pictures.checked,
      };
      save.disabled = true;
      ctx.alertSettings.save(driverId, next, userId).then(
        (saved) => {
          save.disabled = false;
          const me = ctx.auth.state.fullName || ctx.auth.state.email;
          lastChange.textContent = describeLastChange(saved, me);
          output.replaceChildren(notice(`Saved. ${driverName} gets the new settings at the next sign-in, app start or trip.`, 'info'));
        },
        (error: unknown) => {
          save.disabled = false;
          output.replaceChildren(notice(errorText(error, 'The settings could not be saved.'), 'error'));
        },
      );
    });
    body.replaceChildren(form);
  };

  body.append(el('p', { className: 'muted', text: 'Loading alert settings' }));
  ctx.alertSettings.load(driverId).then(
    async (stored) => {
      const by = stored.updatedBy ? await ctx.alertSettings.nameOf(stored.updatedBy).catch(() => null) : null;
      show(stored, by);
    },
    (error: unknown) => body.replaceChildren(notice(errorText(error, 'The alert settings could not be loaded.'), 'error')),
  );
  return card;
}
