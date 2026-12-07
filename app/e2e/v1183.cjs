const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.3 — the stress audit of 30/11, block Д: money (a phone 390×844 with touch and a PC 1440×900; every name and number is
 * made up):
 * - Д3: «1,250» in a sum is 1 250 AED, «12.3456» turns the field red;
 * - Д5: no category picked by itself — «Записать» says what is missing;
 * - Д6: a supplier's category — «Итого с VAT · в т. ч. VAT …», off by a tap;
 * - Д11 / Ж1: a sheet with a sum typed asks before it closes (Escape, a tap beside it);
 * - Д12: «Приход / расход» of the cash box — nothing picked, «Внести · 500.00 AED», «Отменить»;
 * - Д4: «Мы должны» — no sum by itself, «Наличные · …» on the button, the sheet closes, «Отменить».
 * Screenshots — test-results/v1183/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1183.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1183');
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
    const { db } = await import('/src/db/db.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
    await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: cat, amountFils: 80000, vatFils: 0, method: 'credit', vendor: 'Made Up Spares', owedTo: { kind: 'seller', name: 'Made Up Spares' } });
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
    for (const view of ['phone', 'pc']) {
      const phone = view === 'phone';
      const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
      await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${view} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      await seed(page);

      // Д3, Д5, Д6 — a new expense
      await page.goto(BASE + '#/money');
      await page.reload();
      await tap(top('button').filter({ hasText: /^\s*Расход\s*$/ }).first());
      await sheet().waitFor();
      await page.waitForTimeout(500);
      const amount = sheet().locator('.money-big input');
      await amount.fill('12.3456');
      await page.waitForTimeout(200);
      check((await sheet().locator('[data-money-bad="true"]').count()) === 1, `${view} Д3: «12.3456» — the field says it is not an amount`);
      await amount.fill('1,250');
      await page.waitForTimeout(200);
      await tap(sheet().locator('[data-entry-save]'));
      await page.waitForTimeout(400);
      const missing = sheet().locator('[data-entry-missing]');
      check((await missing.count()) === 1 && /категор/i.test(await missing.innerText()), `${view} Д5: no category by itself — «${(await missing.count()) ? await missing.innerText() : '—'}»`);
      await tap(sheet().locator('.chip', { hasText: 'Запчасти' }).first());
      await page.waitForTimeout(300);
      const vat = sheet().locator('[data-vat-auto]');
      check((await vat.count()) === 1 && /59.52/.test(await vat.innerText()), `${view} Д3+Д6: «1,250» is 1,250.00 with VAT 59.52 inside (${(await vat.count()) ? await vat.innerText() : '—'})`);
      await shot('01-expense-vat');
      // Д11: Escape with a sum typed asks first
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const ask = page.locator('.mantine-Modal-content', { hasText: 'Закрыть без сохранения?' });
      check((await ask.count()) === 1, `${view} Д11: Escape asks «Закрыть без сохранения?»`);
      await shot('02-keep-typed');
      await tap(ask.getByRole('button', { name: /^Закрыть$/ }));
      await page.waitForTimeout(600);
      check((await page.locator('.mantine-Modal-content').count()) === 0, `${view} Д11: «Закрыть» closes both`);
      if (!phone) {
        await tap(top('button').filter({ hasText: /^\s*Расход\s*$/ }).first());
        await sheet().waitFor();
        await sheet().locator('.money-big input').fill('45');
        await page.mouse.click(20, 450);
        await page.waitForTimeout(500);
        const kept = page.locator('.mantine-Modal-content .money-big input');
        check((await kept.count()) === 1 && /^45/.test(await kept.inputValue()), `${view} Ж1: a click beside the window keeps it and the sum`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        const a2 = page.locator('.mantine-Modal-content', { hasText: 'Закрыть без сохранения?' });
        if (await a2.count()) await a2.getByRole('button', { name: /^Закрыть$/ }).click();
        await page.waitForTimeout(500);
      }

      // Д12 — the cash box
      await page.goto(BASE + '#/money?tab=cash');
      await page.reload();
      const move = top('button').filter({ hasText: 'Приход / расход' }).first();
      await move.waitFor({ timeout: 20000 });
      await tap(move);
      await sheet().waitFor();
      await page.waitForTimeout(400);
      const mv = sheet().locator('[data-cash-move-save]');
      check(/Внести или изъять/.test(await mv.innerText()), `${view} Д12: nothing picked — «${await mv.innerText()}»`);
      await tap(sheet().locator('[data-cash-dir="in"]'));
      await tap(sheet().locator('.chip', { hasText: 'Корректировка' }));
      await sheet().locator('input').first().fill('500');
      await sheet().locator('input').nth(1).fill('test');
      await page.waitForTimeout(200);
      check(/Внести · 500.00 AED/.test(await mv.innerText()), `${view} Д12: «${await mv.innerText()}»`);
      const moves = await count(page, 'cashMovements');
      await tap(mv);
      await page.waitForTimeout(800);
      const undo = page.locator('.mantine-Notification-root', { hasText: 'Внести · 500.00' });
      check((await undo.count()) > 0, `${view} Д12: «Внести · 500.00 AED · Отменить»`);
      await shot('03-cash-move');
      await undo.getByRole('button', { name: 'Отменить' }).click();
      await page.waitForTimeout(800);
      check((await count(page, 'cashMovements')) === moves, `${view} Д12: «Отменить» takes it back`);

      // Д4 — what the garage owes
      await page.goto(BASE + '#/money?tab=debts&side=owe');
      await page.reload();
      // A phone — the creditor's card and its sheet; a PC (v1.56) — the table, the panel, the form in it.
      const card = phone ? top('.debt-card').filter({ hasText: 'Made Up Spares' }) : page.locator('[data-debts-desk="owe"] .dt tbody tr[data-row]').filter({ hasText: 'Made Up Spares' });
      await page.waitForTimeout(2500);
      await card.waitFor({ timeout: 20000 });
      await tap(card.locator(phone ? '.list-row' : 'td').first());
      await page.waitForTimeout(500);
      const box = phone ? sheet : () => page.locator('[data-credit-pay-form]');
      await tap((phone ? card : page.locator('[data-creditor-panel]')).locator('[data-pay-supplier]'));
      await box().waitFor();
      await page.waitForTimeout(500);
      const pay = box().locator('[data-pay-credit]');
      check(!/\d/.test(await box().locator('input').first().inputValue()), `${view} Д4: no sum typed in by itself`);
      await box().locator('input').first().fill('300');
      await page.waitForTimeout(200);
      check(/^Наличные · 300.00 AED$/.test((await pay.innerText()).trim()), `${view} Д4: «${(await pay.innerText()).trim()}»`);
      await shot('04-owe-pay');
      const paid = await count(page, 'creditPayments');
      await tap(pay);
      await page.waitForTimeout(900);
      check((await page.locator(phone ? '.mantine-Modal-content' : '[data-credit-pay-form]').count()) === 0, `${view} Д4: the sheet closes`);
      const u = page.locator('.mantine-Notification-root', { hasText: '300.00' });
      check((await u.count()) > 0 && (await count(page, 'creditPayments')) === paid + 1, `${view} Д4: paid, «Отменить» offered`);
      await u.getByRole('button', { name: 'Отменить' }).first().click();
      await page.waitForTimeout(900);
      check((await count(page, 'creditPayments')) === paid, `${view} Д4: «Отменить» takes the payment back`);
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
  console.log('v1.18.3 e2e: all ok');
})();
