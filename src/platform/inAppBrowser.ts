export type InAppBrowserName =
  | 'X'
  | 'Instagram'
  | 'Facebook'
  | 'Messenger'
  | 'LinkedIn'
  | 'Snapchat'
  | 'TikTok'
  | 'Line'
  | 'WebView';

export type MobilePlatform = 'android' | 'ios' | 'other';

export interface InAppBrowserInfo {
  name: InAppBrowserName;
  platform: MobilePlatform;
}

const MARKERS: readonly [RegExp, InAppBrowserName][] = [
  [/Twitter(?:for(?:iPhone|Android))?|TwitterAndroid/i, 'X'],
  [/Instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB|FBIOS/, 'Facebook'],
  [/Messenger(?:Lite)?(?:\/|ForiOS)|\bMessenger\b/, 'Messenger'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Snapchat/i, 'Snapchat'],
  [/musical_ly|BytedanceWebview|TikTok|Bytedance/i, 'TikTok'],
];

export function detectPlatform(userAgent: string): MobilePlatform {
  if (/Android/i.test(userAgent)) return 'android';
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  return 'other';
}

/**
 * Identifies embedded browsers that commonly block camera access. Returns null
 * for a regular browser. The generic Android WebView marker ("; wv)") is the
 * last resort when no named app is recognised.
 */
export function detectInAppBrowser(userAgent: string): InAppBrowserInfo | null {
  const platform = detectPlatform(userAgent);
  for (const [pattern, name] of MARKERS) {
    if (pattern.test(userAgent)) return { name, platform };
  }
  if (/\bLine\//.test(userAgent)) return { name: 'Line', platform };
  if (platform === 'android' && /;\s*wv\)/.test(userAgent)) return { name: 'WebView', platform };
  return null;
}

/** Link that asks Android to open the page in Chrome, falling back to the plain address. */
export function chromeIntentUrl(pageUrl: string): string {
  const url = new URL(pageUrl);
  const path = `${url.pathname}${url.search}`;
  const fallback = encodeURIComponent(url.href);
  return `intent://${url.host}${path}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}
