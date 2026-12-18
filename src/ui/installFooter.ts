import { copyText } from '../platform/clipboard';
import { chromeIntentUrl, detectInAppBrowser } from '../platform/inAppBrowser';
import { getInstallState, onInstallChange, promptInstall, selectInstructions } from '../platform/install';
import { button, el } from './dom';
import { icon } from './icons';
import { APP_VERSION } from '../shared/version';
import { createUpdateControl } from './updateControl';

function appUrl(): string {
  return `${location.origin}/`;
}

/** Native dialog with the manual installation steps for the current browser. */
function instructionsDialog(): HTMLDialogElement {
  const userAgent = navigator.userAgent;
  const info = selectInstructions(userAgent, navigator.maxTouchPoints);
  const inApp = detectInAppBrowser(userAgent);
  const titleId = 'install-dialog-title';

  const status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  const extra: HTMLElement[] = [];
  if (inApp) {
    if (inApp.platform === 'android') {
      extra.push(el('a', { className: 'button button-primary', text: 'Open in Chrome', attrs: { href: chromeIntentUrl(appUrl()), rel: 'noopener' } }));
    }
    extra.push(
      button('Copy link', () => {
        void copyText(appUrl()).then((ok) => {
          status.textContent = ok ? 'Link copied. Paste it into Chrome or Safari.' : `Copying failed. Type this address into your browser: ${appUrl()}`;
        });
      }, 'button-secondary'),
    );
  }

  const dialog = el(
    'dialog',
    { className: 'dialog', attrs: { 'aria-labelledby': titleId } },
    el('h2', { text: info.title, attrs: { id: titleId } }),
    el('ol', { className: 'dialog-steps' }, ...info.steps.map((step) => el('li', { text: step }))),
    extra.length > 0 ? el('div', { className: 'button-row' }, ...extra) : null,
    status,
    el('div', { className: 'dialog-actions' }, button('Close', () => dialog.close(), 'button-primary')),
  );
  // A click on the backdrop lands on the dialog element itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  return dialog;
}

/**
 * An Install app button inside `host`. It opens the browser's install prompt when one is available
 * and otherwise a dialog with the manual steps. It empties itself once the app is installed.
 * `onChange` runs after every render with whether the button is showing.
 */
export function installControl(host: HTMLElement, dialogParent: HTMLElement, onChange?: (visible: boolean) => void): void {
  const render = () => {
    host.replaceChildren();
    const visible = getInstallState() !== 'installed';
    if (visible) {
      const install = button('', () => {
        if (getInstallState() === 'available') {
          void promptInstall();
          return;
        }
        const dialog = instructionsDialog();
        dialogParent.append(dialog);
        dialog.showModal();
      }, 'button-secondary button-small');
      install.setAttribute('aria-label', 'Install app');
      install.append(icon('download'), el('span', { text: 'Install app' }));
      host.append(install);
    }
    onChange?.(visible);
  };
  render();

  const unsubscribe = onInstallChange(() => {
    if (!host.isConnected) {
      unsubscribe();
      return;
    }
    render();
  });
}

/**
 * Quiet footer for every screen but the drive screen: the assistive-tool note and, until the app
 * is installed, an Install app button. On the home screen the button moves to the bar above the
 * navigation (see bottomNav.ts) and this copy is hidden by the stylesheet.
 */
export function appFooter(): HTMLElement {
  const host = el('div', { className: 'install-slot' });
  const footer = el(
    'footer',
    { className: 'app-footer' },
    el('p', { className: 'app-footer-note', text: 'EyesOnRoad is an assistive tool.' }),
    el('p', { className: 'app-version', text: APP_VERSION }),
    createUpdateControl({ repair: false, offline: () => !navigator.onLine }).element,
    host,
  );
  installControl(host, footer);
  return footer;
}
