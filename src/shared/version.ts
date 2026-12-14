declare const __APP_VERSION__: string | undefined;

/** Build version, for example "v0.1.0 (863812a, 2026-12-14 18:40 UTC)". Tests run without the build define. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
