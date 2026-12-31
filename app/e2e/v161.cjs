const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.61 — a debt given back, the receiver's signature (the owner: «мне надо заплатить кому-то за долги… физическому лицу…
 * зафиксировать подтверждение — подпись… если до этого не было указано в системе, а долг есть фактически, то прямо из
 * расходов указать категорию «Долги» и там же заплатить… подпись не обязательно»). A phone 390×844 with touch, every name
 * made up:
 * - 1 000 AED owed to «Ahmed Test» (on credit, «Мы должны»);
 * - «Учёт → Расход», 1 200, «Долги»: no «В кредит», «Кому отдаём» with Ahmed first and his sum; picked — «Мы должны · 1,000.00
 *   · сверх долга 200.00»; «Подпись получателя» opens the pad, signed; «Отдать долг · 1,200.00» — his credit paid off
 *   (1 000, signed), 200 an expense of «Долги» to him (signed); «Отменить» in the toast;
 * - «Долги» to a new «Rashid Test» 300 without a signature: its sheet — «Кому отдаём», «Без подписи · Подписать» → signed;
 * - «Мы должны»: a pay sheet has «Подпись получателя» (closed until tapped).
 * Shots — test-results/v161/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v161.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v161');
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

/** A signature drawn on the pad of the sheet on top (a mouse — the pad takes pointer events). */
async function sign(page, sheet) {
  const box = await sheet.locator('.sig-pad canvas').boundingBox();
  const x = box.x + 30;
  const y = box.y + box.height * 0.6;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(x + i * 14, y - Math.sin(i / 2) * 22, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(150);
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
    const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    const db = (fn, arg) =>
      page.evaluate(
        async ([src, a]) => {
          const { db } = await import('/src/db/db.ts');
          return new Function('db', 'a', `return (${src})(db, a)`)(db, a);
        },
        [fn.toString(), arg],
      );
    const gone = async () => {
      await sheet()
        .waitFor({ state: 'detached', timeout: 10000 })
        .catch(() => undefined);
      await page.waitForTimeout(500);
    };
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);

    // 0. 1 000 AED owed to Ahmed Test.
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const parts = await db.expenseCategories.where('code').equals('parts').first();
      await addExpense({ date: '2026-12-01', categoryId: parts.id, amountFils: 100000, vatFils: 0, vendor: 'Tyre Shop Test', method: 'credit', owedTo: { kind: 'new', name: 'Ahmed Test', phone: '050 999 1122' } });
    });
    const debtsCat = await db((d) => d.expenseCategories.where('code').equals('debts').first());
    check(debtsCat && debtsCat.id === 'cat:debts' && debtsCat.nameRu === 'Долги', `«Долги» seeded: ${JSON.stringify(debtsCat)}`);

    // 1. «Учёт → Расход», 1 200, «Долги».
    await page.goto(BASE + '#/money?tab=book');
    const out = top('.mantine-Button-root').filter({ hasText: /^Расход$/ });
    await out.first().waitFor({ timeout: 20000 });
    await out.first().tap();
    await sheet().locator('[data-entry-save]').waitFor();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Сумма' }).fill('1200');
    await sheet().locator('[data-cat-row]').tap();
    await sheet().locator('[data-cat="debts"]').tap();
    await page.waitForTimeout(300);
    check((await sheet().locator('[data-debt-out]').count()) === 1, 'the debt block is shown');
    check((await sheet().locator('[data-expense-vat]').count()) === 0, 'no VAT row for a debt');
    const ways = await sheet().locator('[data-purse], .purse-picker button, [role="radio"]').allInnerTexts();
    check(!ways.some((w) => /В кредит/.test(w)), `no «В кредит» among the ways: ${ways.join(' | ')}`);
    check(/Кому отдаём/.test(await sheet().locator('[data-owed-field]').innerText()), '«Кому отдаём»');
    const chip = sheet().locator('[data-owed-chip="Ahmed Test"]');
    check(/1,000\.00/.test(await chip.innerText()), `Ahmed's chip with his sum: «${(await chip.innerText()).replace(/\s+/g, ' ')}»`);
    await sheet().locator('[data-entry-save]').tap();
    await page.waitForTimeout(200);
    check(/кому отдаёте/.test(await sheet().locator('[data-entry-missing]').innerText().catch(() => '')), 'nobody picked — says «Укажите, кому отдаёте»');
    await chip.tap();
    await page.waitForTimeout(400);
    const known = await sheet().locator('[data-debt-known]').innerText();
    check(/Мы должны · 1,000\.00/.test(known) && /сверх долга 200\.00/.test(known), `what the app keeps: «${known.replace(/\s+/g, ' ')}»`);
    check((await sheet().locator('[data-paid-sign="closed"]').count()) === 1, 'the signature is closed until tapped');
    await shot('01-debt-picked');
    await sheet().locator('[data-paid-sign-open]').tap();
    await page.waitForTimeout(900);
    await sheet().locator('.sig-pad canvas').scrollIntoViewIfNeeded();
    await sign(page, sheet());
    await shot('02-signed');
    const save = sheet().locator('[data-entry-save]');
    check(/Отдать долг · 1,200\.00/.test(await save.innerText()), `the button: «${(await save.innerText()).trim()}»`);
    await save.tap();
    await gone();
    check((await page.locator('.mantine-Notification-root').filter({ hasText: 'Долг отдан' }).count()) === 1, 'the toast «Долг отдан … · Ahmed Test» with «Отменить»');
    await shot('03-toast');
    const after = await db(async (d) => {
      const pays = await d.creditPayments.toArray();
      const debts = await d.expenses.where('categoryId').equals('cat:debts').toArray();
      const sigs = await d.media.filter((m) => m.slot === 'signature').toArray();
      return { pays: pays.map((p) => [p.amountFils, p.method]), debts: debts.map((e) => [e.amountFils, !!e.lenderId]), sigs: sigs.map((m) => m.ownerType).sort() };
    });
    check(JSON.stringify(after.pays) === '[[100000,"cash"]]', `his credit paid: ${JSON.stringify(after.pays)}`);
    check(JSON.stringify(after.debts) === '[[20000,true]]', `200 over it — «Долги» to him: ${JSON.stringify(after.debts)}`);
    check(JSON.stringify(after.sigs) === '["credit","expense"]', `signed under both: ${JSON.stringify(after.sigs)}`);

    // 2. A debt nobody wrote down, unsigned; signed later from its sheet.
    await out.first().tap();
    await sheet().locator('[data-entry-save]').waitFor();
    await page.waitForTimeout(400);
    await sheet().getByRole('textbox', { name: 'Сумма' }).fill('300');
    await sheet().locator('[data-cat-row]').tap();
    await sheet().locator('[data-cat="debts"]').tap();
    await sheet().locator('[data-owed-find]').tap();
    await page.waitForTimeout(500);
    await sheet().getByRole('textbox', { name: 'Кому отдаём: Имя' }).fill('Rashid Test');
    await sheet().locator('[data-owed-add]').tap();
    await page.waitForTimeout(500);
    check((await sheet().locator('[data-debt-known]').count()) === 0, 'a new person — nothing kept owed to him');
    await sheet().locator('[data-entry-save]').tap();
    await gone();
    const rashid = await db(async (d) => {
      const l = (await d.lenders.toArray()).find((x) => x.name === 'Rashid Test');
      const e = (await d.expenses.where('categoryId').equals('cat:debts').toArray()).find((x) => x.lenderId === l?.id);
      return e && { id: e.id, amountFils: e.amountFils };
    });
    check(rashid && rashid.amountFils === 30000, `«Долги» 300 to Rashid Test: ${JSON.stringify(rashid)}`);

    await page.goto(BASE + '#/money?tab=expenses');
    const row = top('.list-row').filter({ hasText: 'Rashid Test' }).first();
    await row.waitFor({ timeout: 15000 });
    check(/Долги/.test(await row.innerText()), `the expenses' row names the category and him: «${(await row.innerText()).replace(/\s+/g, ' ')}»`);
    await row.tap();
    await sheet().locator('[data-paid-unsigned]').waitFor({ timeout: 10000 });
    check(/Кому отдаём/.test(await sheet().innerText()), 'its sheet: «Кому отдаём»');
    await shot('04-entry-unsigned');
    await sheet().locator('[data-paid-sign-now]').tap();
    await page.locator('[data-paid-sign-sheet]').waitFor();
    await page.waitForTimeout(400);
    await sign(page, sheet());
    await sheet().locator('[data-paid-sign-save]').tap();
    await page.locator('[data-paid-sign-sheet]').waitFor({ state: 'detached', timeout: 10000 });
    await sheet().locator('[data-paid-signed]').waitFor({ timeout: 10000 });
    check(/Подписано · Rashid Test/.test(await sheet().locator('[data-paid-signed]').innerText()), 'signed later: «Подписано · Rashid Test · …»');
    await shot('05-entry-signed');
    await page.keyboard.press('Escape');
    await gone();

    // 3. «Мы должны»: the pay sheet has the signature (closed). A new credit to pay.
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const parts = await db.expenseCategories.where('code').equals('parts').first();
      await addExpense({ date: '2026-12-02', categoryId: parts.id, amountFils: 50000, vatFils: 0, method: 'credit', owedTo: { kind: 'new', name: 'Salem Test' } });
    });
    await page.goto(BASE + '#/money?tab=debts&side=owe');
    const card = top('[data-pay-supplier]').first();
    await card.waitFor({ timeout: 15000 }).catch(async () => {
      // the card folded: open it first
      await top('.list-row').filter({ hasText: 'Salem Test' }).first().tap();
    });
    await top('[data-pay-supplier]').first().tap();
    await sheet().locator('[data-pay-credit]').waitFor();
    await page.waitForTimeout(400);
    check((await sheet().locator('[data-paid-sign="closed"]').count()) === 1, '«Мы должны» pay sheet: «Подпись получателя», closed');
    await sheet().locator('[data-paid-sign-open]').tap();
    await page.waitForTimeout(400);
    check(/Подпись · Salem Test/.test(await sheet().locator('[data-paid-sign="open"]').innerText()), 'the pad says whose');
    await shot('06-creditor-pay-sign');

    // 4. A PC 1440×900: the same sheet — «Долги», whom, the signature.
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    desk.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await desk.goto(BASE + '#/money?tab=book');
    const outPc = desk.locator('.mantine-Button-root').filter({ hasText: /^Расход$/ }).first();
    await outPc.waitFor({ timeout: 20000 });
    await outPc.click();
    const pcSheet = desk.locator('.mantine-Modal-content').last();
    await pcSheet.locator('[data-entry-save]').waitFor();
    await pcSheet.getByRole('textbox', { name: 'Сумма' }).fill('250');
    await pcSheet.locator('[data-cat-row]').click();
    await pcSheet.locator('[data-cat="debts"]').click();
    await desk.waitForTimeout(400);
    await pcSheet.locator('[data-paid-sign-open]').click();
    await desk.waitForTimeout(400);
    check((await pcSheet.locator('[data-debt-out] .sig-pad').count()) === 1, 'PC: the pad in the sheet');
    await desk.screenshot({ path: `${OUT}/07-pc-debt.png` });
    await pc.close();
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
