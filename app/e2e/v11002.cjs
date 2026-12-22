const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.100.2 — the owner's list of 20/12 (a phone 390×844 with touch, a PC 1440×900; every name made up):
 *  2. «История» заказа: the camera is the app's (a fake one here) — two photos one after another and a video, «Готово · 3» — three
 *     notes of the job at once, none through the phone's own camera;
 *  3. no connection: the files kept on the phone say so — a clock by their time while they are not on the garage's server (a
 *     server that cannot be reached here); a PC — the camera is the phone's own file picker, as before.
 * (1 — circles as WhatsApp's round video — is the server's: server/test/waRound.test.mjs, and the live page.)
 * Screenshots — test-results/v11002/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5182/ node e2e/v11002.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v11002');
fs.mkdirSync(OUT, { recursive: true });

const newJob = (page) =>
  page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'S', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Kia', model: 'Rio', name: 'Test Owner', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    return o.id;
  });

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    // ---------- a phone ----------
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.grantPermissions(['camera', 'microphone'], { origin: new URL(BASE).origin });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|ERR_CONNECTION|Failed to fetch|NetworkError|127\.0\.0\.1:8787/i.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);

    await page.goto(BASE + '#/');
    await page.locator('.tab-plus').waitFor({ timeout: 20000 });
    const jobId = await newJob(page);
    await page.goto(BASE + `#/orders/${jobId}?tab=notes`);
    await top('[data-note-shoot]').waitFor({ timeout: 20000 });

    // 2. the app's camera, not the phone's file picker
    let picker = false;
    page.on('filechooser', () => (picker = true));
    await top('[data-note-shoot]').tap();
    await page.locator('.cam[data-phase="live"]').waitFor({ timeout: 15000 });
    check(!picker, '2: «Камера» in «История» — the app’s camera, not the phone’s');
    check((await page.locator('[data-cam-mode]').count()) === 2, '2: «Фото · Видео»');
    await page.locator('.cam-shutter').click();
    await page.waitForTimeout(500);
    await page.locator('.cam-shutter').click();
    await page.waitForFunction(() => document.querySelector('[data-cam-done]')?.getAttribute('data-cam-done') === '2', null, { timeout: 8000 });
    check(true, '2: two photos one after another, the camera stays — «Готово · 2»');
    // each kept the moment it is taken — already the job's notes, the camera still open
    const kept = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      for (let i = 0; i < 40; i++) {
        const n = await db.notes.where('orderId').equals(id).count();
        if (n >= 2) return n;
        await new Promise((r) => setTimeout(r, 100));
      }
      return db.notes.where('orderId').equals(id).count();
    }, jobId);
    check(kept === 2, `2: each photo a note of the job at once, while the camera is open (${kept})`);
    await shot('01-history-camera');
    await page.locator('[data-cam-mode="video"]').click();
    await page.locator('.cam-shutter[data-mode="video"]').click();
    await page.locator('[data-cam-rec]').waitFor({ timeout: 8000 });
    await page.waitForTimeout(1800);
    await page.locator('.cam-shutter[data-mode="video"]').click();
    await page.waitForFunction(() => document.querySelector('[data-cam-done]')?.getAttribute('data-cam-done') === '3', null, { timeout: 8000 });
    check(true, '2: the video kept too — «Готово · 3»');
    await page.locator('.cam-done').click();
    await page.locator('.cam').waitFor({ state: 'detached', timeout: 8000 });
    // (v1.108: the history is a feed, the newest first — the two photos one after another are one row of it)
    await top('[data-note-id]').nth(2).waitFor({ timeout: 10000 });
    const notes = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      return (await db.notes.where('orderId').equals(id).sortBy('createdAt')).map((n) => n.kind);
    }, jobId);
    check(notes.join() === 'photo,photo,video', `2: three notes in «История», in the order taken (${notes.join(', ')})`);
    check((await top('[data-note-waiting]').count()) === 0, '3: no server — no clock');
    await page.waitForTimeout(600);
    await shot('02-history-after');

    // 3. a server that cannot be reached: the files kept here say so
    await page.evaluate(async () => {
      const { setSyncConfig } = await import('/src/services/sync/config.ts');
      setSyncConfig({ url: 'http://127.0.0.1:9', token: 'made-up', deviceId: 'phone-test', name: 'Test phone' });
    });
    await page.reload();
    await top('[data-note-id]').nth(2).waitFor({ timeout: 20000 });
    await top('[data-note-waiting]').first().waitFor({ timeout: 10000 });
    const clocks = await top('[data-note-waiting]').count();
    // (v1.108: the two photos and the video taken one after another are one row of the feed, with one time)
    check(clocks === 1 && (await top('.hf li[data-feed-shots] [data-shot]').count()) === 3, `3: no connection — the kept files have their clock: the row of the two photos and the video (${clocks})`);
    const said = await top('[data-note-waiting] .note-wait').first().getAttribute('aria-label');
    check(/Сохранено на телефоне/.test(String(said)), `3: the clock says it is kept on the phone (${said})`);
    // the server has them: the clocks go by themselves
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const ids = (await db.notes.where('orderId').equals(id).toArray()).map((n) => n.mediaId);
      await db.mediaBlobs.where('id').anyOf(ids).modify({ up: 1 });
    }, jobId);
    await page.waitForFunction(() => !document.querySelector('.screen[data-role="top"] [data-note-waiting]'), null, { timeout: 10000 });
    check(true, '3: on the server — the clocks gone');
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const ids = (await db.notes.where('orderId').equals(id).toArray()).map((n) => n.mediaId);
      await db.mediaBlobs.where('id').anyOf(ids).modify({ up: 0 });
    }, jobId);
    await top('[data-note-waiting]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    await shot('03-history-no-connection');
    await page.evaluate(async () => {
      const { setSyncConfig } = await import('/src/services/sync/config.ts');
      setSyncConfig(null);
    });
    await ctx.close();

    // ---------- a PC: the camera is the computer's file picker, as before ----------
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    desk.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await desk.goto(BASE + '#/');
    await desk.waitForTimeout(1500);
    const pcJob = await newJob(desk);
    await desk.goto(BASE + `#/orders/${pcJob}?tab=notes`);
    await desk.locator('[data-note-shoot]').first().waitFor({ timeout: 20000 });
    const [chooser] = await Promise.all([desk.waitForEvent('filechooser', { timeout: 5000 }), desk.locator('[data-note-shoot]').first().click()]);
    check(!!chooser && (await desk.locator('.cam').count()) === 0, '2: a PC — the file picker, no camera of the app’s');
    await shot('04-pc-history', desk);
    await pc.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('ERRORS: none');
})();
