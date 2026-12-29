const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.69 — the PC audit of 11/12, packages 1, 2 and 4 (demo data only; a PC 1440×900, the «Новый заказ» steps on a phone too):
 * - Н1: «12345» typed and Enter at once (the base has «A 12345» with a job open): no second car, no second job — that car is
 *   taken, the next Enter opens its job; the plate typed whole and Enter at once — its job opens; a new number — a new job;
 * - З2: the chips of frequent work under the lines show no price and add a line without one;
 * - З3: «Отчёт» before «Готово» — «в работе», not «готов»;
 * - Ф1: «Приход / расход» of the cash box — the button says the comment is missing;
 * - Р2: «Шаблоны» (once «Прайс») — no prices, no «Стартовый прайс…», the setup list without «Прайс работ».
 * Screenshots — test-results/v169/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v169.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v169');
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

const count = (page, table) => page.evaluate(async (t) => (await (await import('/src/db/db.ts')).db[t].count()), table);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const view of ['pc', 'phone']) {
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
      await page.goto(BASE + '#/');
      await page.waitForTimeout(800);
      await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
      // «A 12345» (Toyota Camry): a job open on it.
      const camry = await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const v = (await db.vehicles.toArray()).find((x) => x.plate.number === '12345');
        let o = (await db.orders.where('vehicleId').equals(v.id).toArray()).find((x) => !['delivered', 'closed', 'cancelled'].includes(x.stage));
        if (!o) {
          const { createOrder } = await import('/src/services/orders.ts');
          o = await createOrder({ customerId: v.customerId, vehicleId: v.id, complaint: '', arrivedNow: true });
        }
        return { vehicleId: v.id, orderId: o.id, number: o.number };
      });

      // Н1 — Enter right after the number
      const plateNumber = () => top('input[maxlength="6"]').first();
      const plateCode = () => top('input[maxlength="8"]').first();
      const openNew = async () => {
        await page.goto(BASE + '#/orders/new');
        await page.reload();
        await plateNumber().waitFor({ timeout: 20000 });
        await page.waitForTimeout(600);
      };
      await openNew();
      let orders = await count(page, 'orders');
      let cars = await count(page, 'vehicles');
      // A PC: Enter at once; a phone (its Enter only closes the keyboard): «Принять» tapped at once.
      const go = async () => {
        if (phone) await tap(top('.sticky-bar button, [data-sticky] button').last());
        else await plateNumber().press('Enter');
      };
      await plateNumber().fill('12345');
      await go();
      await page.waitForTimeout(1500);
      check((await count(page, 'orders')) === orders && (await count(page, 'vehicles')) === cars, `${view} Н1: «12345» + ${phone ? '«Принять»' : 'Enter'} at once — no new job, no new car`);
      const openActive = top('[data-open-active]');
      check((await openActive.count()) === 1 && (await openActive.innerText()).includes(String(camry.number)), `${view} Н1: «A 12345» taken — «${(await openActive.count()) ? await openActive.innerText() : '—'}»`);
      await shot('01-enter-takes-car');
      if (phone) await tap(openActive);
      else await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(1200);
      check(page.url().includes(`/orders/${camry.orderId}`) && (await count(page, 'orders')) === orders, `${view} Н1: the next Enter opens job №${camry.number}`);
      // The plate typed whole, Enter at once: its open job, no second one.
      await openNew();
      await plateCode().fill('A');
      await plateNumber().fill('12345');
      await go();
      await page.waitForTimeout(1500);
      check(page.url().includes(`/orders/${camry.orderId}`) && (await count(page, 'orders')) === orders, `${view} Н1: «A 12345» + Enter at once — job №${camry.number} opens`);
      // A number the base does not have: a new job, as before.
      await openNew();
      await plateCode().fill('Q');
      await plateNumber().fill(phone ? '61724' : '61723');
      await go();
      await page.waitForTimeout(2000);
      check((await count(page, 'orders')) === orders + 1 && /\/orders\/[^/]+$/.test(page.url()) && !page.url().includes('new'), `${view} Н1: a new number + Enter — a new job`);
      orders += 1;
      cars += 1;

      if (!phone) {
        // З2 — on the new job (nothing on it yet): the chips of frequent work, no price.
        await page.waitForTimeout(1000);
        const chips = page.locator('.quick-chip');
        if ((await chips.count()) > 0) {
          check((await page.locator('.quick-chip .chip-note').count()) === 0, `${view} З2: the chips show no price`);
          await shot('02-chips');
          const before = await count(page, 'items');
          await chips.first().click();
          await page.waitForTimeout(1500);
          const added = await page.evaluate(async () => {
            const { db } = await import('/src/db/db.ts');
            const all = await db.items.toArray();
            return all.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).find((i) => !i.autoLabour && !i.follow);
          });
          check((await count(page, 'items')) > before && (!!added?.histPrice || (!added?.unitPriceFils && !added?.unitGrossFils)), `${view} З2: the chip's line has no price — but a service's own, by the nearest car (v1.73) (${added?.titleEn || added?.titleRu} · ${added?.unitPriceFils ?? 0})`);
        } else check(false, `${view} З2: no chips of frequent work to try`);

        // З3 — «Отчёт» of a job in work, no invoice yet
        const working = await page.evaluate(async () => {
          const { db } = await import('/src/db/db.ts');
          for (const o of await db.orders.toArray()) {
            if (['delivered', 'closed', 'cancelled'].includes(o.stage)) continue;
            const inv = await db.invoices.where('orderId').equals(o.id).count();
            const items = await db.items.where('orderId').equals(o.id).toArray();
            if (!inv && items.some((i) => i.approvalState === 'approved')) return o.id;
          }
          return null;
        });
        if (working) {
          await page.goto(BASE + `#/orders/${working}`);
          await page.waitForTimeout(1800);
          const tile = page.locator('.action-tile', { hasText: 'Отчёт' }).first();
          await tile.click();
          await page.waitForTimeout(1200);
          const text = await sheet().locator('textarea').first().inputValue();
          // In the customer's language (documents are English by default).
          check(/в работе|in progress/.test(text) && !/готов|— done/.test(text), `${view} З3: «Отчёт» before «Готово» — «${text.split('\n')[1]}»`);
          await shot('03-report-working');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
        } else check(false, `${view} З3: no job in work without an invoice`);

        // Р2 — «Шаблоны»: no prices
        await page.goto(BASE + '#/settings?tab=prices');
        await page.waitForTimeout(1500);
        const body = await page.locator('body').innerText();
        check(!/Стартовый прайс|Прайс проверен|Цены в шаблонах/.test(body), `${view} Р2: no «Стартовый прайс…», «Прайс проверен»`);
        check((await page.locator('.list-row .tnum').count()) === 0, `${view} Р2: the templates show no sums`);
        await shot('04-templates');
      }

      // Ф1 — the cash box: the button says what is missing
      await page.goto(BASE + '#/money?tab=cash');
      await page.reload();
      const move = top('button').filter({ hasText: 'Приход / расход' }).first();
      await move.waitFor({ timeout: 20000 });
      await tap(move);
      await sheet().waitFor();
      await page.waitForTimeout(400);
      const mv = sheet().locator('[data-cash-move-save]');
      await tap(sheet().locator('[data-cash-dir="in"]'));
      await tap(sheet().locator('.chip', { hasText: 'Корректировка' }));
      await sheet().locator('input').first().fill('500');
      await page.waitForTimeout(200);
      check(/Напишите комментарий/.test(await mv.innerText()), `${view} Ф1: no comment — «${await mv.innerText()}»`);
      check(/Нужен комментарий/.test(await sheet().innerText()), `${view} Ф1: the field says «Нужен комментарий»`);
      const moves = await count(page, 'cashMovements');
      await tap(mv);
      await page.waitForTimeout(600);
      check((await count(page, 'cashMovements')) === moves, `${view} Ф1: nothing written without a comment`);
      await shot('05-cash-comment');
      await sheet().locator('input').nth(1).fill('test');
      await page.waitForTimeout(200);
      check(/Внести · 500.00 AED/.test(await mv.innerText()), `${view} Ф1: with it — «${await mv.innerText()}»`);
      await ctx.close();
    }
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
