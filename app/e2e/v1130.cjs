const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.130: №151 — a payment of a credit shows the invoice of the purchase it pays for; №152 — how long the work takes, on the labour
 * charge, by the garage's AI: asked once, anew when the parts change. Everything is made up; the AI is played in the page.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1130.cjs   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1130');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
      const { setAiTransport } = await import('/src/services/ai.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { payCredit } = await import('/src/services/debts.ts');
      const { db } = await import('/src/db/db.ts');
      await ensureSeed();
      window.__asked = [];
      setAiTransport(async (p, body) => {
        if (p !== 'labour-time') return {};
        window.__asked.push(body);
        return body.parts.length > 2 ? { min: 290, max: 430, sure: 0.9 } : { min: 80, max: 125, sure: 0.9 };
      });
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '70707' }, make: 'Honda', model: 'Civic', year: 2013, docLanguage: 'en', complaint: 'Noise', arrivedNow: true, name: 'Test', phone: '' });
      for (const titleEn of ['FRONT BRAKE PADS', 'FRONT LOWER ARM']) await addItem(o.id, { kind: 'part', block: 'A', titleEn });
      await ensureLabourLine(o.id);
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 600, 800);
      g.fillStyle = '#111';
      g.font = '40px sans-serif';
      g.fillText('TEST INVOICE', 60, 100);
      const receipt = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      const cat = (await db.expenseCategories.toArray())[0];
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const e = await addExpense({ date: dubaiDate(), categoryId: cat.id, amountFils: 77700, vatFils: 0, method: 'credit', vendor: 'Test Parts', note: 'TEST PART', orderId: o.id, receipt });
      await payCredit(e.id, { amountFils: 77700, method: 'card' });
      return { job: o.id, photo: e.receiptMediaId };
    });

    // №152
    const time = page.locator('[data-labour-time]:visible');
    const said = async (re) => until(async () => (await time.count()) === 1 && re.test((await time.innerText()).replace(/\u00a0/g, ' ')));
    await page.goto(BASE + `#/orders/${ids.job}`);
    check(await said(L === 'ru' ? /^1\.5–2 ч работы$/ : /^1\.5–2 h of work$/), 'the time on the labour charge', await time.allInnerTexts());
    const q = await page.evaluate(() => window.__asked);
    check(q.length === 1 && q[0].car === '2013 Honda Civic' && q[0].parts.length === 2, 'asked once: the car and the parts', q);
    check((await page.locator('.list-row:visible', { has: page.locator('[data-labour-time]') }).innerText()).includes('LABOUR'), 'on the labour charge\'s row');
    const fits = await page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-labour-time]')].find((x) => x.offsetParent);
      const r = el.getBoundingClientRect();
      const box = el.closest('.line-meta-item');
      return { in: r.left >= 0 && r.right <= innerWidth, clipped: box.scrollWidth - box.clientWidth, wide: document.documentElement.scrollWidth - innerWidth };
    });
    check(fits.in && fits.clipped <= 1 && fits.wide <= 0, 'whole on the screen', fits);
    await shot('1-time');
    await page.evaluate(async (id) => {
      const { addItem } = await import('/src/services/estimate.ts');
      await addItem(id, { kind: 'part', block: 'A', titleEn: 'RADIATOR' });
    }, ids.job);
    check(await until(async () => (await time.count()) === 0), 'another part: the old time is gone at once');
    check(await said(L === 'ru' ? /^5–7 ч работы$/ : /^5–7 h of work$/), 'said anew', await time.allInnerTexts());
    await page.goto(BASE + '#/');
    await wait(500);
    await page.goto(BASE + `#/orders/${ids.job}`);
    await time.waitFor();
    await wait(3500);
    check((await page.evaluate(() => window.__asked.length)) === 2, 'opened again — not asked again');

    // №151
    await page.goto(BASE + '#/money');
    const line = page.locator('.list-row:visible, tr:visible, [role="row"]:visible').filter({ hasText: /777/ }).filter({ hasText: L === 'ru' ? /Оплата кредита/ : /Credit paid/ }).first();
    await line.waitFor({ timeout: 20000 });
    await wait(500);
    await press(line);
    const sheet = page.locator('.mantine-Modal-content:visible');
    await sheet.waitFor();
    const tile = sheet.locator('.strip-tile img, .strip-tile canvas');
    check(await until(async () => (await tile.count()) === 1), 'the invoice of the purchase in the payment', await tile.count());
    await wait(700);
    await shot('2-payment');
    await press(sheet.locator('.strip-tile').first());
    await wait(900);
    const viewer = page.locator('.viewer:visible');
    check((await viewer.count()) === 1 && (await viewer.getByRole('button', { name: L === 'ru' ? 'Удалить' : 'Delete' }).count()) === 0, 'seen whole; it is the purchase\'s — not deleted from here');
    await shot('3-invoice');
  } catch (e) {
    errors.push(String(e));
    await shot('error').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `\nFAILED ${errors.length}\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
