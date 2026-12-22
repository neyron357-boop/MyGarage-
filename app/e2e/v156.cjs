const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.56 — the job's groups are its parts (the owner 07/12: «не варианты, а разделённые работы одного заказа… дополнения… номер
 * инвойса один… в одном файле… с общей суммой»). Every name made up. An iPhone 12 (390×844, touch), light and dark:
 * - a job with lines agreed; «＋» — «Дополнение» opened; a line added there counts at once: the job's total grows, the sum of each
 *   group above «Итого по заказу»; no «Выбрать · сумма» on its tab;
 * - the group's sheet: «Дополнения · Варианты на выбор», «Входит в итог»;
 * - «Готово» — one invoice: both sections in its PDF (pdf.js reads the text), the total of both;
 * - a PC 1440×900: the same tabs and sums.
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

async function makeJob(page) {
  return page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, ensureLabourLine, sendVersion } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(30000 + Math.floor(Math.random() * 60000)) }, make: 'Toyota', model: 'Camry', name: 'Parts Test', phone: '050 765 4321', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS LEFT & RIGHT', unitPriceFils: 22000, qty: 2 });
    await ensureLabourLine(o.id);
    const { db } = await import('/src/db/db.ts');
    for (const i of await db.items.where('orderId').equals(o.id).toArray()) if (!(i.unitPriceFils > 0)) await (await import('/src/services/estimate.ts')).updateItem(i.id, { unitPriceFils: 15000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    await approveAll(o.id);
    return o.id;
  });
}

async function state(page, id) {
  return page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    const g = await import('/src/domain/lineGroups.ts');
    const { liveLines } = await import('/src/domain/flow.ts');
    const { itemAmounts } = await import('/src/domain/items.ts');
    const order = await db.orders.get(id);
    const items = await db.items.where('orderId').equals(id).toArray();
    return {
      are: order.groupsAre,
      groups: g.groupsOf(order).map((x) => ({ id: x.id, gross: g.groupGross(order, items, x.id) })),
      jobGross: liveLines(items).reduce((s, i) => s + itemAmounts(i).gross, 0),
    };
  }, id);
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: scheme });
      await ctx.addInitScript((s) => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.scheme', s);
      }, scheme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${scheme}-${name}.png` });
      const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
      const settle = (ms) => page.waitForTimeout(ms);
      await page.goto(BASE + '#/');
      await settle(1200);
      const id = await makeJob(page);
      await page.goto(BASE + `#/orders/${id}`);
      await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 30000 });
      await settle(1200);
      const first = await state(page, id);

      // ---- «＋»: «Дополнение», opened, counting
      await top('[data-group-add]').tap();
      // v1.63: «＋» asks «Дополнение · Рекомендации».
      await page.locator('[data-group-add-kind]:not([data-group-add-kind="advice"])').first().click();
      await settle(900);
      let s = await state(page, id);
      check(s.are === 'parts' && s.groups.length === 2, `${scheme}: «＋» — the job's parts (${JSON.stringify(s)})`);
      const tabs = await top('[data-line-groups]').textContent();
      check(/Основные работы/.test(tabs) && /Дополнение/.test(tabs), `${scheme}: tabs «Основные работы · Дополнение» (${tabs})`);
      check((await top('[data-group-on]').count()) === 0, `${scheme}: no ✓ «в заказе» on a tab`);

      // A line on the addition's tab (as the quick sheet adds it there)
      await page.evaluate(
        async ({ id, g }) => {
          const { addItem } = await import('/src/services/estimate.ts');
          await addItem(id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', unitPriceFils: 8000, group: g });
        },
        { id, g: s.groups[1].id },
      );
      await settle(1200);
      s = await state(page, id);
      check(s.jobGross === first.jobGross + s.groups[1].gross && s.groups[1].gross > 0, `${scheme}: the addition counts — the job's total grows (${first.jobGross} → ${s.jobGross})`);
      check((await top('[data-group-choose-bar]').count()) === 0, `${scheme}: no «Выбрать · сумма» on the addition's tab`);
      const sums = await top('[data-group-sum]').count();
      check(sums === 2, `${scheme}: each group's sum above the job's total (${sums})`);
      const totalText = await page.evaluate(() => document.querySelector('.screen[data-role="top"]')?.textContent ?? '');
      check(/Итого по заказу/.test(totalText), `${scheme}: «Итого по заказу»`);
      await top('[data-group-sum]').first().scrollIntoViewIfNeeded();
      await settle(400);
      await shot('01-addition-tab');

      // ---- the group's sheet
      await top('[data-group-tab="2"]').tap();
      await settle(800);
      const sheet = page.locator('[data-group-sheet="2"]');
      await sheet.waitFor({ timeout: 5000 });
      check((await page.locator('[data-groups-are="parts"]').count()) === 1, `${scheme}: the sheet says «Дополнения»`);
      check((await page.locator('[data-group-choose]').count()) === 0, `${scheme}: no «Выбрать для заказа» in the sheet`);
      await shot('02-group-sheet');
      await page.keyboard.press('Escape');
      await settle(600);

      // ---- one invoice with both sections
      const inv = await page.evaluate(async (id) => {
        const { approveAll } = await import('/src/services/flow.ts');
        const { quickInvoice } = await import('/src/services/money.ts');
        const { invoicePdf } = await import('/src/services/documents.ts');
        const { pdfTextItems } = await import('/src/services/pdfText.ts');
        await approveAll(id);
        const inv = await quickInvoice(id);
        const f = await invoicePdf(inv.id);
        return { number: inv.number, total: inv.totalFils, sections: inv.lines.map((l) => l.section), text: (await pdfTextItems(f.blob)).map((x) => x.str).join(' ') };
      }, id);
      check(inv.total === s.jobGross, `${scheme}: one invoice, the total of both (${inv.total})`);
      check(/MAIN WORKS/.test(inv.text) && /ADDITIONAL WORKS/.test(inv.text) && /Total Additional works/.test(inv.text), `${scheme}: the invoice PDF — a heading and a total per section`);
      await settle(1200);
      await shot('03-invoiced');
      await ctx.close();
    }

    // ---- a PC
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);
    const id = await makeJob(page);
    await page.evaluate(async (id) => {
      const { addLineGroup } = await import('/src/services/lineGroups.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const g = await addLineGroup(id);
      await addItem(id, { kind: 'labor', block: 'A', titleEn: 'AC GAS REFILL', unitPriceFils: 15000, group: g.id });
    }, id);
    await page.goto(BASE + `#/orders/${id}`);
    await page.locator('[data-line-groups]').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);
    check((await page.locator('[data-group-sum]').count()) === 2, 'pc: each group’s sum');
    await page.screenshot({ path: `${OUT}/pc-1440.png` });
    await ctx.close();
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n` + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall good');
})();
