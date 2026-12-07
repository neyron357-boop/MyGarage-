const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.56.3 — «Долги» by the work's day, by the invoice's, and where they differ (a phone 390×844 with touch and a PC 1440×900;
 * every name and number is made up): a company on account with a car that came last month and was invoiced this month, and a
 * car of this month. «По работе» — last month; «По инвойсу» — this month; «Разница 1» — that one car with both days.
 * Screenshots — test-results/v1563/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v1563.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1563');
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
    const { db } = await import('/src/db/db.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer } = await import('/src/services/customers.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const sig = new Blob(['sig'], { type: 'image/png' });
    const fleet = await createCustomer({ name: 'Fleet Desk', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'TEST FLEET LLC' });
    const gone = async (number, model, daysAgo) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'L', number }, make: 'Toyota', model, customerId: fleet.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
      const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
      await db.orders.update(o.id, { arrivedAt: at, createdAt: at });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: 20000, vatRateBp: 0 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      await leaveOnDebt(o.id, { amountFils: 20000, dueDate: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), signature: sig });
      return o;
    };
    // The car came 40 days ago (the work then), invoiced today; a car of today.
    await gone('63101', 'Hiace', 40);
    await gone('63102', 'Corolla', 0);
    return fleet.id;
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const thisMonth = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7);
  const lastWork = new Date(Date.now() - 40 * 86_400_000 + 4 * 3_600_000).toISOString().slice(0, 7);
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
      await seed(page);
      await page.goto(`${BASE}#/money?tab=debts`);
      const card = top('.debt-card').filter({ hasText: 'TEST FLEET LLC' });
      await card.first().waitFor();
      await card.first().locator('.list-row').first().click();
      await page.waitForTimeout(500);
      const months = async () => card.first().locator('[data-debt-month]').evaluateAll((els) => els.map((e) => e.getAttribute('data-debt-month')));
      check(JSON.stringify(await months()) === JSON.stringify([lastWork, thisMonth].filter((m, i, a) => a.indexOf(m) === i)), `${view}: by work — ${await months()}`);
      check((await card.first().locator('[data-debt-moved]').count()) === 1, `${view}: the moved car says its invoice day`);
      await shot('1-work');
      await top('[data-debt-view] button, [data-debt-view] [role="tab"]').filter({ hasText: 'По инвойсу' }).first().click();
      await page.waitForTimeout(400);
      check(JSON.stringify(await months()) === JSON.stringify([thisMonth]), `${view}: by invoice — ${await months()}`);
      await shot('2-invoice');
      await top('[data-debt-view] button, [data-debt-view] [role="tab"]').filter({ hasText: 'Разница' }).first().click();
      await page.waitForTimeout(400);
      const list = top('[data-debt-moved-list]');
      check((await list.count()) === 1 && (await list.locator('[data-debt-moved]').count()) === 1, `${view}: «Разница» — one car with both days`);
      check(/Разница\s*1/.test(await top('[data-debt-view]').first().innerText()), `${view}: the tab counts 1`);
      await shot('3-diff');
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(errors.join('\n'));
    process.exit(1);
  }
  console.log('all ok');
})();
