import { detectInAppBrowser, type InAppBrowserName } from './inAppBrowser';

export type InstallState = 'installed' | 'available' | 'manual';

/** The part of the install prompt event this app uses. */
export interface DeferredPrompt {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface InstallInputs {
  standalone: boolean;
  installedEvent: boolean;
  hasPrompt: boolean;
}

/** Pure decision behind the install button. */
export function computeInstallState(inputs: InstallInputs): InstallState {
  if (inputs.standalone || inputs.installedEvent) return 'installed';
  return inputs.hasPrompt ? 'available' : 'manual';
}

export type InstallPlatform =
  | 'android-chrome'
  | 'samsung'
  | 'ios-safari'
  | 'ios-other'
  | 'desktop-chromium'
  | 'in-app'
  | 'other';

export interface InstallInstructions {
  platform: InstallPlatform;
  title: string;
  steps: string[];
  /** Name of the embedded browser, only for 'in-app'. */
  inApp?: InAppBrowserName;
}

/** Chooses which manual installation steps apply to a browser. */
export function selectInstructions(userAgent: string, maxTouchPoints = 0): InstallInstructions {
  const inApp = detectInAppBrowser(userAgent);
  if (inApp) {
    return {
      platform: 'in-app',
      inApp: inApp.name,
      title: 'Open in a full browser first',
      steps: [
        'This in-app browser cannot install apps.',
        inApp.platform === 'ios'
          ? 'Open this page in Safari, using the copy link button below if needed.'
          : 'Open this page in Chrome, using the button below or by copying the link.',
        'Then choose Install app again.',
      ],
    };
  }
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (ios) {
    const other = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(userAgent);
    return {
      platform: other ? 'ios-other' : 'ios-safari',
      title: 'Add to your Home Screen',
      steps: [
        ...(other
          ? ['This browser supports adding apps on iOS 16.4 or newer. On older versions, open this page in Safari.']
          : []),
        'Tap the Share button.',
        'Choose "Add to Home Screen".',
        'Tap Add.',
      ],
    };
  }
  if (/SamsungBrowser/i.test(userAgent)) {
    return {
      platform: 'samsung',
      title: 'Install from Samsung Internet',
      steps: ['Tap the menu button.', 'Choose "Add page to".', 'Choose "Home screen".'],
    };
  }
  if (/Android/i.test(userAgent) && /Chrome\//.test(userAgent) && !/Firefox|OPR\//.test(userAgent)) {
    return {
      platform: 'android-chrome',
      title: 'Install from Chrome',
      steps: ['Tap the three-dot menu.', 'Choose "Install app" or "Add to Home screen".', 'Confirm.'],
    };
  }
  if (!/Android/i.test(userAgent) && /(Chrome|Edg)\//.test(userAgent) && !/Firefox|OPR\//.test(userAgent)) {
    return {
      platform: 'desktop-chromium',
      title: 'Install from Chrome or Edge',
      steps: [
        'Click the install icon at the right of the address bar.',
        'Or open the menu, choose "Cast, save and share", then "Install page as app".',
        'Confirm.',
      ],
    };
  }
  return {
    platform: 'other',
    title: 'Install this app',
    steps: [
      'Open the browser menu and look for "Install app" or "Add to Home Screen".',
      'If you cannot find it, open this page in Chrome or Safari.',
    ],
  };
}

// Module state. The listeners are registered once, early, because the browser
// fires beforeinstallprompt only a single time and often before any screen exists.
let deferred: (DeferredPrompt & Event) | null = null;
let installedEvent = false;
let started = false;
const subscribers = new Set<() => void>();

function notify(): void {
  for (const fn of [...subscribers]) fn();
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

/** Registers the install listeners. Call once at app start. */
export function startInstallTracking(): void {
  if (started) return;
  started = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as DeferredPrompt & Event;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installedEvent = true;
    deferred = null;
    notify();
  });
}

export function getInstallState(): InstallState {
  return computeInstallState({ standalone: isStandalone(), installedEvent, hasPrompt: deferred !== null });
}

/** Calls the listener when the state may have changed. Returns an unsubscribe function. */
export function onInstallChange(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

/** Shows the native install prompt. Resolves to the user's choice, or null when no prompt is held. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | null> {
  const event = deferred;
  if (!event) return null;
  deferred = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice.outcome;
  } finally {
    notify();
  }
}
