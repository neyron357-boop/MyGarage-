/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

// mode "single" builds one self-contained index.html (used for previews);
// the default build is an installable PWA that works offline.
// mode "diag" (`npm run build:diag`) is the test build with «Диагностика iPhone» (src/devtools/diag): into dist-diag/,
// named «MG Test» on the home screen. The default build has none of it (`__DIAG__` false — the code is left out).
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  const diag = mode === 'diag';
  const commit = () => {
    try {
      const c = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      return /^[0-9a-f]{7,12}$/.test(c) ? c : '';
    } catch {
      return '';
    }
  };
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string };
  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
      __DIAG__: JSON.stringify(diag),
      __BUILD_COMMIT__: JSON.stringify(diag ? commit() : ''),
    },
    plugins: [
      react(),
      // The test build tells itself apart on the home screen.
      ...(diag ? [{ name: 'diag-title', transformIndexHtml: (html: string) => html.replace('content="MyGarage" />', 'content="MG Test" />').replace('<title>MyGarage</title>', '<title>MyGarage Test</title>') }] : []),
      // In the single-file preview the PWA plugin stays disabled, but its virtual modules still resolve.
      VitePWA({
        disable: single,
        // A new version is installed in the background and applied when the user taps "Update":
        // never reload in the middle of an intake or a signature.
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['icon.svg'],
        manifest: {
          id: './',
          name: diag ? 'MyGarage Test' : 'MyGarage',
          short_name: diag ? 'MG Test' : 'MyGarage',
          description: 'Garage manager: intake, estimates, approvals, parts, invoices, cash',
          lang: 'ru',
          theme_color: '#f2f2f7',
          background_color: '#f2f2f7',
          display: 'standalone',
          start_url: './',
          scope: './',
          categories: ['business', 'productivity'],
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Новый заказ', short_name: 'Заказ', url: './#/orders/new', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
            { name: 'Поиск', short_name: 'Поиск', url: './#/search', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          ],
        },
        workbox: {
          // The app's notifications (v0.74): what the garage's server pushes is shown, a tap opens its job (public/push-sw.js).
          importScripts: ['push-sw.js'],
          // Everything the app needs offline, including the fonts embedded into PDF documents.
          // (.woff duplicates of .woff2 are skipped: every supported browser reads woff2.)
          globPatterns: ['**/*.{js,mjs,css,html,woff2,ttf,png,svg,webmanifest}'],
          // The VIN reader's engine and model (~16 MB, public/ocr) are not part of the install: they are kept the
          // first time a VIN is read, and from then on read offline.
          // The models' reference photos (v1.23, public/cars, ~600) neither: each is kept the first time a card shows it.
          globIgnores: ['ocr/**', 'cars/**'],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.includes('/ocr/'),
              handler: 'CacheFirst',
              options: { cacheName: 'mygarage-ocr', expiration: { maxEntries: 12 } },
            },
            {
              urlPattern: ({ url }) => url.pathname.includes('/cars/'),
              handler: 'CacheFirst',
              options: { cacheName: 'mygarage-cars', expiration: { maxEntries: 300 } },
            },
          ],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          cleanupOutdatedCaches: true,
        },
      }),
      ...(single ? [viteSingleFile()] : []),
    ],
    // Pre-bundled at dev-server start: discovered later (on the first PDF) they would reload the page.
    optimizeDeps: { include: ['qrcode', 'jsbarcode/bin/barcodes/CODE128/CODE128B', 'tesseract.js', 'three'] },
    build: single
      ? { outDir: 'dist-single', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 20000 }
      : { outDir: diag ? 'dist-diag' : 'dist', chunkSizeWarningLimit: 4000 },
    test: { environment: 'node', include: ['src/**/*.test.ts'] },
  };
});
