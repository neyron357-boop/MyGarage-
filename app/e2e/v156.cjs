const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.56 — the debts audit 05/12, package 1: «Долги» on a PC as a work place (a PC 1440×900 and a phone 390×844 with touch; every
 * name and number is made up):
 * - the PC: the four figures, the debt by age as a bar (a part filters the table), the table of debtors (aging columns, the one
 *   longest past its term first), the panel of the one picked — its months with their terms, invoices with boxes; a month ticked —
 *   «Выбрано», «Оплатить выбранные» — the form: what it pays before it is written («Куда пойдёт», «После оплаты…», «Закроет…»),
 *   written by Enter — one «Оплата долга», «Отменить» takes it back; a promise to pay set and removed; the terms changed with
 *   «Отменить»; «По месяцам» as a grid; whom the garage owes — a table and a panel, a credit paid there, «Отменить»;
 * - the phone: «Долги» are its cards, as before (no table, no panel).
 * Screenshots — test-results/v156/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v156.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v156');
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
    const { leaveOnDebt } = await import('/src/services/flow.ts');
    const { quickInvoice, addExpense } = await import('/src/services/money.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    const sig = new Blob(['sig'], { type: 'image/png' });
    const today = dubaiDate();
    const ago = (n) => shiftDay(today, -n);
    const month = (n) => {
      const d = new Date(`${today.slice(0, 7)}-15T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - n);
      return d.toISOString().slice(0, 7);
    };
    const gone = async (customerId, number, model, day, fils, dueDate) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number }, make: 'Nissan', model, customerId, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: fils, vatRateBp: 0 });
      await quickInvoice(o.id, { day });
      await leaveOnDebt(o.id, { amountFils: fils, dueDate, signature: sig });
      return o;
    };
    // A company on account: two months ago (past its term), last month (past or due), this month.
    const fleet = await createCustomer({ name: 'Desk Fleet', phone: '+971501110156', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'DESK TEST FLEET LLC' });
    await gone(fleet.id, '56101', 'Urvan', `${month(2)}-05`, 40000, `${month(2)}-10`);
    await gone(fleet.id, '56102', 'Patrol', `${month(2)}-12`, 25000, `${month(2)}-17`);
    await gone(fleet.id, '56103', 'Sunny', `${month(1)}-06`, 30000, `${month(1)}-11`);
    // A person: a paper signed to pay ten days ago.
    const rashid = await createCustomer({ name: 'Rashid Desk', phone: '+971502220156', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await gone(rashid.id, '56201', 'Altima', ago(20), 15000, ago(10));
    // Whom the garage owes: a seller of parts on credit.
    const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
    await addExpense({ date: ago(3), categoryId: cat, amountFils: 50000, vatFils: 0, method: 'credit', vendor: 'Desk Spares Trading', owedTo: { kind: 'seller', name: 'Desk Spares Trading' } });
    return { fleet: fleet.id, rashid: rashid.id, months: [month(2), month(1)] };
  });
}

const count = (page, table) => page.evaluate(async (t) => (await (await import('/src/db/db.ts')).db[t].count()), table);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    // ---------------- The PC ----------------
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`pc console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/pc-${name}.png` });
      const ids = await seed(page);

      await page.goto(`${BASE}#/money?tab=debts`);
      const desk = page.locator('[data-debts-desk="owed"]');
      await desk.waitFor();
      await page.waitForTimeout(1200);
      check((await page.locator('.debt-card').count()) === 0, 'pc: no cards — a table');
      check((await page.locator('.money-glance, [data-money-overview]').count()) === 0, 'pc: no figures of «Деньги» over the debts');
      const rows = desk.locator('.dt tbody tr[data-row]');
      check((await rows.count()) === 2, `pc: two debtors in the table (${await rows.count()})`);
      check(/DESK TEST FLEET LLC/.test(await rows.first().innerText()), 'pc: the one longest past its term first');
      check((await desk.locator('[data-age]').count()) === 4, 'pc: the debt by age — four parts');
      const panel = page.locator('[data-debtor-panel]');
      await panel.waitFor();
      check((await panel.getAttribute('data-debtor-panel')) === ids.fleet, 'pc: the first one open in the panel');
      check(/месяцем, до 15-го/.test(await panel.locator('[data-debtor-terms]').innerText()), 'pc: its terms said («месяцем, до 15-го»)');
      const old = panel.locator(`[data-panel-month="${ids.months[0]}"]`);
      check((await old.locator('[data-debt-term="late"]').count()) === 1, 'pc: the month two back — past its term, red');
      check((await panel.locator('[data-invoice]').count()) === 3, 'pc: its three invoices under their months');
      await shot('owed');

      // A bucket of the bar filters the table.
      await desk.locator('[data-age="3"]').click().catch(() => undefined);
      await page.waitForTimeout(300);
      await desk.locator('[data-filter="all"]').click();
      await desk.locator('[data-filter="person"]').click();
      await page.waitForTimeout(300);
      check((await rows.count()) === 1 && /Rashid Desk/.test(await rows.first().innerText()), 'pc: «Частные» — only the person');
      await desk.locator('[data-filter="all"]').click();
      await page.waitForTimeout(300);
      // Search — by phone as it is said.
      await page.keyboard.press('f');
      await page.keyboard.type('050 222');
      await page.waitForTimeout(300);
      check((await rows.count()) === 1 && /Rashid Desk/.test(await rows.first().innerText()), 'pc: F — the search; a phone as it is said finds him');
      await page.locator('[data-debts-search]').fill('');
      await page.waitForTimeout(300);

      // A month ticked → its invoices picked → pay the picked: the plan, Enter, «Отменить».
      await old.locator(`[data-pick-month="${ids.months[0]}"]`).click();
      await page.waitForTimeout(200);
      check(/Выбрано 2 · 650\.00/.test(await panel.locator('.ddesk-p-foot').innerText()), 'pc: a month ticked — «Выбрано 2 · 650.00»');
      await panel.locator('[data-picked-pay]').click();
      const form = panel.locator('[data-debt-pay-form]');
      await form.waitFor();
      await page.waitForTimeout(300);
      const plan = await form.locator('[data-pay-plan]').innerText();
      check(/После оплаты должен 300\.00/.test(plan) && /Закроет/.test(plan), `pc: before it is written — where it goes, what is left, the month it closes`);
      check(/^Переводом · 650\.00 AED$/.test((await form.locator('[data-debt-pay-save]').innerText()).trim()), `pc: a company — by transfer at first («${(await form.locator('[data-debt-pay-save]').innerText()).trim()}»)`);
      await shot('pay');
      const incomes = await count(page, 'incomes');
      await form.locator('input').first().press('Enter');
      await page.waitForTimeout(900);
      check((await count(page, 'incomes')) === incomes + 1, 'pc: Enter writes one «Оплата долга»');
      await page.waitForTimeout(1200);
      check(/300\.00/.test(await panel.locator('.ddesk-p-sum').innerText()), 'pc: the panel says what is left — 300.00');
      const u = page.locator('.mantine-Notification-root', { hasText: '650.00' });
      check((await u.count()) > 0, 'pc: «Отменить» offered');
      await u.getByRole('button', { name: 'Отменить' }).first().click();
      await page.waitForTimeout(900);
      check((await count(page, 'incomes')) === incomes, 'pc: «Отменить» takes the payment back');

      // A promise to pay — set (a day ahead), then removed.
      const promised = await page.evaluate(async (id) => {
        const { setDebtPromise } = await import('/src/services/debtDesk.ts');
        const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
        await setDebtPromise(id, { day: shiftDay(dubaiDate(), 3), note: 'by cheque' });
        return true;
      }, ids.fleet);
      await page.waitForTimeout(700);
      check(promised && (await panel.locator('[data-promise="on"]').count()) === 1, 'pc: a promise to pay shown in the panel');
      check((await desk.locator('[data-filter="promised"]').count()) === 1, 'pc: «Обещали» among the filters');
      await panel.locator('[data-promise-remove]').click();
      await page.waitForTimeout(700);
      check((await panel.locator('[data-promise]').count()) === 0, 'pc: «Убрать» takes the promise away');

      // The terms changed in the panel, with «Отменить».
      await panel.locator('[data-terms-edit]').click();
      await panel.locator('[data-pay-day="20"]').click();
      await page.waitForTimeout(700);
      check(/до 20-го/.test(await panel.locator('[data-debtor-terms]').innerText()), 'pc: the terms changed — «до 20-го»');
      await page.locator('.mantine-Notification-root', { hasText: 'Условия' }).getByRole('button', { name: 'Отменить' }).first().click();
      await page.waitForTimeout(700);
      check(/до 15-го/.test(await panel.locator('[data-debtor-terms]').innerText()), 'pc: «Отменить» — back to the 15th');

      // The grid «клиент × месяц».
      await page.evaluate(() => window.scrollTo(0, 0));
      await desk.locator('[data-debts-view] label').filter({ hasText: 'По месяцам' }).click();
      await page.waitForTimeout(500);
      check((await desk.locator('.ddesk-grid tbody tr').count()) === 2 && (await desk.locator('.ddesk-cell[data-late]').count()) >= 1, 'pc: «По месяцам» — a row a customer, past months red');
      await shot('grid');
      await page.evaluate(() => window.scrollTo(0, 0));
      await desk.locator('[data-debts-view] label').filter({ hasText: 'Таблица' }).click();

      // Whom the garage owes: a table and a panel; a credit paid there, «Отменить».
      await page.locator('.ddesk-side[data-side="owe"]').click();
      const cpanel = page.locator('[data-creditor-panel]');
      await cpanel.waitFor();
      await page.waitForTimeout(500);
      check(/Desk Spares Trading/.test(await page.locator('[data-debts-desk="owe"] .dt').innerText()), 'pc: «Мы должны» — a table');
      await cpanel.locator('[data-pay-supplier]').click();
      const cform = cpanel.locator('[data-credit-pay-form]');
      await cform.waitFor();
      await cform.locator('input').first().fill('200');
      await page.waitForTimeout(200);
      check(/^Наличные · 200\.00 AED$/.test((await cform.locator('[data-pay-credit]').innerText()).trim()), 'pc: «Наличные · 200.00 AED»');
      await shot('owe');
      const paid = await count(page, 'creditPayments');
      await cform.locator('[data-pay-credit]').click();
      await page.waitForTimeout(900);
      await page.waitForTimeout(1200);
      check((await count(page, 'creditPayments')) === paid + 1 && /300\.00/.test(await cpanel.locator('.ddesk-p-sum').innerText()), 'pc: paid — 300.00 left');
      await page.locator('.mantine-Notification-root', { hasText: '200.00' }).getByRole('button', { name: 'Отменить' }).first().click();
      await page.waitForTimeout(900);
      check((await count(page, 'creditPayments')) === paid, 'pc: «Отменить» takes it back');
      await ctx.close();
    }

    // ---------------- The phone: its cards, as before ----------------
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`phone page: ${e.message}`));
      await seed(page);
      await page.goto(`${BASE}#/money?tab=debts`);
      const top = page.locator('.screen[data-role="top"]');
      await top.locator('.debt-card').first().waitFor();
      check((await top.locator('[data-debts-desk]').count()) === 0 && (await top.locator('.debt-card').count()) === 2, 'phone: the cards, no table');
      await page.screenshot({ path: `${OUT}/phone-debts.png` });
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
  console.log('v156: all ok');
})();
