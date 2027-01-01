const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
/*
 * v1.121: the camera from the iPhone's Lock Screen (services/camButton.ts), the phone 390×844. The relay (ntfy.sh) is played here, the
 * camera is the browser's fake one: «Ещё» → «Камера с экрана блокировки» — two addresses to copy, the first turns it on; the app opened
 * by the button — the camera by itself, once; the app opened by its icon — the board; back in front after a press — the camera; a late
 * word — the camera still; a finger first — nothing opens; a job shown to its customer — nothing opens; off, or a PC — the relay is not
 * asked.
 *
 * Usage: npm run dev -- --port 5173, then: node e2e/v1121.cjs [outDir]
 */
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'v1121');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
fs.mkdirSync(OUT, { recursive: true });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1';

(async () => {
  const how = { ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] };
  // (the garage's PC has no browser of Playwright's own: its Chrome or Edge)
  const browser = await chromium.launch(how).catch(() => chromium.launch({ ...how, channel: 'chrome' })).catch(() => chromium.launch({ ...how, channel: 'msedge' }));
  const errors = [];
  const say = (ok, what) => {
    if (!ok) throw new Error('v1121 e2e: ' + what);
    console.log('ok', what);
  };
  const make = async (phone, lang = 'ru', scheme = 'light') => {
    const ctx = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      hasTouch: phone,
      isMobile: phone,
      locale: lang === 'ru' ? 'ru-RU' : 'en-US',
      permissions: ['camera', 'clipboard-read', 'clipboard-write'],
      ...(phone ? { userAgent: IPHONE } : {}),
    });
    await ctx.addInitScript(
      ([l, s]) => {
        if (location.protocol === 'about:') return;
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', l);
        localStorage.setItem('mygarage.scheme', s);
        // the app put away and brought back, as the page sees it
        let hidden = false;
        Object.defineProperty(document, 'hidden', { get: () => hidden });
        Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
        window.__away = (v) => ((hidden = v), document.dispatchEvent(new Event('visibilitychange')));
      },
      [lang, scheme],
    );
    const relay = { asked: [], words: [], hold: 0 };
    await ctx.route('https://ntfy.sh/**', async (route) => {
      const u = new URL(route.request().url());
      relay.asked.push(u.pathname + u.search);
      const body = relay.asked.length > relay.hold ? relay.words.join('\n') + '\n' : '';
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/x-ndjson' }, body });
    });
    let n = 0;
    relay.press = () => relay.words.push(JSON.stringify({ id: `w${++n}`, time: Math.floor(Date.now() / 1000), event: 'message', topic: 't', message: 'triggered' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push('console: ' + m.text().slice(0, 300)));
    return { ctx, page, relay };
  };

  const { ctx, page, relay } = await make(true);
  const settle = (ms = 600) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
  const cams = () => page.locator('.cam').count();
  const plus = page.locator('.tab-plus');
  await page.goto(BASE);
  await plus.waitFor({ timeout: 60000 });
  await settle(3200);
  say(relay.asked.length === 0, 'not set up: the relay is not asked');

  // «Настройки»: the two addresses
  await page.goto(BASE + '#/settings');
  await page.locator('[data-more-cam]').click();
  await page.locator('[data-cam-step="signal"]').waitFor();
  await settle();
  say((await page.locator('[data-cam-off]').count()) === 0, 'opening the sheet turns nothing on');
  await shot('1-sheet');
  await page.locator('[data-cam-step="signal"]').click();
  await settle(300);
  const signal = await page.evaluate(() => navigator.clipboard.readText());
  say(/^https:\/\/ntfy\.sh\/mgcam-[0-9a-f]{32}\/trigger$/.test(signal), 'step 1 copied: the word’s address');
  await page.locator('[data-cam-step="open"]').click();
  await settle(300);
  say((await page.evaluate(() => navigator.clipboard.readText())) === 'webapp://' + BASE, 'step 2 copied: the app on the home screen');
  await settle();
  say((await page.locator('[data-cam-off]').count()) === 1, 'it is on');
  await shot('2-on');
  const topic = signal.split('/')[3];

  // opened by its icon
  relay.asked.length = 0;
  await page.goto('about:blank');
  await page.goto(BASE);
  await plus.waitFor();
  await settle(3500);
  // (the dev server mounts a screen twice — React's StrictMode: the first look of the first mount is one more)
  say([3, 4].includes(relay.asked.length) && relay.asked.every((x) => x === `/${topic}/json?poll=1&since=60s`), `by the icon: three looks, no more (${relay.asked.length})`);
  say((await cams()) === 0, 'by the icon: the board');

  // opened by the button
  relay.press();
  await page.goto('about:blank');
  let t = Date.now();
  await page.goto(BASE);
  await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
  console.log('   the camera, ms from the page asked for (dev server):', Date.now() - t);
  say(true, 'by the button: the camera by itself');
  await settle(500);
  await shot('3-camera');
  await page.locator('.cam button[aria-label]').first().click();
  await settle();
  say((await cams()) === 0, '× closes it: the board');
  await page.evaluate(() => (window.__away(true), window.__away(false)));
  await settle(3500);
  say((await cams()) === 0, 'back in a moment: the same press opens nothing again');

  // in the background, then the button
  await page.evaluate(() => window.__away(true));
  relay.press();
  await page.evaluate(() => window.__away(false));
  await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 8000 });
  say(true, 'brought back by the button: the camera');
  // …and the photo makes a new job, as from the big button
  await page.locator('.cam-shutter').click();
  await page.waitForFunction(() => /#\/orders\/new\?photo=/.test(location.href), undefined, { timeout: 8000 });
  await settle(1200);
  await shot('4-new-job');
  say((await cams()) === 0, 'the photo: «Новый заказ» with it');

  // the word comes a moment late
  await page.goto('about:blank');
  relay.press();
  relay.hold = relay.asked.length + 2;
  await page.goto(BASE);
  await page.locator('.cam').waitFor({ timeout: 15000 });
  say(true, 'the word a moment late: the camera all the same');
  relay.hold = 0;

  // a finger first
  await page.goto('about:blank');
  await page.goto(BASE);
  await plus.waitFor();
  await settle(3500);
  await page.evaluate(() => window.__away(true));
  relay.press();
  relay.hold = relay.asked.length + 1;
  await page.evaluate(() => window.__away(false));
  await page.evaluate(() => window.dispatchEvent(new Event('pointerdown')));
  await settle(3500);
  say((await cams()) === 0, 'a finger first: nothing opens over it');
  relay.hold = 0;
  await page.evaluate(() => (window.__away(true), window.__away(false)));
  await settle(1500);
  say((await cams()) === 0, '…nor the next time in front');

  // off
  await page.goto(BASE + '#/settings');
  await page.locator('[data-more-cam]').click();
  await page.locator('[data-cam-off]').click();
  await settle();
  relay.asked.length = 0;
  relay.press();
  await page.goto('about:blank');
  await page.goto(BASE);
  await plus.waitFor();
  await settle(3000);
  say(relay.asked.length === 0 && (await cams()) === 0, 'off: the relay is not asked, nothing opens');
  // on again: the shortcut made before is good
  await page.goto(BASE + '#/settings');
  await page.locator('[data-more-cam]').click();
  await page.locator('[data-cam-step="signal"]').click();
  await settle(300);
  say((await page.evaluate(() => navigator.clipboard.readText())) === signal, 'on again: the same address');
  await ctx.close();

  // English, dark: the sheet
  const en = await make(true, 'en', 'dark');
  await en.page.goto(BASE + '#/settings');
  await en.page.locator('[data-more-cam]').click();
  await en.page.locator('[data-cam-step="open"]').waitFor();
  await en.page.waitForTimeout(600);
  await en.page.screenshot({ path: `${OUT}/5-sheet-en-dark.png` });
  await en.ctx.close();

  // a PC: no row, no asking
  const pc = await make(false);
  await pc.page.goto(BASE);
  await pc.page.evaluate(() => localStorage.setItem('mygarage.camButton', 'mgcam-test'));
  await pc.page.goto('about:blank');
  await pc.page.goto(BASE + '#/settings');
  await pc.page.waitForTimeout(3000);
  say(pc.relay.asked.length === 0 && (await pc.page.locator('[data-more-cam]').count()) === 0, 'a PC: no row, the relay not asked');
  await pc.ctx.close();

  say(errors.length === 0, 'no errors in the console: ' + errors.join(' | '));
  await browser.close();
  console.log('v1121 e2e passed →', OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
