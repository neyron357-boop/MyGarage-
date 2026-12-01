const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.6 — the stress audit of 30/11, block А: check-in (a phone 390×844 with touch and a PC 1440×900; every name, plate and
 * number is made up):
 * - А6: the empty plate's sample is pale;
 * - А3: the usual emirate not picked by a finger — ringed orange; a tap — not;
 * - А2: «45678» typed into «Код» goes to the number;
 * - А1: a known car's number typed without its code — the main button takes that car («Toyota Camry · …»), «Новая машина»
 *   second; «Уже в работе: №…» on a line of its own;
 * - А4: the phone of a customer of the base with another name — «Этот номер — …», «Это …» / «Другой клиент».
 * Screenshots — test-results/v1186/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1186.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1186');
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

async function seed(page) {
  await page.goto(BASE + '#/');
  await page.waitForTimeout(800);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '61616' }, make: 'Toyota', model: 'Camry', name: 'Yusuf Test', phone: '050 616 1616', docLanguage: 'en', complaint: 'Check', arrivedNow: true });
  });
}

(async () => {
  const browser = await launch();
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
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await seed(page);
      const fresh = async () => {
        await page.goto(BASE + '#/orders/new');
        await page.reload();
        await page.locator('input[aria-label="Номер"]').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(500);
      };

      // А6 + А3 + А2
      await fresh();
      const sample = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.plate.xl[aria-hidden]')).opacity));
      check(sample <= 0.15, `${view} А6: the empty plate's sample is pale (${sample})`);
      check((await page.locator('[role="radiogroup"] .chip[data-active="true"][data-unsure]').count()) === 1, `${view} А3: the usual emirate, not picked — ringed`);
      await shot('01-new');
      await page.locator('input[aria-label="Код"]').first().fill('45678');
      await page.waitForTimeout(300);
      check((await page.locator('input[aria-label="Номер"]').first().inputValue()) === '45678' && (await page.locator('input[aria-label="Код"]').first().inputValue()) === '', `${view} А2: «45678» typed into «Код» — the number`);
      await tap(page.locator('[role="radiogroup"] .chip[data-active="true"]').first());
      await page.waitForTimeout(200);
      check((await page.locator('[role="radiogroup"] .chip[data-unsure]').count()) === 0, `${view} А3: picked by a finger — no ring`);

      // А1
      await fresh();
      await page.locator('input[aria-label="Номер"]').first().fill('61616');
      await page.waitForTimeout(1200);
      const take = page.locator('[data-take-known]');
      check((await take.count()) === 1 && /Camry · A 61616/.test(await take.innerText()), `${view} А1: the main button takes the car («${(await take.count()) ? (await take.innerText()).replace(/\s+/g, ' ') : '—'}»)`);
      check((await page.locator('[data-new-car]').count()) === 1, `${view} А1: «Новая машина» — the second`);
      check((await page.locator('[data-in-work]').count()) >= 1, `${view} А1: «Уже в работе: №…» on its own line`);
      await shot('02-known-number');

      // А4
      await fresh();
      await page.locator('input[aria-label="Номер"]').first().fill('62626');
      await page.locator('input[aria-label="Телефон"]').first().fill('050 616 1616');
      await page.locator('input[aria-label="Имя"]').first().fill('Somebody Else');
      await page.waitForTimeout(1200);
      const owner = page.locator('[data-phone-owner]');
      check((await owner.count()) === 1 && /Yusuf Test/.test(await owner.innerText()), `${view} А4: «Этот номер — Yusuf Test»`);
      await shot('03-phone-owner');
      await tap(owner.locator('[data-other-customer]'));
      await page.waitForTimeout(300);
      check((await page.locator('[data-new-customer]').count()) === 1, `${view} А4: «Другой клиент» — a new customer for the job`);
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
  console.log('v1.18.6 e2e: all ok');
})();
