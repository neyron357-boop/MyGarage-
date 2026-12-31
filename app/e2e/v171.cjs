const fs = require('fs');
const path = require('path');
const { launch } = require('./v1671.cjs');

/*
 * v1.71 — the owner: «добавь для компаний новый метод оплаты чеком». A company's job: «Оплата» offers «Чек» (its number in the field,
 * the button «Чеком · …»), the payment is a cheque and no cash moves; a person's job — no «Чек»; «Приход» for a company's car gone on
 * credit — «Оплата долга» with «Чек» among the ways; «Учёт» says «Чек». A phone 390×844 with touch and a PC 1440×900. Every name made up.
 * Shots — test-results/v171/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v171.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v171');
fs.mkdirSync(OUT, { recursive: true });

async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const { leaveOnDebt } = await import('/src/services/flow.ts');
    const job = async (customerId, number, make, aed) => {
      const v = await createVehicle(customerId, { plate: { emirate: 'DXB', code: 'K', number }, make, model: 'Test' });
      const o = await createOrder({ customerId, vehicleId: v.id, complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: aed * 100, vatRateBp: 0 });
      await quickInvoice(o.id);
      return o;
    };
    const fleet = await createCustomer({ name: 'Rami Test', companyName: 'ACME Test Fleet LLC', phone: '+971501110171', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const person = await createCustomer({ name: 'Omar Test', phone: '+971501110172', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const here = await job(fleet.id, '71101', 'Mazda', 420);
    const gone = await job(fleet.id, '71202', 'Kia', 300);
    await leaveOnDebt(gone.id, { amountFils: 30000, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
    const own = await job(person.id, '71303', 'Hyundai', 150);
    return { here: here.id, gone: gone.id, own: own.id };
  });
}

const paymentsOf = (page, orderId) =>
  page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const pays = await db.payments.where('orderId').equals(id).toArray();
    const cash = await db.cashMovements.toArray();
    return { pays: pays.map((p) => ({ method: p.method, amountFils: p.amountFils, reference: p.reference ?? '' })), cash: cash.filter((m) => pays.some((p) => p.id === m.paymentId)).length };
  }, orderId);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await page.goto(BASE + '#/');
      await page.waitForSelector('.nav-bar, .tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      const s = await seed(page);
      const openPay = async (id) => {
        await page.goto(BASE + `#/orders/${id}`);
        await page.reload();
        await top('.list-row').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(500);
        await tap(page.locator('button').filter({ hasText: /^\s*Оплата · / }).last());
        await sheet().waitFor();
        await page.waitForTimeout(600);
      };

      // A company's job: «Чек» among the ways.
      await openPay(s.here);
      const chequeCard = sheet().getByText('Чек', { exact: true });
      check((await chequeCard.count()) === 1, `${view}: a company's job — «Чек» in «Оплата»`);
      await tap(chequeCard);
      await page.waitForTimeout(300);
      const ref = sheet().locator('[data-pay-reference="cheque"]');
      check((await ref.count()) === 1 && /Номер чека/.test(await sheet().innerText()), `${view}: the cheque's number field «Номер чека»`);
      await ref.fill('901290');
      const btn = sheet().locator('[data-pay-save]');
      const label = (await btn.innerText()).replace(/\s+/g, ' ');
      check(/^Чеком · 420/.test(label), `${view}: the button «${label}»`);
      // Five ways in two rows: nothing cut off.
      const cut = await sheet().evaluate((el) => [...el.querySelectorAll('.cells p, .cells .mantine-Text-root')].filter((p) => p.scrollWidth > p.clientWidth + 1).length);
      check(cut === 0, `${view}: no way's name cut (${cut})`);
      await shot('01-job-cheque');
      await tap(btn);
      await page.waitForTimeout(1200);
      const paid = await paymentsOf(page, s.here);
      check(paid.pays.length === 1 && paid.pays[0].method === 'cheque' && paid.pays[0].amountFils === 42000 && paid.pays[0].reference === '901290', `${view}: the job paid by cheque 901290 (${JSON.stringify(paid.pays)})`);
      check(paid.cash === 0, `${view}: no cash moved`);

      // A person's job: no «Чек».
      await openPay(s.own);
      check((await sheet().getByText('Чек', { exact: true }).count()) === 0, `${view}: a person's job — no «Чек»`);
      await shot('02-person-no-cheque');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);

      // «Приход» for the company's car gone on credit: «Оплата долга» — by cheque.
      await page.goto(BASE + '#/money');
      await page.reload();
      await tap(top('button').filter({ hasText: /^\s*Приход\s*$/ }).first());
      await sheet().waitFor();
      await page.waitForTimeout(400);
      // v1.111: the field opens the finder
      await tap(sheet().locator('[data-link-find]'));
      await page.locator('[data-car-finder] input').fill('71202');
      await tap(page.locator('[data-car-finder] [data-link-car]').filter({ hasText: /Kia/ }).first());
      await page.locator('[data-car-finder]').waitFor({ state: 'detached' });
      await page.waitForTimeout(1200);
      check((await sheet().locator('.chip[data-active="true"]', { hasText: 'Оплата долга' }).count()) === 1, `${view}: «Оплата долга» picked for the car gone on credit`);
      await tap(sheet().locator('[data-way-row]'));
      await page.waitForTimeout(400);
      const way = sheet().locator('.chip[data-way="cheque"]');
      check((await way.count()) === 1, `${view}: «Чек» among the ways of the company's debt`);
      await tap(way);
      await page.waitForTimeout(300);
      await shot('03-debt-cheque');
      await tap(sheet().locator('[data-entry-save]'));
      await page.waitForTimeout(1500);
      const debt = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.incomes.toArray()).map((i) => ({ method: i.method, category: i.category, amountFils: i.amountFils })));
      check(debt.length === 1 && debt[0].method === 'cheque' && debt[0].category === 'debt' && debt[0].amountFils === 30000, `${view}: «Оплата долга» by cheque written (${JSON.stringify(debt)})`);
      const gone = await paymentsOf(page, s.gone);
      check(gone.pays.length === 1 && gone.pays[0].method === 'cheque' && gone.cash === 0, `${view}: the job gone on credit paid by cheque, no cash`);

      // «Учёт» says «Чек».
      await page.goto(BASE + '#/money');
      await page.reload();
      await page.waitForTimeout(1500);
      const ledger = await page.locator(phone ? '.screen[data-role="top"]' : 'body').innerText();
      check((ledger.match(/Чек/g) ?? []).length >= 2, `${view}: «Учёт» says «Чек» on both lines`);
      await shot('04-ledger');
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
