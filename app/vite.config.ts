/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Mantine's transition (7.17.8) loses a closing asked for in the frame its opening begins in (v1.108): the `flushSync` of that frame lets
 * the closing's effect in — and the opening goes on all the same: 0.4 s later the dim of a sheet long closed is back, over the app for good.
 * So it was with a sheet that closes itself as it opens («Проверка позиций» with nothing to say, e2e/sheetrace.cjs: 56 of 60 stayed). Here
 * the opening stops when another change has come. Another version of Mantine, whose text is not this, stops the build: look again.
 */
const TRANSITION = /[\\/]@mantine[\\/]core[\\/]esm[\\/]components[\\/]Transition[\\/]use-transition\.mjs$/;
function lastTransitionWins(code: string): string {
  const swaps: [string, string][] = [
    ['const rafRef = useRef(-1);', 'const rafRef = useRef(-1);\n  const runRef = useRef(0);'],
    ['const preHandler = shouldMount ? onEnter : onExit;', 'const run = ++runRef.current;\n    const preHandler = shouldMount ? onEnter : onExit;'],
    ['setStatus(shouldMount ? "pre-entering" : "pre-exiting");\n        });', 'setStatus(shouldMount ? "pre-entering" : "pre-exiting");\n        });\n        if (run !== runRef.current) return;'],
  ];
  return swaps.reduce((text, [was, now]) => {
    if (text.split(was).length !== 2) throw new Error(`Mantine's use-transition.mjs is not the one known (vite.config.ts): «${was.slice(0, 60)}…»`);
    return text.replace(was, now);
  }, code.replace(/\r\n/g, '\n'));
}

// mode "single" builds one self-contained index.html (used for previews);
// the default build is an installable PWA that works offline.
// «Диагностика iPhone» (src/devtools/diag) is in every build since 03/12 (the owner: «обнови основную сборку с этими
// изменениями»); `__DIAG__` false would leave it out whole. Mode "diag" (`npm run build:diag`) is still a separate test app:
// dist-diag/, «MG Test» on the home screen.
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  // v1.46.1: the customers' pages alone — the site of their own (`npm run site`, scripts/site.cjs): no app, no install.
  const site = mode === 'site';
  // v1.109: the owner's money app — /owner/ of the same site, with its own worker and icon (scripts/site.cjs puts them in).
  const owner = mode === 'owner';
  // v1.133: the mechanic's page of the parts — /mechanic/ of the same site; no worker, no lazy parts (src/mechanic).
  const mechanic = mode === 'mechanic';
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
    // The pages' site takes nothing of the app's public folder (its OCR models, cars' photos, icons) — scripts/site.cjs puts in what it needs.
    ...(site || owner || mechanic ? { publicDir: false as const } : {}),
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
      __DIAG__: JSON.stringify(true),
      __BUILD_COMMIT__: JSON.stringify(commit()),
    },
    plugins: [
      react(),
      { name: 'last-transition-wins', transform: (code: string, id: string) => (TRANSITION.test(id.split('?')[0]) ? { code: lastTransitionWins(code), map: null } : undefined) },
      // The test build tells itself apart on the home screen.
      ...(diag ? [{ name: 'diag-title', transformIndexHtml: (html: string) => html.replace('content="MyGarage" />', 'content="MG Test" />').replace('<title>MyGarage</title>', '<title>MyGarage Test</title>') }] : []),
      // In the single-file preview the PWA plugin stays disabled, but its virtual modules still resolve.
      VitePWA({
        disable: single || site || owner || mechanic,
        // A new version is installed in the background and applied when the user taps "Update":
        // never reload in the middle of an intake or a signature.
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['icon.svg'],
        manifest: {
          id: './',
          name: diag ? 'MyGarage Test' : 'MyGarage',
          short_name: diag ? 'MG Test' : 'MyGarage',
          description: 'Мастерская: приёмка, сметы, согласования, запчасти, инвойсы, касса',
          lang: 'ru',
          theme_color: '#ffffff',
          background_color: '#ffffff',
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
          globPatterns: ['**/*.{js,mjs,css,html,woff2,ttf,png,webp,svg,webmanifest}'],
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
      // v1.46: the customer's page of their car (car.html) is a page of its own, not the app: never installable as it.
      {
        name: 'car-page-plain',
        enforce: 'post' as const,
        transformIndexHtml: { order: 'post' as const, handler: (html: string, ctx: { filename: string }) => (/(car|owner|mechanic)\.html$/.test(ctx.filename) ? html.replace(/<link rel="manifest"[^>]*>/g, '') : html) },
      },
    ],
    // Pre-bundled at dev-server start: discovered later (on the first PDF) they would reload the page.
    optimizeDeps: {
      include: ['qrcode', 'jsbarcode/bin/barcodes/CODE128/CODE128B', 'tesseract.js', 'three'],
      // (the dev server bundles its packages itself, past the plugins above)
      esbuildOptions: {
        plugins: [
          {
            name: 'last-transition-wins',
            setup: (build) => build.onLoad({ filter: TRANSITION }, (args) => ({ contents: lastTransitionWins(readFileSync(args.path, 'utf-8')), loader: 'js' })),
          },
        ],
      },
    },
    build: single
      ? { outDir: 'dist-single', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 20000 }
      : site
        ? { outDir: 'dist-site', chunkSizeWarningLimit: 4000, rollupOptions: { input: { car: fileURLToPath(new URL('./car.html', import.meta.url)) } } }
        : owner
          ? { outDir: 'dist-site/owner', emptyOutDir: true, target: 'safari16', rollupOptions: { input: { owner: fileURLToPath(new URL('./owner.html', import.meta.url)) } } }
          : mechanic
            ? { outDir: 'dist-site/mechanic', emptyOutDir: true, target: 'safari15', rollupOptions: { input: { mechanic: fileURLToPath(new URL('./mechanic.html', import.meta.url)) } } }
          : {
          outDir: diag ? 'dist-diag' : 'dist',
          chunkSizeWarningLimit: 4000,
          // v1.46: the app, and the customer's page of their car (src/client — light, no React).
          rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), car: fileURLToPath(new URL('./car.html', import.meta.url)) } },
        },
    test: { environment: 'node', include: ['src/**/*.test.ts'] },
  };
});
