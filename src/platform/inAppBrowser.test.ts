import { describe, expect, it } from 'vitest';
import { chromeIntentUrl, detectInAppBrowser, detectPlatform } from './inAppBrowser';

const UA = {
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  xAndroid:
    'Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 TwitterAndroid',
  xIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.45',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 340.0.0.28.109 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 640531970)',
  facebook:
    'Mozilla/5.0 (Linux; Android 12; SM-A525F Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.159 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/460.0.0.43.109;]',
  linkedin:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkedInApp/9.30.1234',
  snapchat:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.90.0.38 (like Safari/8617.1.17.10.9)',
  tiktok:
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36 musical_ly_2023405030 BytedanceWebview/d8a21c6',
  line: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.8.0',
  genericWebView:
    'Mozilla/5.0 (Linux; Android 11; Redmi Note 9 Build/RP1A.200720.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36',
};

describe('detectInAppBrowser', () => {
  it('returns null for regular browsers', () => {
    expect(detectInAppBrowser(UA.chromeAndroid)).toBeNull();
    expect(detectInAppBrowser(UA.safariIos)).toBeNull();
    expect(detectInAppBrowser(UA.desktop)).toBeNull();
    expect(detectInAppBrowser('')).toBeNull();
  });

  it('recognises named app browsers', () => {
    expect(detectInAppBrowser(UA.xAndroid)).toEqual({ name: 'X', platform: 'android' });
    expect(detectInAppBrowser(UA.xIos)).toEqual({ name: 'X', platform: 'ios' });
    expect(detectInAppBrowser(UA.instagram)).toEqual({ name: 'Instagram', platform: 'ios' });
    expect(detectInAppBrowser(UA.facebook)).toEqual({ name: 'Facebook', platform: 'android' });
    expect(detectInAppBrowser(UA.linkedin)?.name).toBe('LinkedIn');
    expect(detectInAppBrowser(UA.snapchat)?.name).toBe('Snapchat');
    expect(detectInAppBrowser(UA.tiktok)).toEqual({ name: 'TikTok', platform: 'android' });
    expect(detectInAppBrowser(UA.line)).toEqual({ name: 'Line', platform: 'ios' });
  });

  it('falls back to the generic Android WebView marker', () => {
    expect(detectInAppBrowser(UA.genericWebView)).toEqual({ name: 'WebView', platform: 'android' });
  });
});

describe('detectPlatform', () => {
  it('classifies user agents', () => {
    expect(detectPlatform(UA.chromeAndroid)).toBe('android');
    expect(detectPlatform(UA.safariIos)).toBe('ios');
    expect(detectPlatform(UA.desktop)).toBe('other');
  });
});

describe('chromeIntentUrl', () => {
  it('builds an intent link with an encoded fallback', () => {
    expect(chromeIntentUrl('https://example.app/setup?a=1#frag')).toBe(
      'intent://example.app/setup?a=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fexample.app%2Fsetup%3Fa%3D1%23frag;end',
    );
  });
});
