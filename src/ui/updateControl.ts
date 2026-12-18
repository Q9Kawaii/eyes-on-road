import { appUpdater, browserRepairDeps, repairAndReload, type UpdateStatus } from '../platform/updater';
import { button, clear, el } from './dom';

const STATUS_TEXT: Record<UpdateStatus, string> = {
  latest: 'You have the latest version.',
  available: 'Update available.',
  unavailable: 'Updates are not available in this build or browser.',
  error: 'The check failed. Check the connection and try again.',
};

const TRIP_TEXT = 'Updating is disabled while a trip is running. Finish the trip first.';

export interface UpdateControl {
  element: HTMLElement;
}

/**
 * "Check for updates" with its result and, when a new version is waiting, "Update now". With `repair` it also offers
 * "Repair and reload", which clears the app's cached files after a confirmation.
 */
export function createUpdateControl(options: { repair: boolean; offline: () => boolean }): UpdateControl {
  const status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  const checkButton = button('Check for updates', () => void check(), 'button-secondary button-small');
  const updateButton = button('Update now', () => void update(), 'button-primary button-small');
  updateButton.hidden = true;
  const confirm = el('div', { className: 'stack' });
  const children: (Node | null)[] = [el('div', { className: 'button-row' }, checkButton, updateButton), status];

  const refresh = (): void => {
    const blocked = appUpdater.blocked;
    checkButton.disabled = blocked;
    updateButton.disabled = blocked;
    if (blocked) status.textContent = TRIP_TEXT;
  };

  async function check(): Promise<void> {
    if (appUpdater.blocked) return refresh();
    if (options.offline()) {
      status.textContent = 'You are offline. Connect to the internet to check for updates.';
      return;
    }
    checkButton.disabled = true;
    status.textContent = 'Checking.';
    const result = await appUpdater.check();
    checkButton.disabled = false;
    status.textContent = STATUS_TEXT[result];
    updateButton.hidden = result !== 'available';
    refresh();
  }

  async function update(): Promise<void> {
    if (appUpdater.blocked) return refresh();
    updateButton.disabled = true;
    status.textContent = 'Updating. The app will reload.';
    if (!(await appUpdater.applyNow())) {
      status.textContent = 'The update could not be applied. Try Repair and reload.';
      updateButton.disabled = false;
    }
  }

  if (options.repair) {
    const repairButton = button('Repair and reload', () => showConfirm(), 'button-quiet');
    const showConfirm = (): void => {
      if (appUpdater.blocked) return refresh();
      clear(confirm);
      confirm.append(
        el('p', { className: 'notice notice-warn', text: 'This removes the app\'s stored files and the background worker, then loads everything again, which needs an internet connection. Your trips, settings and sign-in are kept.' }),
        button('Repair and reload', () => void repairAndReload(browserRepairDeps()), 'button-danger'),
        button('Cancel', () => clear(confirm), 'button-quiet'),
      );
    };
    children.push(repairButton, confirm);
  }

  const element = el('div', { className: 'stack' }, ...children);
  refresh();
  return { element };
}
