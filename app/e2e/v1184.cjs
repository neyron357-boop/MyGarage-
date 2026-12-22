const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.18.4 — the stress audit of 30/11, block Б: lines, prices, the quote (a phone 390×844 with touch and a PC 1440×900; every
 * name and number is made up):
 * - Б1: «BMW X5 HEADLIGHT» is one headlight; «BRAKE PADS X4» — 4, said on the line «×4 · по названию»;
 * - Б2: the quick sheet's prices are said once («Цены — за шт. с VAT»); «+ Цена» typed without VAT shows «= … с VAT за шт.»;
 * - Б8: a frequent work's chip adds its line with «Добавлено: … · Отменить»;
 * - Б4: work about the job's part takes the app's labour charge off — «Оплата труда убрана · Отменить» brings it back; a wash
 *   does not;
 * - Б9: a done line is not pale.
 * Screenshots — test-results/v1184/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1184.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1184');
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
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, ensureLabourLine } = await import('/src/services/estimate.ts');
    const { approveAll, lineDone } = await import('/src/services/flow.ts');
    const car = (code, number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code, number }, make, model, name, phone: '050 777 ' + number.slice(1), docLanguage: 'en', complaint: 'Check', arrivedNow: true });
    const a = await car('B', '81101', 'BMW', 'X5', 'Karim Test');
    const l = await car('C', '81202', 'Toyota', 'Corolla', 'Rana Test');
    const pads = await addItem(l.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 20000 });
    await ensureLabourLine(l.id);
    const d = await car('D', '81303', 'Nissan', 'Altima', 'Fadi Test');
    const work = await addItem(d.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 15000 });
    await approveAll(d.id);
    await lineDone(work.id, true);
    return { a: a.id, l: l.id, pads: pads.id, d: d.id, work: work.id };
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
      const openJob = async (id) => {
        await page.goto(BASE + `#/orders/${id}`);
        await page.reload();
        await top('.list-row, [data-add-line]').first().waitFor({ timeout: 30000 });
        await page.waitForTimeout(500);
      };
      const items = (id) => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).map((i) => ({ id: i.id, t: i.titleEn || i.titleRu, qty: i.qty, byName: i.qtyByName, auto: !!i.autoLabour, kind: i.kind })), id);

      // Б1 + Б2 — the quick sheet
      await openJob(s.a);
      await tap(page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first());
      const field = page.locator('.qa-field input, input.qa-field').first();
      await field.waitFor();
      await field.fill('BMW X5 HEADLIGHT LEFT');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(900);
      await field.fill('BRAKE PADS X4');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(900);
      // the count said by the name's words (both sides) — the app's quantity, with its wand
      await field.fill('TIE ROD END LEFT & RIGHT');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(900);
      await field.fill('ZZ TEST BRACKET -- 100');
      await page.waitForTimeout(400);
      const typed = page.locator('.qa-new [data-typed-price]');
      check((await typed.count()) === 1 && /100.00 = 105.00/.test((await typed.innerText()).replace(/\s+/g, ' ')), `${view} Б2: «-- 100» typed without VAT shows «= 105.00» (${(await typed.count()) ? await typed.innerText() : '—'})`);
      await shot('01-quick');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      const list = await items(s.a);
      const lamp = list.find((x) => x.kind === 'part' && /HEADLIGHT/.test(x.t));
      const pads = list.find((x) => x.kind === 'part' && /BRAKE PADS/.test(x.t));
      check(lamp && lamp.qty === 1, `${view} Б1: «BMW X5 HEADLIGHT LEFT» — 1 (${lamp && lamp.qty})`);
      // the line-items rework (18/12): a count typed with the name (X4, × 2, 3 PCS) is the quantity — out of the name
      check(pads && pads.qty === 4 && !/X4/.test(pads.t), `${view} Б1: «BRAKE PADS X4» — 4, the count out of the name («${pads && pads.t}»)`);
      const rod = list.find((x) => x.kind === 'part' && /TIE ROD/.test(x.t));
      check(rod && rod.qty === 2 && rod.byName === 2, `${view} Б1: «TIE ROD END LEFT & RIGHT» — 2, read off the name`);
      if (page.url().includes('/orders/') === false) await openJob(s.a);
      await page.reload();
      await top('.list-row').first().waitFor({ timeout: 30000 });
      // (the line-items rework, 18/12: the quantity said once — «× 2» with the app's wand; «из названия» — its title)
      const mark = top('[data-qty-by-name="2"]');
      check((await mark.count()) === 1 && /× ?2|2 ×/.test(await mark.innerText()) && /названия/.test(await mark.evaluate((e) => e.closest('.app-set')?.getAttribute('title') ?? '')), `${view} Б1: «× 2» with the wand on the line, «из названия» its title`);
      const padsRow = (await top('.list-row').filter({ hasText: 'BRAKE PADS' }).first().innerText()).replace(/\s+/g, ' ');
      check(/× ?4|4 ×/.test(padsRow) && (padsRow.match(/×/g) || []).length === 1, `${view} Б1: the pads — «× 4» said once (${padsRow.slice(0, 80)})`);
      await shot('02-qty-by-name');

      // Б4 — the labour charge
      await openJob(s.l);
      const before = await items(s.l);
      check(before.some((x) => x.auto), `${view} Б4: the part brought the app's labour charge`);
      await page.evaluate(async (id) => {
        const { addItem } = await import('/src/services/estimate.ts');
        await addItem(id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 3000 });
      }, s.l);
      await page.waitForTimeout(700);
      check((await items(s.l)).some((x) => x.auto), `${view} Б4: a wash does not take it off`);
      await page.evaluate(async (id) => {
        const { addItem } = await import('/src/services/estimate.ts');
        await addItem(id, { kind: 'labor', block: 'A', titleEn: 'FRONT BRAKE PADS REPLACEMENT', unitPriceFils: 8000 });
      }, s.l);
      await page.waitForTimeout(900);
      check(!(await items(s.l)).some((x) => /LABOU?R CHARGE/.test(x.t)), `${view} Б4: work of the pads took the labour charge off`);
      const gone = page.locator('.mantine-Notification-root', { hasText: 'Оплата труда убрана' });
      check((await gone.count()) > 0, `${view} Б4: «Оплата труда убрана · Отменить»`);
      await shot('03-labour-gone');
      await gone.getByRole('button', { name: 'Отменить' }).click();
      await page.waitForTimeout(1200);
      check((await items(s.l)).some((x) => /LABOU?R CHARGE/.test(x.t)), `${view} Б4: «Отменить» brings it back`);

      // Б9 — a done line
      await openJob(s.d);
      const done = top('.list-row').filter({ hasText: 'AC SERVICE' }).first();
      check((await done.getAttribute('data-done')) === null, `${view} Б9: a done line is not pale`);
      await shot('04-done-line');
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
  console.log('v1.18.4 e2e: all ok');
})();
