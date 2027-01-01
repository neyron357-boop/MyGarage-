const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.127 — vouchers (the owner: «должны были магазину 1200, а заплатили 1700… 500 дирхамов наших денег, на следующий заказ не платим»):
 * 1 700 by card over a debt of 1 200 → 500 stay at the shop; the next purchases are paid from them; set off against a debt; by hand.
 * An invented garage.
 *
 * Usage: the dev server, then: BASE_URL=http://localhost:5191/ node e2e/v1127.cjs   WHERE=phone|desk  W=390 H=844  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1127');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

(async () => {
  // (the browser of the package, else the one already on the machine)
  const browser = await (process.env.E2E_BROWSER ? chromium.launch({ channel: process.env.E2E_BROWSER }) : chromium.launch().catch(() => chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })));
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [SCHEME, L]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 300)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (name) => (await wait(450), page.screenshot({ path: `${OUT}/${desk ? 'desk' : ''}${W}-${SCHEME}-${L}-${name}.png` }));
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const seen = (q) => page.locator(q).locator('visible=true').first();
  const sheet = () => page.locator('.mantine-Modal-content').locator('visible=true').last();
  const state = () =>
    page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { loadVouchers } = await import('/src/services/vouchers.ts');
      const { loadOwing } = await import('/src/services/debts.ts');
      const { cashState } = await import('/src/services/money.ts');
      return {
        voucher: (await loadVouchers()).reduce((s, h) => s + h.leftFils, 0),
        owe: (await loadOwing()).owe,
        spent: (await db.expenses.toArray()).reduce((s, e) => s + e.amountFils, 0),
        cash: (await cashState()).expected,
      };
    });
  const is = async (want, what) => {
    let got;
    for (let i = 0; i < 20; i++) {
      got = await state();
      if (Object.entries(want).every(([k, v]) => got[k] === v)) return check(true, what);
      await wait(150);
    }
    check(false, what, { want, got });
  };
  const amount = (v) => sheet().locator('input[inputmode="decimal"]').first().fill(v);
  const entry = async () => {
    await page.goto(`${BASE}#/money?tab=ledger`);
    await press(page.getByRole('button', { name: L === 'ru' ? 'Расход' : 'Expense', exact: true }).locator('visible=true').first());
    await page.locator('[data-entry-save]').waitFor();
    await wait(400);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { setOpeningBalances } = await import('/src/services/ledger.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      await ensureSeed();
      await setOpeningBalances(500_000, 0);
      await db.suppliers.add({ id: 'shop', name: 'Star Spares Trading', createdAt: new Date().toISOString() });
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      await addExpense({ date: dubaiDate(), categoryId: parts, amountFils: 120_000, vatFils: 0, vendor: 'Star Spares Trading', supplierId: 'shop', method: 'credit', note: 'GEARBOX', overLimitComment: 'test' });
    });

    // ——— 1 200 owed, 1 700 given
    await page.goto(`${BASE}#/money?tab=debts&side=owe`);
    await press(page.locator('.debt-card .list-row').locator('visible=true').first());
    await press(seen('[data-pay-supplier]'));
    await page.locator('[data-pay-credit]').waitFor();
    await amount('1700');
    await press(sheet().locator('[data-way="card"]'));
    check((await sheet().locator('[data-over-voucher="50000"]').count()) === 1, 'said before the tap: 500 to a voucher');
    await shot('1-over');
    await press(sheet().locator('[data-pay-credit]'));
    await is({ voucher: 50_000, owe: 0, spent: 120_000, cash: 500_000 }, 'the debt is closed, 500 are ours at the shop');
    await seen('[data-voucher]').waitFor();
    await shot('2-voucher');

    // ——— the next purchase: 300 — nothing to pay
    await entry();
    await amount('300');
    await press(sheet().locator('[data-voucher-chip]'));
    await sheet().locator('[data-voucher-takes="30000"]').waitFor();
    check((await sheet().locator('[data-way="cash"], [data-way-row]').count()) === 0, 'all of it from the voucher: no way is asked');
    await press(sheet().locator('[data-cat-row]'));
    await press(sheet().locator('[data-cat="parts"]'));
    await sheet().locator('[data-voucher-takes]').scrollIntoViewIfNeeded();
    await shot('3-buy-covered');
    await press(sheet().locator('[data-entry-save]'));
    await is({ voucher: 20_000, owe: 0, spent: 150_000, cash: 500_000 }, '300 bought: 200 left, no money moved');
    await shot('4-ledger');

    // ——— 800: 200 from it, 600 in cash
    await entry();
    await amount('800');
    await press(sheet().locator('[data-voucher-chip]'));
    await sheet().locator('[data-voucher-rest="60000"]').waitFor();
    await press(sheet().locator('[data-cat-row]'));
    await press(sheet().locator('[data-cat="parts"]'));
    await sheet().locator('[data-voucher-takes]').scrollIntoViewIfNeeded();
    await shot('5-buy-rest');
    await press(sheet().locator('[data-entry-save]'));
    await is({ voucher: 0, owe: 0, spent: 230_000, cash: 440_000 }, '800 bought: 200 from the voucher, 600 from the cash box');
    await press(page.getByText(L === 'ru' ? 'Отменить' : 'Undo', { exact: true }).last());
    await is({ voucher: 20_000, spent: 150_000, cash: 500_000 }, '«Отменить» — all of it back');

    // ——— a voucher by hand, then a credit set off
    await page.goto(`${BASE}#/money?tab=debts&side=owe`);
    await press(seen('[data-voucher-add]'));
    await page.locator('[data-voucher-save]').waitFor();
    await amount('100');
    await press(sheet().locator('[data-owed-chip="Star Spares Trading"]'));
    await shot('6-by-hand');
    await press(sheet().locator('[data-voucher-save]'));
    await is({ voucher: 30_000 }, 'a voucher by hand: 100 more');
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      await addExpense({ date: dubaiDate(), categoryId: parts, amountFils: 90_000, vatFils: 0, vendor: 'Star Spares Trading', supplierId: 'shop', method: 'credit', note: 'RADIATOR', overLimitComment: 'test' });
    });
    await seen('[data-voucher-use="30000"]').waitFor();
    await shot('7-set-off');
    await press(seen('[data-voucher-use]'));
    await is({ voucher: 0, owe: 60_000 }, 'set off: 900 owed → 600');
    await press(page.locator('.debt-card .list-row').locator('visible=true').first());
    await wait(400);
    await press(page.locator('.debt-card .list-row').locator('visible=true').nth(1));
    await sheet().locator('[data-voucher-drop]').first().waitFor();
    await shot('8-credit');
    await press(sheet().locator('[data-voucher-drop]').first());
    await wait(500);
    check((await state()).owe > 60_000, 'the voucher taken off: owed again');
    await press(sheet().locator('.mantine-Modal-close'));
    await wait(500);
    await press(seen('[data-voucher]'));
    await sheet().locator('[data-voucher-left]').waitFor();
    await sheet().locator('[data-loading]').first().waitFor({ state: 'detached' });
    await shot('9-voucher-sheet');
  } catch (e) {
    errors.push(String(e).slice(0, 700));
    await shot('fail');
  }
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'ALL OK');
  process.exit(errors.length ? 1 : 0);
})();
