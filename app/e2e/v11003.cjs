const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.100.3 — 20/12, the owner: «чтобы мог ставить в оплату труда 0 цену, очень срочно» (a phone 390×844 with touch; names made
 * up): the labour charge priced by the list — its price tapped, 0 typed in «+ Цена», «Сохранить»: the line is 0.00, not «+ Цена»;
 * a part added after it — still 0 (the list does not price it again).
 * Screenshots — test-results/v11003/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5182/ node e2e/v11003.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v11003');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || 'chrome' });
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
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const charge = (id) =>
      page.evaluate(async (orderId) => {
        const { db } = await import('/src/db/db.ts');
        const c = (await db.items.where('orderId').equals(orderId).toArray()).find((i) => i.kind === 'labor' && !i.follow);
        return c && { id: c.id, fils: c.unitPriceFils, zero: !!c.zeroByHand };
      }, id);

    await page.goto(BASE + '#/');
    await page.locator('.tab-plus').waitFor({ timeout: 20000 });
    const jobId = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'S', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Toyota', model: 'Corolla', name: 'Test Owner', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front wheel bearing', qty: 2 });
      await ensureLabourLine(o.id);
      return o.id;
    });
    const before = await charge(jobId);
    check(before && before.fils > 0, `the labour charge priced by the list (${before && before.fils})`);
    await page.goto(BASE + `#/orders/${jobId}`);
    const row = top(`[data-line-id="${before.id}"]`);
    const priceBtn = (await row.count()) ? row.locator('.price-tap-row') : top('.price-tap-row').last();
    await priceBtn.waitFor({ timeout: 20000 });
    await priceBtn.tap();
    if (await page.locator('.line-sheet [data-line-read]').waitFor({ timeout: 1500 }).then(() => true, () => false)) {
      // v1.126 (№144): a filled line opens to be read — its prices by «⋯»
      await page.locator('.line-sheet [data-line-more]').click();
      await page.locator('[data-line-price]').click();
    }
    const field = page.locator('[data-sum="price"] input');
    await field.waitFor({ timeout: 10000 });
    await field.fill('0');
    await page.waitForTimeout(200);
    check(!(await page.locator('[data-price-save]').isDisabled()), '«Сохранить» lit with 0 typed');
    await page.screenshot({ path: `${OUT}/01-zero-typed.png` });
    await page.locator('[data-price-save]').click();
    await page.waitForTimeout(1200);
    const after = await charge(jobId);
    check(after.fils === 0 && after.zero, `0 kept as the manager’s price (${JSON.stringify(after)})`);
    // a part added later: the list does not price it again
    await page.evaluate(async (orderId) => {
      const { addItem } = await import('/src/services/estimate.ts');
      await addItem(orderId, { kind: 'part', block: 'A', titleEn: 'Side step' });
    }, jobId);
    await page.waitForTimeout(1200);
    const later = await charge(jobId);
    check(later.fils === 0 && later.zero, `still 0 after a part is added (${JSON.stringify(later)})`);
    const addButtons = await top('.price-add').count();
    check(addButtons === 2, `«+ Цена» only on the two parts with no price, not on the labour charge (${addButtons})`);
    const zero = (await top('.price-tap-row').allTextContents()).map((x) => x.trim());
    check(zero.length === 1 && /^0[.,]00/.test(zero[0]), `the labour charge shows its 0.00 (${zero.join(' | ')})`);
    await page.screenshot({ path: `${OUT}/02-job-zero-labour.png` });
    await ctx.close();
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
