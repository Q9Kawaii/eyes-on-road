import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const MAX_PRECACHE_BYTES = 32 * 1024 * 1024;

/** Version shown at the bottom of both apps: package version, commit and build date (UTC). */
function buildVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let commit = process.env.VERCEL_GIT_COMMIT_SHA ?? '';
  if (!commit) {
    try {
      commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = 'local';
    }
  }
  const date = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return `v${pkg.version} (${commit.slice(0, 7)}, ${date} UTC)`;
}

export default defineConfig({
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion()),
  },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'EyesOnRoad',
        short_name: 'EyesOnRoad',
        description: 'Drowsiness and distraction monitor for drivers. Video is analysed on the device.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f5f8fc',
        theme_color: '#f5f8fc',
        categories: ['navigation', 'utilities'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // The app shell, the vision models and the MediaPipe WebAssembly files all work offline.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,wasm,task,tflite}'],
        globIgnores: ['dashboard/**'],
        maximumFileSizeToCacheInBytes: MAX_PRECACHE_BYTES,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/dashboard/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        dashboard: fileURLToPath(new URL('./dashboard/index.html', import.meta.url)),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'dashboard/src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
  },
});
