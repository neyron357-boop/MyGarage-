const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.73 — the owner: «Верни автовставку цены только для сервисов»; «автоставка исходя из типа автомобиля и клиента»; «если неделю
 * назад меняли точно для такого же авто масла за 180, то сегодня на такой автомобиль такая же цена». Every name made up.
 * An iPhone 12 (390×844, touch) and a PC 1440×900:
 * - the history: a week ago another customer's Toyota Camry — ENGINE OIL CHANGE 180 (with VAT), ENGINE OIL 5W-30 (a part) 120, the
 *   labour charge; a Nissan Patrol's CAR WASH 60 (an SUV);
 * - a new customer's Camry: «Добавить позицию» → «ENGINE OIL» — the service's row says 180, the part's nothing; a tap — the service on
 *   the job at 180 with «как у Toyota Camry · …», the part without a price; CAR WASH (an SUV's) — no price;
 * - the price typed by hand — the mark is gone;
 * - the same old Camry again: the template «ТО: масло и фильтр» — its service at this car's own price («как в прошлый раз»), its
 *   parts without one;
 * - a PC: the mark on the line.
 * Screenshots — test-results/v173/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v173.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v173');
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

/** The history and two jobs: a new customer's Camry, and the old Camry again. */
async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { db } = await import('/src/db/db.ts');
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const n = () => String(10000 + Math.floor(Math.random() * 80000));
    const omar = await createCustomer({ name: 'V173 Omar', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const camry = await createVehicle(omar.id, { plate: { emirate: 'DXB', code: 'Q', number: n() }, make: 'Toyota', model: 'Camry' });
    const old = await createOrder({ customerId: omar.id, vehicleId: camry.id, complaint: '', arrivedNow: true });
    const lines = [
      await addItem(old.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE', qty: 1, unitPriceFils: 17143, unitGrossFils: 18000, vatRateBp: 500 }),
      await addItem(old.id, { kind: 'part', block: 'A', titleEn: 'ENGINE OIL 5W-30', qty: 1, unitPriceFils: 12000 }),
      await addItem(old.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', qty: 1, unitPriceFils: 10000 }),
      await addItem(old.id, { kind: 'labor', block: 'A', titleEn: 'OIL AND OIL FILTER CHANGE', qty: 1, unitPriceFils: 9500 }),
    ];
    for (const l of lines) await db.items.update(l.id, { createdAt: weekAgo });
    const patrol = await createVehicle(omar.id, { plate: { emirate: 'DXB', code: 'Q', number: n() }, make: 'Nissan', model: 'Patrol' });
    const suv = await createOrder({ customerId: omar.id, vehicleId: patrol.id, complaint: '', arrivedNow: true });
    const wash = await addItem(suv.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', qty: 1, unitPriceFils: 6000 });
    await db.items.update(wash.id, { createdAt: weekAgo });
    const ali = await createCustomer({ name: 'V173 Ali', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const camry2 = await createVehicle(ali.id, { plate: { emirate: 'DXB', code: 'R', number: n() }, make: 'Toyota', model: 'Camry' });
    const fresh = await createOrder({ customerId: ali.id, vehicleId: camry2.id, complaint: 'Service', arrivedNow: true });
    const again = await createOrder({ customerId: omar.id, vehicleId: camry.id, complaint: 'Service', arrivedNow: true });
    return { fresh: fresh.id, again: again.id };
  });
}

const linesOf = (page, id) =>
  page.evaluate(async (id) => {
    const { db } = await import('/src/db/db.ts');
    return (await db.items.where('orderId').equals(id).toArray()).map((i) => ({ title: i.titleEn, kind: i.kind, net: i.unitPriceFils, gross: i.unitGrossFils ?? null, from: i.histPrice?.from ?? null, car: i.histPrice?.car ?? null }));
  }, id);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text()}`));
  };
  try {
    // ---------------- a phone
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.linesRec', '0');
    });
    const page = await ctx.newPage();
    watch(page);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    const sheet = () => page.locator('.mantine-Modal-content').last();
    await page.goto(BASE);
    await page.waitForTimeout(2500);
    const jobs = await seed(page);

    await page.goto(BASE + '#/orders/' + jobs.fresh);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    // The suggestions are read a moment after the job slid in.
    await page.waitForTimeout(2000);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    const field = sheet().locator('.qa-field input').first();
    await field.fill('ENGINE OIL');
    const svcRow = sheet().locator('.qa-row:not(.qa-new)').filter({ hasText: 'ENGINE OIL CHANGE' }).first();
    const partRow = sheet().locator('.qa-row:not(.qa-new)').filter({ hasText: 'ENGINE OIL 5W-30' }).first();
    await svcRow.waitFor({ timeout: 8000 });
    const svcPrice = svcRow.locator('[data-svc-price]');
    check((await svcPrice.count()) === 1 && (await svcPrice.getAttribute('data-svc-price')) === 'model' && /180/.test(await svcPrice.innerText()), 'the service’s row says its price — 180, a Camry’s');
    check((await partRow.locator('.qa-price').count()) === 0, 'the part’s row says no price');
    await page.screenshot({ path: path.join(OUT, 'phone-rows.png') });
    await svcRow.tap();
    await page.waitForTimeout(1200);
    await field.fill('ENGINE OIL 5W');
    await partRow.waitFor({ timeout: 5000 });
    await partRow.tap();
    await page.waitForTimeout(1200);
    await field.fill('CAR WASH');
    const washRow = sheet().locator('.qa-row:not(.qa-new)').filter({ hasText: 'CAR WASH' }).first();
    await washRow.waitFor({ timeout: 5000 });
    check((await washRow.locator('.qa-price').count()) === 0, 'an SUV’s wash — no price for a Camry');
    await washRow.tap();
    await page.waitForTimeout(2500);
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);
    const got = await linesOf(page, jobs.fresh);
    const oil = got.find((l) => l.title === 'ENGINE OIL CHANGE');
    const part = got.find((l) => l.title === 'ENGINE OIL 5W-30');
    const wash = got.find((l) => l.title === 'CAR WASH');
    check(!!oil && oil.net === 17143 && oil.gross === 18000 && oil.from === 'model' && oil.car === 'Camry', `the service on the job at 180 as a Camry’s (${JSON.stringify(oil)})`);
    check(!!part && part.net === 0 && part.from === null, `the part without a price (${JSON.stringify(part)})`);
    check(!!wash && wash.net === 0 && wash.from === null, `the wash without a price (${JSON.stringify(wash)})`);
    const mark = top('[data-svc-history="model"]').first();
    await mark.waitFor({ timeout: 5000 }).catch(() => {});
    const markText = (await mark.count()) ? await mark.innerText() : '';
    check(/как у Camry/.test(markText), `the line says where its price is from: «${markText}»`);
    await mark.scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: path.join(OUT, 'phone-line.png') });

    // A price typed by hand — the mark goes.
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { updateItem } = await import('/src/services/estimate.ts');
      const i = (await db.items.where('orderId').equals(id).toArray()).find((x) => x.titleEn === 'ENGINE OIL CHANGE');
      await updateItem(i.id, { unitPriceFils: 19048, unitGrossFils: 20000 });
    }, jobs.fresh);
    await page.waitForTimeout(1500);
    check((await top('[data-svc-history]').count()) === 0, 'the price typed by hand — the mark is gone');

    // The same old Camry again: the template — its service at this car's own price, its parts without one.
    await page.goto(BASE + '#/orders/' + jobs.again);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(2000);
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').first().tap();
    await sheet().waitFor();
    const tpl = sheet().locator('[data-qa-templates] [data-qa-template]').filter({ hasText: 'ТО: масло и фильтр' }).first();
    await tpl.waitFor({ timeout: 5000 });
    await tpl.tap();
    await page.waitForTimeout(2500);
    await sheet().locator('.mantine-Modal-close').tap();
    await page.waitForTimeout(1500);
    const tplLines = await linesOf(page, jobs.again);
    const svc = tplLines.find((l) => l.title === 'OIL AND OIL FILTER CHANGE');
    const parts = tplLines.filter((l) => l.kind === 'part');
    check(!!svc && svc.net === 9500 && svc.from === 'car', `the template’s service at this car’s own price (${JSON.stringify(svc)})`);
    check(parts.length === 2 && parts.every((p) => p.net === 0 && p.from === null), `the template’s parts without a price (${JSON.stringify(parts)})`);
    const carMark = top('[data-svc-history="car"]').first();
    await carMark.waitFor({ timeout: 5000 }).catch(() => {});
    const carText = (await carMark.count()) ? await carMark.innerText() : '';
    check(/как раньше/.test(carText), `this car’s own price is said so: «${carText}»`);
    await carMark.scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: path.join(OUT, 'phone-template.png') });
    await ctx.close();

    // ---------------- a PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    watch(desk);
    // Its own database: the history again; the service typed in full and Enter.
    await desk.goto(BASE);
    await desk.waitForTimeout(2500);
    const pcJobs = await seed(desk);
    await desk.goto(BASE + '#/orders/' + pcJobs.fresh);
    await desk.locator('[data-add-line]').first().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(2000);
    await desk.locator('[data-add-line]').first().click();
    const pcField = desk.locator('.mantine-Modal-content .qa-field input').last();
    await pcField.waitFor();
    await pcField.fill('engine oil change');
    await desk.locator('.mantine-Modal-content [data-svc-price="model"]').first().waitFor({ timeout: 5000 }).catch(() => {});
    await desk.screenshot({ path: path.join(OUT, 'pc-rows.png') });
    await pcField.press('Enter');
    await desk.waitForTimeout(2000);
    await desk.keyboard.press('Escape');
    await desk.waitForTimeout(1200);
    const pcLine = (await linesOf(desk, pcJobs.fresh)).find((l) => l.title === 'ENGINE OIL CHANGE');
    check(!!pcLine && pcLine.net === 17143 && pcLine.from === 'model', `a PC: typed in full and Enter — at 180 (${JSON.stringify(pcLine)})`);
    const deskMark = desk.locator('[data-svc-history="model"]').first();
    await deskMark.waitFor({ timeout: 8000 }).catch(() => {});
    check((await deskMark.count()) === 1, 'a PC: the mark on the line');
    // The job's quick chips: a service's — at its own price, an SUV's wash — without one.
    for (const name of ['OIL AND OIL FILTER CHANGE', 'CAR WASH']) {
      await desk.locator(`.quick-chip[title="${name}"]`).first().click();
      await desk.waitForTimeout(1500);
    }
    const chipLines = await linesOf(desk, pcJobs.fresh);
    const chipOil = chipLines.find((l) => l.title === 'OIL AND OIL FILTER CHANGE');
    const chipWash = chipLines.find((l) => l.title === 'CAR WASH');
    check(!!chipOil && chipOil.net === 9500 && chipOil.from === 'model', `a PC: the service’s chip — at a Camry’s price (${JSON.stringify(chipOil)})`);
    check(!!chipWash && chipWash.net === 0 && chipWash.from === null, `a PC: the SUV’s wash chip — no price (${JSON.stringify(chipWash)})`);
    await desk.waitForTimeout(800);
    await desk.screenshot({ path: path.join(OUT, 'pc-line.png') });
    await pc.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
