const fs = require('fs');
const { openJobTab } = require('./jobtab.cjs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.9 — the stress audit of 30/11, block И (a phone 390×844 with touch — an iPhone 12's screen; made-up names):
 * - И1: on «Цена» the car's card is one row — the job's first line within the first screen; a tap opens the card;
 * - И5: a figure the app set itself (the quantity off the name) — the one mark «поставило приложение»;
 * - И6: «Жалоба» (on «Машина» since v1.108) and the job's tabs take a touch of 44 pt.
 * Screenshots — test-results/v1189/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1189.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1189');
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
    const shot = (name) => page.screenshot({ path: `${OUT}/phone-${name}.png` });
    await page.goto(BASE + '#/');
    await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    const id = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { syncStage } = await import('/src/services/flow.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'Y', number: '95101' }, make: 'Toyota', model: 'Land Cruiser', name: 'Rami Test', phone: '050 951 0101', docLanguage: 'en', complaint: 'Noise from the front when braking', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS X4', unitPriceFils: 20000 });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 15000 });
      await syncStage(o.id);
      return o.id;
    });
    await page.goto(BASE + `#/orders/${id}`);
    await page.reload();
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await top('.list-row').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);

    // И1
    check((await top('[data-job-head]').count()) === 1 && (await top('.job-car-card').count()) === 0, 'И1: the car is in the head (v1.108) — no card of it over the lines');
    const firstLine = await top('.list-row').first().evaluate((e) => Math.round(e.getBoundingClientRect().top));
    check(firstLine < 330, `И1: the first line at ${firstLine} pt (was 620–650, then 430)`);
    await shot('01-compact');

    // И5
    const mark = top('.app-set[data-app-set="name"]');
    check((await mark.count()) === 1 && /× ?4|4 ×/.test(await mark.innerText()) && /названия/.test((await mark.getAttribute('title')) ?? ''), 'И5: the quantity off the name — the app\'s mark (once, its title says where from)');

    // И6 + И1: the car's own tab
    await openJobTab(page, 'car');
    check((await top('[data-car-tab]').count()) === 1, 'И1: «Машина» — the car and its customer whole');
    const complaint = await top('.job-complaint').first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
    check(complaint >= 44, `И6: «Жалоба» ${complaint} pt`);
    const seg = await page.locator('.scroll-tabs[data-segmented] button').first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
    check(seg >= 40, `И6: the job's tabs ${seg} pt (+ its rim)`);
    const chip = await top('.chip').first().evaluate((e) => Math.round(e.getBoundingClientRect().height)).catch(() => 0);
    check(chip >= 44, `И6: a chip ${chip} pt`);
    await shot('02-open');
    await ctx.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.18.9 e2e: all ok');
})();
