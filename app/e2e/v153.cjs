const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.53 — the status audit 05/12, packages С4 and С5 (a phone 390×844 with touch and a PC 1440×900; every name and number is made
 * up):
 * - С4: no «Ищем · Заказано · Есть» — a draft part's card has only «Деталь клиента», an agreed part's sheet the supplier; the board's
 *   card no «Ждём запчасть»; «Запчасти» — «Склад · Возвраты · Поставщики · Цены»; «Сегодня» no «Заказать запчасти»;
 * - С5: a company on account — its debts by month with the term «до 15/12», a month past its term «просрочен N д» in red; «Сегодня» —
 *   one task for the month («Не оплачен октябрь»), not one a car; a person's debt — by the day signed, as before.
 * Screenshots — test-results/v153/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/v153.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v153');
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
    const { checkIn } = await import('/src/services/orders.ts');
    const { createCustomer } = await import('/src/services/customers.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll, leaveOnDebt, syncStage } = await import('/src/services/flow.ts');
    const { quickInvoice } = await import('/src/services/money.ts');
    const sig = new Blob(['sig'], { type: 'image/png' });
    // A person's job: a part and its work, told and agreed — then one more part, a draft.
    const p = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '53101' }, make: 'Honda', model: 'Civic', name: 'Omar Parts', phone: '050 777 3101', docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
    const pads = await addItem(p.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 18000 });
    await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS REPLACEMENT', unitPriceFils: 12000 });
    await approveAll(p.id);
    const disc = await addItem(p.id, { kind: 'part', block: 'A', titleEn: 'BRAKE DISC', unitPriceFils: 30000 });
    await syncStage(p.id);
    // A company on account: October (past its term — the 15th of November) and November (due by the 15th of December), two cars.
    const fleet = await createCustomer({ name: 'Fleet Desk', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'TEST FLEET LLC' });
    const gone = async (number, model, day, dueDate) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'L', number }, make: 'Toyota', model, customerId: fleet.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: 20000, vatRateBp: 0 });
      await quickInvoice(o.id, { day });
      await leaveOnDebt(o.id, { amountFils: 20000, dueDate, signature: sig });
      return o;
    };
    await gone('53201', 'Hiace', '2026-10-20', '2026-10-25');
    await gone('53202', 'Coaster', '2026-10-22', '2026-10-27');
    await gone('53203', 'Corolla', '2026-11-20', '2026-11-25');
    return { p: p.id, pads: pads.id, disc: disc.id, fleet: fleet.id };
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
      const ids = await seed(page);

      // С4: the job — no buying states on the lines and in their sheets.
      await page.goto(`${BASE}#/orders/${ids.p}`);
      await top('[data-job-status]').waitFor();
      await page.waitForTimeout(700);
      const lines = await top('.job-lines').innerText();
      check(!/Ищем|Заказано|Есть\b/.test(lines), `${view}: no buying states on the job's lines`);
      await tap(top('.list-row').filter({ hasText: 'BRAKE DISC' }).first());
      const card = page.locator('.mantine-Modal-content').last();
      await card.locator('[data-customer-part]').waitFor();
      check((await card.locator('.part-state').count()) === 0 && !/Заказано/.test(await card.innerText()), `${view}: a draft part's card — «Деталь клиента», no «Ищем · Заказано · Есть»`);
      await shot('line-card');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      await tap(top('.list-row').filter({ hasText: /^BRAKE PADS$|BRAKE PADS\s/ }).first());
      const sheet = page.locator('.mantine-Modal-content').last();
      await sheet.waitFor();
      await page.waitForTimeout(400);
      check(!/Ищем|Заказано/.test(await sheet.innerText()), `${view}: an agreed part's sheet — no buying states`);
      await shot('line-sheet');
      await page.keyboard.press('Escape');

      // С4: «Запчасти».
      await page.goto(`${BASE}#/parts`);
      await page.waitForTimeout(1000);
      const tabs = await top('.scroll-tabs').first().innerText();
      check(/Склад/.test(tabs) && /Возвраты/.test(tabs) && /Поставщики/.test(tabs) && /Цены/.test(tabs) && !/Заказать|Забрать/.test(tabs), `${view}: «Запчасти» — the shelf, returns, suppliers, prices (${tabs.replace(/\s+/g, ' ')})`);
      await shot('parts');

      // С5: the debts.
      await page.goto(`${BASE}#/money?tab=debts`);
      // A phone — its cards; a PC (v1.56) — the table and the panel of the one picked.
      let fleet, oct, nov;
      if (phone) {
        fleet = top('.debt-card').filter({ hasText: 'TEST FLEET LLC' });
        await fleet.waitFor();
        await tap(fleet.locator('.list-row').first());
        await fleet.locator('[data-debt-month="2026-10"]').waitFor();
        oct = fleet.locator('.list-row').filter({ has: page.locator('[data-debt-month="2026-10"]') });
        nov = fleet.locator('.list-row').filter({ has: page.locator('[data-debt-month="2026-11"]') });
      } else {
        const row = page.locator('[data-debts-desk] .dt tbody tr[data-row]').filter({ hasText: 'TEST FLEET LLC' });
        await row.waitFor();
        await row.click();
        fleet = page.locator('[data-debtor-panel]');
        await fleet.locator('[data-panel-month="2026-10"]').waitFor();
        oct = fleet.locator('[data-panel-month="2026-10"] .ddesk-month-head');
        nov = fleet.locator('[data-panel-month="2026-11"] .ddesk-month-head');
      }
      check((await oct.locator('[data-debt-term="late"]').count()) === 1 && /просрочен/.test(await oct.innerText()), `${view}: October on account — past its term, red`);
      check((await nov.locator('[data-debt-term="due"]').count()) === 1 && /до 15\/12/.test(await nov.innerText()), `${view}: November — «до 15/12»`);
      check(!/до 25\/10|до 27\/10|до 25\/11/.test(await fleet.innerText()), `${view}: no days signed on each car's paper`);
      await shot('debts');

      // С5: «Сегодня» — one task for October.
      if (phone) {
        const tasks = await page.evaluate(async () => {
          const { db } = await import('/src/db/db.ts');
          const { loadOrderBundle } = await import('/src/services/orders.ts');
          const { openJobOf } = await import('/src/services/today.ts');
          const { todayTasks } = await import('/src/domain/today.ts');
          const open = (await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray()).map((o) => o.id);
          const bundles = (await Promise.all(open.map(loadOrderBundle))).filter(Boolean);
          return todayTasks({ open: bundles.map(openJobOf), past: [], vehicles: new Map(), warnHours: 2, alertHours: 24 }).filter((t) => t.kind === 'debt');
        });
        check(tasks.length === 1 && tasks[0].month === '2026-10' && tasks[0].count === 2 && tasks[0].late, `phone: «Сегодня» — one task for October, not one a car (${JSON.stringify(tasks.map((t) => [t.month, t.count, t.late]))})`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
