const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.143.2 — a suggestion with a word in brackets tapped in «Добавить»: «КОЛОДКИ ПЕРЕДНИЕ (КОМПЛЕКТ)» came on the job as «КОЛОДКИ
 * ПЕРЕДНИЕ КОМПЛЕКТ)» (the dictionary of parts took the bracket for a typing mistake). An iPhone 12 (390×844, touch) and a PC
 * 1440×900, each: «＋» → «пер» → the suggestion → the name whole in the base and on the job; «передние колодки» finds it too.
 * Every name made up. Screenshots — test-results/v11432/.
 *
 * Usage: start the dev server, then: BASE_URL=http://localhost:5173/ node e2e/v11432.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v11432');
fs.mkdirSync(OUT, { recursive: true });
const NAME = 'КОЛОДКИ ПЕРЕДНИЕ (КОМПЛЕКТ)';

const seed = (page) =>
  page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const c = await createCustomer({ name: 'V11432 Karim', phone: '', preferredChannel: 'whatsapp', docLanguage: 'ru', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'S', number: '43210' }, make: 'Toyota', model: 'Corolla' });
    return (await createOrder({ customerId: c.id, vehicleId: car.id, complaint: 'Brakes', arrivedNow: true })).id;
  });
const padsOf = (page, id) =>
  page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const i = (await db.items.where('orderId').equals(id).toArray()).find((x) => /КОЛОДКИ/.test(x.titleRu ?? ''));
    return i && { ru: i.titleRu, en: i.titleEn, looked: !!i.aiName };
  }, id);

(async () => {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const errors = [];
  const run = async (name, opts) => {
    const check = (ok, what) => {
      console.log(`${ok ? 'ok' : 'FAIL'} ${name}: ${what}`);
      if (!ok) errors.push(`${name}: ${what}`);
    };
    const ctx = await browser.newContext({ locale: 'ru-RU', ...opts });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name} page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${name} console: ${m.text()}`));
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    const job = await seed(page);
    await page.goto(BASE + '#/orders/' + job);
    const plus = page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first();
    await plus.waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await plus.click();
    const sheet = page.locator('.mantine-Modal-content').last();
    const field = sheet.locator('.qa-field input').first();
    const row = sheet.locator('.qa-row:not(.qa-new)', { hasText: NAME }).first();
    await field.fill('передние колодки');
    await row.waitFor({ timeout: 10000 });
    check(true, '«передние колодки» finds it');
    await field.fill('пер');
    await row.waitFor({ timeout: 10000 });
    await row.click();
    // …until the name has been looked at (in the background, after the line is on the job)
    for (let i = 0; i < 40 && !(await padsOf(page, job))?.looked; i++) await page.waitForTimeout(250);
    const got = await padsOf(page, job);
    check(!!got?.looked && got.ru === NAME, `kept whole in the base (${JSON.stringify(got)})`);
    await sheet.locator('.mantine-Modal-close').click();
    await page.waitForTimeout(1200);
    const text = await page.locator('body').innerText();
    check(text.includes(NAME) && !/ПЕРЕДНИЕ КОМПЛЕКТ\)/.test(text), 'shown whole on the job');
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    await ctx.close();
  };
  try {
    await Promise.all([
      run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }),
      run('pc', { viewport: { width: 1440, height: 900 } }),
    ]);
  } catch (e) {
    errors.push(String(e));
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'ALL OK');
  process.exit(errors.length ? 1 : 0);
})();
