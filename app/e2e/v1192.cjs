const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.19.2 — the phone's board as its tabs (the owner's night list of 30/11, п. 9, 11, 12; a phone 390×844 with touch and a PC
 * 1440×900; every name and number is made up):
 * - «Все» without the jobs awaiting their money, «В работе · Ожидание · Оплата» (+ «Заявки», «Запись» while they have cars), a job awaiting its money only under
 *   «Оплата»;
 * - a customer with two jobs or more — a tab of their own, its head with the customer's card one tap away;
 * - a job's state is a button: «В работе» picked for a job that needs a price — the job moves to «В работе» on the board;
 * - a PC's «Все» without the jobs awaiting their money.
 * Screenshots — test-results/v1192/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1192.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1192');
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
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const car = (code, number, make, model, name, phone) => checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone, docLanguage: 'en', complaint: 'Check', arrivedNow: true });
    // a customer with three cars in: one priced (needs a price), one invoiced (to pay), one in work
    const a = await car('A', '81101', 'Toyota', 'Hiace', 'Desert Fleet Test', '050 100 8110');
    const b = await car('A', '81102', 'Nissan', 'Urvan', 'Desert Fleet Test', '050 100 8110');
    const c = await car('A', '81103', 'Toyota', 'Yaris', 'Desert Fleet Test', '050 100 8110');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 0 });
    await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'FULL SERVICE', unitPriceFils: 30000 });
    await approveAll(b.id);
    await quickInvoice(b.id, {});
    await addItem(c.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20000 });
    await approveAll(c.id);
    const lone = await car('B', '81201', 'Kia', 'Rio', 'Single Test', '050 200 8120');
    return { a: a.id, b: b.id, c: c.id, lone: lone.id, customer: a.customerId };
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
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const s = await seed(page);
      const board = async () => {
        await page.goto(BASE + '#/');
        await page.reload();
        await page.waitForTimeout(1500);
      };
      const ids = async () => page.evaluate(() => [...document.querySelectorAll('.screen[data-role="top"] [data-job-id], [data-job-id]')].map((e) => e.getAttribute('data-job-id')));
      const cards = async () => top('[data-job], .job-card, .job-mini').count();
      await board();
      if (phone) {
        const quick = top('[data-board-quick]');
        await quick.waitFor({ timeout: 20000 });
        const tabs = await quick.locator('button').allInnerTexts();
        check(/^Все/.test(tabs[0].trim()) && /В работе/.test(tabs[1]) && tabs.some((x) => /^Оплата/.test(x.trim())), `phone: «Все», then the places (${tabs.map((x) => x.replace(/\s+/g, ' ').trim()).join(' | ')})`);
        check((await quick.locator('[data-quick="all"][data-active="true"]').count()) === 1, 'phone: opens on «Все»');
        const all = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .tab-panel')?.textContent ?? '');
        check(/Hiace/.test(all) && !/Urvan/.test(all), 'phone: the invoiced job is not in «Все»');
        await tap(quick.locator('[data-quick="inwork"]'));
        await page.waitForTimeout(600);
        const work = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .tab-panel')?.textContent ?? '');
        check(/Hiace/.test(work) && !/Urvan/.test(work), 'phone: … nor in «В работе»');
        await shot('01-in-work');
        await tap(quick.locator('[data-quick="pay"]'));
        await page.waitForTimeout(700);
        const pay = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .tab-panel')?.textContent ?? '');
        check(/Urvan/.test(pay) && !/Hiace|Yaris|Rio/.test(pay), 'phone: «Оплата» — the invoiced job only');
        await shot('02-pay');
        // п. 9: the customer's tab
        // v1.30 (#34): «Запись» always among the places; the customers — a row of their own under them, each a person
        check((await quick.locator('[data-quick="booked"]').count()) === 1, 'phone: «Запись» with no car booked');
        check((await quick.locator('[data-quick-customer]').count()) === 0, 'phone: no customer among the places');
        const people = top('[data-board-people]');
        const cust = people.locator(`[data-quick-customer="${s.customer}"]`);
        check((await cust.count()) === 1 && (await cust.locator('.person-avatar').count()) === 1, 'phone: a tab for the customer with three jobs — a person, in their own row');
        check((await people.locator('[data-quick-customer]').count()) === 1, 'phone: none for the customer with one job');
        await shot('02b-customers-row');
        await tap(cust);
        await page.waitForTimeout(700);
        const mine = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .tab-panel')?.textContent ?? '');
        check(/Hiace/.test(mine) && /Urvan/.test(mine) && /Yaris/.test(mine) && !/Rio/.test(mine), 'phone: the customer’s tab — their three jobs');
        check((await top('[data-board-customer]').count()) === 1, 'phone: the customer’s head');
        await shot('03-customer');
        // п. 12: the job's state is a button — «Ожидание» picked, the job is in «Ожидание» on the board
        await page.goto(BASE + `#/orders/${s.a}`);
        await page.reload();
        await top('[data-job-place]').first().waitFor({ timeout: 20000 });
        await tap(top('[data-job-place]').first());
        await page.locator('.mantine-Modal-content').last().waitFor();
        await page.waitForTimeout(500);
        await shot('04-place-sheet');
        await tap(page.locator('.mantine-Modal-content').last().locator('.list-row').filter({ hasText: 'Ожидание' }).first());
        await page.waitForTimeout(800);
        const pill = await top('[data-job-place]').first().innerText();
        check(/Ожидание/.test(pill), `phone: the head says the tab picked (${pill.trim()})`);
        await board();
        await tap(top('[data-board-quick] [data-quick="waiting"]'));
        await page.waitForTimeout(700);
        const waiting = await page.evaluate(() => document.querySelector('.screen[data-role="top"] .tab-panel')?.textContent ?? '');
        check(/Hiace/.test(waiting), 'phone: the job is under «Ожидание» now');
        await shot('05-waiting');
      } else {
        await page.locator('[data-board-steps]').waitFor({ timeout: 20000 });
        const all = await page.locator('[data-board-steps] .dboard-tab').first().innerText();
        const grid = await page.evaluate(() => document.querySelector('.dboard-grid')?.textContent ?? document.body.textContent);
        check(!/Urvan/.test(grid), `pc: «Все» without the job awaiting its money (${all.replace(/\s+/g, ' ')})`);
        await shot('01-all');
      }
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
  console.log('v1.19.2 e2e: all ok');
})();
