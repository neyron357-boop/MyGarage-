const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19 — the owner's night list of 30/11 (a phone 390×844 with touch; every name and number is made up):
 * - п. 2: «Добавить позицию» opened, typed in, closed by × — no field keeps the focus (the iPhone's keyboard goes with the
 *   sheet), and none takes it back a moment later (Mantine's returnFocus gave it to the field that held the keyboard);
 *   closed by Escape (= Back) — the same; a line's sheet: the same;
 * - п. 5: the request to suppliers ends with the garage's name in small capitals;
 * - п. 6: a name typed with a word split wrong is put right by the dictionary or the AI (played).
 * Screenshots — test-results/v119/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v119.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v119');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const focused = () => page.evaluate(() => {
      const a = document.activeElement;
      // a field typed in (the keyboard is up) — a focused button keeps no keyboard
      return a && /^(INPUT|TEXTAREA)$/.test(a.tagName) ? `${a.tagName}${a.getAttribute('aria-hidden') ? '[hidden]' : ''}` : '';
    });

    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '71901' }, make: 'Toyota', model: 'Camry', year: 2019, name: 'Test Driver', phone: '050 111 9001', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS FRONT', qty: 1, unitPriceFils: 0 });
      return o.id;
    });
    await page.goto(BASE + `#/orders/${job}`);
    await page.reload();
    await top('.list-row').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(600);

    // п. 2: × closes the sheet and the keyboard with it
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(500);
    const field = sheet().locator('input[type="text"], input:not([type])').first();
    await field.tap();
    await field.fill('сайлентблок');
    check((await focused()) === 'INPUT', `п.2: the sheet's field has the focus while typing (${await focused()})`);
    await shot('01-typing');
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(80);
    check((await focused()) === '', `п.2: × — no field focused at once (${(await focused()) || 'none'})`);
    await page.waitForTimeout(900);
    check((await focused()) === '', `п.2: … nor a moment later (returnFocus) (${(await focused()) || 'none'})`);
    await shot('02-closed');

    // Escape (= the phone's Back)
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    await page.waitForTimeout(500);
    await sheet().locator('input[type="text"], input:not([type])').first().tap();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    check((await focused()) === '', `п.2: Escape / Back — no field focused (${(await focused()) || 'none'})`);

    // п. 5: the request's words end with the garage's name in small capitals
    // (the sheet shows the words only with the garage's WhatsApp linked — built here as it builds them)
    const text = await page.evaluate(async (job) => {
      const { partsRequestText } = await import('/src/services/messages.ts');
      const { getSettings } = await import('/src/services/settings.ts');
      const { db } = await import('/src/db/db.ts');
      const o = await db.orders.get(job);
      const v = await db.vehicles.get(o.vehicleId);
      const items = await db.items.where('orderId').equals(job).toArray();
      return partsRequestText(v, items.filter((i) => i.kind === 'part'), { from: (await getSettings()).name });
    }, job);
    check(/\n\n_[ᴀ-ᴢʀɴɢʟʏʙʜɪ ꜱꜰ.]+_$/u.test(text), `п.5: the request is signed small (${text.split('\n').slice(-1)[0]})`);

    // п. 6: «SHOCKABSORBER» put right by the AI (played) after the line is added
    const fixed = await page.evaluate(async (job) => {
      const { setAiTransport, aiFixPartName } = await import('/src/services/ai.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { db } = await import('/src/db/db.ts');
      setAiTransport(async (p) => (p === 'part-name' ? { fixed: 'shock absorber front', english: 'SHOCK ABSORBER FRONT', isPart: true, kind: 'part', kindSure: 0.9, confidence: 0.95 } : undefined));
      const line = await addItem(job, { kind: 'part', block: 'A', titleEn: 'shockabsorber front', qty: 1, unitPriceFils: 0 });
      await aiFixPartName(line.id);
      return (await db.items.get(line.id)).titleEn;
    }, job);
    check(fixed === 'SHOCK ABSORBER FRONT', `п.6: a word split wrong — put right (${fixed})`);
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.19 e2e: all ok');
})();
