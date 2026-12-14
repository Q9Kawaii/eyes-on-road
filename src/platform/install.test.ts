import { describe, expect, it } from 'vitest';
import { computeInstallState, selectInstructions } from './install';

const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  iosSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1',
  iosFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15',
  ipadDesktopMode:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  desktopEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 340.0.0.28.109',
  xAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 TwitterAndroid',
};

describe('computeInstallState', () => {
  it('is installed in standalone mode or after the installed event', () => {
    expect(computeInstallState({ standalone: true, installedEvent: false, hasPrompt: false })).toBe('installed');
    expect(computeInstallState({ standalone: false, installedEvent: true, hasPrompt: true })).toBe('installed');
  });

  it('is available when a prompt is held', () => {
    expect(computeInstallState({ standalone: false, installedEvent: false, hasPrompt: true })).toBe('available');
  });

  it('is manual otherwise', () => {
    expect(computeInstallState({ standalone: false, installedEvent: false, hasPrompt: false })).toBe('manual');
  });
});

describe('selectInstructions', () => {
  it('picks the platform from the user agent', () => {
    expect(selectInstructions(UA.androidChrome).platform).toBe('android-chrome');
    expect(selectInstructions(UA.samsung).platform).toBe('samsung');
    expect(selectInstructions(UA.iosSafari).platform).toBe('ios-safari');
    expect(selectInstructions(UA.desktopChrome).platform).toBe('desktop-chromium');
    expect(selectInstructions(UA.desktopEdge).platform).toBe('desktop-chromium');
    expect(selectInstructions(UA.desktopFirefox).platform).toBe('other');
  });

  it('explains iOS browsers other than Safari', () => {
    for (const ua of [UA.iosChrome, UA.iosFirefox]) {
      const result = selectInstructions(ua);
      expect(result.platform).toBe('ios-other');
      expect(result.steps.join(' ')).toContain('Add to Home Screen');
      expect(result.steps[0]).toContain('16.4');
    }
  });

  it('treats an iPad in desktop mode as iOS', () => {
    expect(selectInstructions(UA.ipadDesktopMode, 5).platform).toBe('ios-safari');
    expect(selectInstructions(UA.ipadDesktopMode, 0).platform).toBe('other');
  });

  it('asks in-app browser users to switch browser', () => {
    expect(selectInstructions(UA.instagram)).toMatchObject({ platform: 'in-app', inApp: 'Instagram' });
    expect(selectInstructions(UA.xAndroid).steps.join(' ')).toContain('Chrome');
    expect(selectInstructions(UA.instagram).steps.join(' ')).toContain('Safari');
  });

  it('mentions the menu entries for each platform', () => {
    expect(selectInstructions(UA.androidChrome).steps.join(' ')).toContain('Add to Home screen');
    expect(selectInstructions(UA.samsung).steps.join(' ')).toContain('Add page to');
    expect(selectInstructions(UA.desktopChrome).steps.join(' ')).toContain('Install page as app');
  });
});
