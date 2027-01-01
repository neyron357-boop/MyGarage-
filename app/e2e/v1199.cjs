const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.9 — «нет в наличии» remembered (the owner's night list of 30/11, п. 3 and 18): a supplier who said «нет» about BRAKE PADS
 * for a Toyota Camry two days ago stands low in «Поставщики» of another Camry job with an orange «Нет в наличии · …», and another
 * that said nothing stands above it. A phone 390×844 and a PC 1440×900; made-up names. Screenshots — test-results/v1199/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1199.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1199');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      await page.goto(BASE + '#/');
      await page.waitForTimeout(1000);
      const jobId = await page.evaluate(async () => {
        const { checkIn } = await import('/src/services/orders.ts');
        const { addItem } = await import('/src/services/estimate.ts');
        const { saveSupplier } = await import('/src/services/parts.ts');
        const { db } = await import('/src/db/db.ts');
        const no = await saveSupplier({ name: 'Said No Spares', phone: '+971501119001', makes: ['Toyota'] });
        await saveSupplier({ name: 'Quiet Camry Spares', phone: '+971501119002', makes: ['Toyota'] });
        const earlier = await checkIn({ plate: { emirate: 'DXB', code: 'P', number: '91901' }, make: 'Toyota', model: 'Camry', name: 'Said No Test 1', phone: '', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
        const pads = await addItem(earlier.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 0 });
        const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
        const noId = typeof no === 'string' ? no : no.id;
        await db.items.update(pads.id, { offers: [{ id: 'o-na', kind: 'oem', supplierId: noId, na: true }] });
        await db.orders.update(earlier.id, { asks: [{ id: 'a1', supplierId: noId, phone: '971501119001', at, items: [pads.id], text: 'FRONT BRAKE PADS', via: 'server', replies: [{ id: 'm1', at, text: 'na', lines: 0 }] }] });
        const job = await checkIn({ plate: { emirate: 'DXB', code: 'P', number: '91902' }, make: 'Toyota', model: 'Camry', name: 'Said No Test 2', phone: '', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
        await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 0 });
        return job.id;
      });
      await page.goto(BASE + `#/orders/${jobId}`);
      const tile = page.locator('[data-line-act="suppliers"]:visible').first();
      await tile.waitFor({ timeout: 15000 });
      await page.waitForTimeout(800);
      await tile.click();
      const ask = page.locator('.mantine-Modal-content.ask-sheet');
      await ask.locator('[data-ask-supplier]').first().waitFor();
      await page.waitForTimeout(800);
      const rows = (await ask.locator('[data-ask-supplier]').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
      const iNo = rows.findIndex((x) => x.includes('Said No Spares'));
      const iQuiet = rows.findIndex((x) => x.includes('Quiet Camry Spares'));
      check(iNo >= 0 && /Нет в наличии · FRONT BRAKE PADS · \d{2}\/\d{2}/.test(rows[iNo]), `${view}: «нет» said on its row: ${rows[iNo]}`);
      check(iQuiet >= 0 && iQuiet < iNo, `${view}: the one that said nothing above it (${iQuiet} < ${iNo})`);
      check((await ask.locator('[data-ask-supplier][aria-pressed="true"]').filter({ hasText: 'Said No Spares' }).count()) === 0, `${view}: not picked by itself`);
      const color = await ask.locator('[data-ask-no]').first().evaluate((e) => getComputedStyle(e).color);
      // (the palette's orange: red over green over blue)
      const [r, g, bl] = color.match(/\d+/g).map(Number);
      check(r > 160 && r > g * 1.5 && g > bl, `${view}: orange (${color})`);
      await ask.locator('[data-ask-no]').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${OUT}/${view}-suppliers.png` });
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.19.9 e2e: all ok');
})();
