import { chromeIntentUrl, detectInAppBrowser } from '../platform/inAppBrowser';
import { copyText } from '../platform/clipboard';
import { button, el } from './dom';

/** Address to open in a full browser: the app root without the in-app route. */
function appUrl(): string {
  return `${location.origin}/`;
}

/**
 * Warning shown inside embedded browsers that block camera access, with a way
 * to continue in a full browser. Returns null in a regular browser.
 */
export function inAppBanner(userAgent: string = navigator.userAgent): HTMLElement | null {
  const info = detectInAppBrowser(userAgent);
  if (!info) return null;

  const status = el('p', { className: 'field-hint', attrs: { role: 'status' } });
  const copy = button('Copy link', () => {
    void copyText(appUrl()).then((ok) => {
      status.textContent = ok ? 'Link copied. Paste it into Chrome or Safari.' : `Copying failed. Type this address into your browser: ${appUrl()}`;
    });
  }, 'button-secondary');

  const actions: HTMLElement[] = [];
  let steps: string;
  if (info.platform === 'android') {
    actions.push(el('a', { className: 'button button-primary', text: 'Open in Chrome', attrs: { href: chromeIntentUrl(appUrl()), rel: 'noopener' } }));
    steps = 'If nothing happens, open the menu of this app and choose "Open in browser", or copy the link.';
  } else if (info.platform === 'ios') {
    steps = 'Tap the share or menu button of this app and choose "Open in Safari", or copy the link and paste it into Safari.';
  } else {
    steps = 'Copy the link and paste it into your regular browser.';
  }
  actions.push(copy);

  return el(
    'section',
    { className: 'notice notice-warn notice-prominent', attrs: { role: 'alert' } },
    el('h2', { text: 'Open EyesOnRoad in a full browser' }),
    el('p', { text: 'This in-app browser cannot use the camera. Open EyesOnRoad in Chrome or Safari.' }),
    el('p', { text: steps }),
    el('div', { className: 'button-row' }, ...actions),
    status,
  );
}
