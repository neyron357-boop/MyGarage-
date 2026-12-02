const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.26.1 — the owner's notes, ZIP 02/12 11:10. Every name and number made up:
 * - #32 «иногда ИИ неправильно узнаёт поставщика, нужно возможность, чтобы я мог менять потом вручную»: an expense off a
 *   receipt under a misread supplier (added with it, the paper's TRN in his notes); its sheet — «Поставщик» with the chips,
 *   «Найти» → the right one: the sheet's title names him, «Отменить» in the toast; the TRN went to him, the misread one off
 *   the lists; «Отменить» puts it back;
 * - #33 «тексты выпирают наружу из капсулы»: «Платежи» of a company with a long name — the chip's text inside its capsule.
 * A phone 390×844 with touch and a PC 1440×900. Shots — test-results/v1261/.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1261.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1261');
fs.mkdirSync(OUT, { recursive: true });

const WRONG = 'EXAMPL SPAIRS PARTZ';
const RIGHT = 'Right Example Spares LLC';
const LONG = 'LONGNAME INTERNATIONAL GENERAL CONTRACTING LLC';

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
  return page.evaluate(
    async ({ WRONG, RIGHT, LONG }) => {
      const { db, uid } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { loadDebtors } = await import('/src/services/debts.ts');
      const right = uid();
      await db.suppliers.add({ id: right, name: RIGHT, createdAt: '2026-01-05T08:00:00.000Z' });
      const wrong = uid();
      await db.suppliers.add({ id: wrong, name: WRONG, notes: 'TRN 100111222333003', createdAt: new Date().toISOString() });
      const cat = (await db.expenseCategories.where('code').equals('parts').first()).id;
      const e = await addExpense({ date: new Date().toISOString().slice(0, 10), categoryId: cat, amountFils: 103_501, vatFils: 4_929, method: 'card', vendor: WRONG, supplierId: wrong, scanned: true, lines: [{ name: 'VALVE EXHAUST', qty: 6 }] });
      // A company owing money, its name long.
      const d = (await loadDebtors())[0];
      const customerId = d?.customer?.id ?? d?.customerId ?? d?.key;
      if (customerId) await db.customers.update(customerId, { type: 'company', companyName: LONG });
      return { right, wrong, expense: e.id, customerId };
    },
    { WRONG, RIGHT, LONG },
  );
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
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|ERR_CONNECTION/.test(m.text()) && errors.push(`${view} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${view}-${name}.png` });
      const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
      const sheet = () => page.locator('.mantine-Modal-content').last();
      const tap = (loc) => (phone ? loc.tap() : loc.click());
      const ids = await seed(page);
      const sup = (id) => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.suppliers.get(id)), id);
      const exp = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.expenses.get(id)), ids.expense);

      // #32 — the expense's sheet.
      await page.goto(BASE + '#/money?tab=expenses');
      await page.reload();
      await page.waitForTimeout(1200);
      await tap(top('.list-row').filter({ hasText: WRONG }).first());
      await sheet().waitFor();
      await page.waitForTimeout(600);
      const seller = sheet().locator('[data-expense-seller]');
      check((await seller.count()) === 1, `${view} #32: «Поставщик» is in the expense's sheet`);
      check((await seller.locator('.chip.chip-supplier[data-active="true"]').getAttribute('data-supplier')) === ids.wrong, `${view} #32: the misread supplier is lit`);
      await seller.scrollIntoViewIfNeeded();
      await shot('32-sheet-before');
      await tap(seller.locator('.chip-find'));
      const search = page.getByPlaceholder('Имя, марка, что продают');
      await search.waitFor();
      await search.fill('Right Example');
      const picker = sheet();
      await page.waitForTimeout(300);
      await tap(picker.locator('.list-row').filter({ hasText: RIGHT }).first());
      await page.waitForTimeout(800);
      let e = await exp();
      check(e.supplierId === ids.right && e.vendor === RIGHT, `${view} #32: the expense is the right supplier's, his name as the seller`);
      check((await sheet().locator('.mantine-Modal-title').innerText()).includes(RIGHT), `${view} #32: the sheet's title names him`);
      check((await sup(ids.right)).notes === 'TRN 100111222333003', `${view} #32: the paper's TRN went to him`);
      check(!!(await sup(ids.wrong)).archivedAt, `${view} #32: the misread one is off the lists`);
      const toast = page.locator('.mantine-Notification-root').filter({ hasText: RIGHT }).last();
      check((await toast.count()) === 1, `${view} #32: the toast says it, with «Отменить»`);
      await shot('32-sheet-after');
      await tap(toast.getByRole('button', { name: 'Отменить' }));
      await page.waitForTimeout(800);
      e = await exp();
      check(e.supplierId === ids.wrong && e.vendor === WRONG, `${view} #32: «Отменить» — the expense is as it was`);
      check(!(await sup(ids.wrong)).archivedAt && (await sup(ids.wrong)).notes === 'TRN 100111222333003' && !(await sup(ids.right)).notes, `${view} #32: «Отменить» — the suppliers as they were`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);

      // #33 — «Платежи» of a company with a long name.
      if (ids.customerId) {
        await page.goto(BASE + `#/money/payments?who=${encodeURIComponent(ids.customerId)}`);
        await page.waitForTimeout(1500);
        const chip = top(`[data-pays-who="${ids.customerId}"]`).first();
        await chip.waitFor();
        const fit = await chip.evaluate((b) => {
          const r = b.getBoundingClientRect();
          const n = b.querySelector('.chip-name');
          const nr = n ? n.getBoundingClientRect() : r;
          return { inside: nr.right <= r.right + 0.5 && nr.left >= r.left - 0.5, cut: !!n && n.scrollWidth > n.clientWidth, width: Math.round(r.width) };
        });
        check(fit.inside, `${view} #33: the name stays inside its capsule (${fit.width}px${fit.cut ? ', cut with …' : ', whole'})`);
        await shot('33-payments');
      } else check(false, `${view} #33: no customer owing in the demo`);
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
