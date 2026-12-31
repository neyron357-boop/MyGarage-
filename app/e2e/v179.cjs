const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.79 — the standing stock: oils, fluids and filters. The owner 14/12 (a photo of the garage's shelves): «нету мониторинга
 * остатков масла… автоматически, чтобы остаток вычитывался, если в позиции карточки заказа добавляю и выпускаю инвойс… придумай,
 * как облегчить, автоматизировать вот эту инвентаризацию». Every product, car and customer made up; the garage's AI is played in the
 * page with the made-up shelf of server/ai-eval/media.
 * An iPhone 12 (390×844, touch) and a PC 1440×900:
 * - a job with «ENGINE OIL CHANGE + FILTER (10K)»: under it — the oil and the filter it takes off the shelf; the oil's litres by hand;
 * - «Готово»: «Уйдёт с полки» with both; the invoice — the shelf less 4.5 L and one filter;
 * - «Склад»: the oils and filters with what is left; the filter counted to nothing — «Заканчивается» first;
 * - «Инвентаризация»: the shelf's photo — the AI's rows (one found, one new), a count put right by a finger, «Полка готова»;
 *   «Остальных нет — 0», «Закончить»;
 * - «Приход»: the boxes' photo — onto the shelf;
 * - a supplier's paper with an oil — «На полку» (once);
 * - a PC: «Склад» and the stocktaking.
 * Screenshots — test-results/v179/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5173/ node e2e/v179.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v179');
fs.mkdirSync(OUT, { recursive: true });
const SHELF = path.join(__dirname, '..', '..', 'server', 'ai-eval', 'media', 'shelf-1.jpg');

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

/** Two products on the shelf (20 L of one oil, 6 filters for the car), the oil change's job, agreed. */
async function seed(page) {
  return page.evaluate(async () => {
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE', place: 'Shelf A' });
    const filter = await addShelfProduct({ name: 'OIL FILTER SF-7741', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-7741', make: 'Toyota', model: 'Corolla', place: 'Shelf B' });
    await countShelf(oil.id, 20);
    await countShelf(filter.id, 6);
    const c = await createCustomer({ name: 'V177 Omar', phone: '+971501117777', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 80000)) }, make: 'Toyota', model: 'Corolla' });
    const job = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: 'Service', arrivedNow: true });
    const change = await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', qty: 1, unitPriceFils: 18000 });
    await approveAll(job.id);
    return { oil: oil.id, filter: filter.id, job: job.id, change: change.id };
  });
}

const lefts = (page) =>
  page.evaluate(async () => {
    const { shelfLefts, shelfProducts } = await import('/src/services/shelf.ts');
    const products = await shelfProducts();
    const l = await shelfLefts(products);
    return Object.fromEntries(products.map((p) => [p.name, l.get(p.id)]));
  });

/** The garage's AI played: the made-up shelf — 5 + a case of 4 of the oil, 2 coolants (one unsure). */
const playAi = (page) =>
  page.evaluate(async () => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    setAiTransport(async (p) => {
      if (p !== 'shelf') return {};
      await new Promise((r) => setTimeout(r, 300));
      return {
        isShelf: true,
        items: [
          { name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', litres: 4, partNumber: '', count: 5, openLitres: 0, sure: 0.92 },
          { name: 'SAMPLELUBE ULTRA 5W-30 4 x 4 LITRES', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', litres: 4, partNumber: '', count: 4, openLitres: 0, sure: 0.85 },
          { name: 'SAMPLECOOL GREEN COOLANT 5L', brand: 'SAMPLECOOL', role: 'coolant', grade: '', litres: 5, partNumber: '', count: 2, openLitres: 0, sure: 0.5 },
        ],
      };
    });
  });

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
    const s = await seed(page);

    // The job: what the oil change takes off the shelf, under it.
    await page.goto(BASE + '#/orders/' + s.job);
    await top('[data-shelf-note]').first().waitFor({ timeout: 20000 });
    check((await top('[data-shelf-use]').count()) === 2, 'under the oil change — its oil and its filter');
    check(/SAMPLELUBE 5W-30\s*·\s4 л/.test(await top('[data-shelf-use="engineOil"]').innerText()), 'the only oil, one can (litres not known yet)');
    check(/SAMPLEFILT SF-7741/.test(await top('[data-shelf-use="oilFilter"]').innerText()), 'the filter made for this car');
    await page.screenshot({ path: path.join(OUT, 'phone-job.png') });

    // The litres by hand: 4.5.
    await top('[data-shelf-use="engineOil"]').tap();
    await sheet().locator('[data-shelf-litres]').waitFor();
    await sheet().locator('[data-shelf-litres] .chip').filter({ hasText: /^4\.5$/ }).tap();
    await page.screenshot({ path: path.join(OUT, 'phone-use-sheet.png') });
    await sheet().locator('[data-shelf-save]').tap();
    await page.waitForTimeout(900);
    const kept = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id))?.shelf, s.change);
    check(kept?.[0]?.qty === 4.5 && kept?.[0]?.by === 'hand', 'the litres kept on the line, by hand');
    check(/4\.5 л/.test(await top('[data-shelf-use="engineOil"]').innerText()), 'the line says 4.5 л');

    // «Готово»: «Уйдёт с полки».
    await top('.sticky-bar button').filter({ hasText: 'Готово' }).first().tap();
    await sheet().locator('[data-shelf-out]').waitFor({ timeout: 8000 });
    check((await sheet().locator('[data-shelf-out-row]').count()) === 2, '«Готово» says what goes off the shelf — the oil and the filter');
    check(/останется 15\.5 л/.test(await sheet().locator('[data-shelf-out-row="engineOil"]').innerText()), 'and what is left after');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'phone-done.png') });
    await sheet().locator('button').filter({ hasText: /Выписать/ }).last().tap();
    await page.waitForTimeout(1800);
    let l = await lefts(page);
    check(l['SAMPLELUBE ULTRA 5W-30 4L'] === 15.5 && l['OIL FILTER SF-7741'] === 5, 'the invoice took 4.5 L and a filter off the shelf');

    // «Склад»: what is left; a filter counted to nothing — «Заканчивается» first.
    await page.evaluate(async (id) => (await import('/src/services/shelf.ts')).countShelf(id, 0), s.filter);
    await page.goto(BASE + '#/parts');
    await top('[data-shelf]').waitFor({ timeout: 20000 });
    await page.waitForTimeout(900);
    check((await top('[data-shelf-low]').count()) === 1, '«Заканчивается» — the filter run out');
    check((await top(`[data-shelf-row="${s.oil}"][data-shelf-left="15.5"]`).count()) === 1, 'the oil: 15.5 л');
    check(/3 кан\. \+ 3\.5 л/.test(await top(`[data-shelf-row="${s.oil}"]`).innerText()), 'whole cans and the open one');
    await page.screenshot({ path: path.join(OUT, 'phone-stock.png') });

    // «Инвентаризация»: the shelf's photo.
    await playAi(page);
    await top('[data-shelf-count]').tap();
    await top('[data-inventory="count"]').waitFor({ timeout: 10000 });
    check((await page.locator('[data-tabbar="false"]').count()) >= 1 || (await page.locator('.tab-bar').isHidden().catch(() => true)), 'the stocktaking takes the whole screen');
    await top('[data-camera-input]').first().setInputFiles(SHELF);
    await top('[data-inv-row]').first().waitFor({ timeout: 10000 });
    check((await top('[data-inv-row]').count()) === 2, 'the AI\'s rows: the oil (its two places as one), the coolant');
    check((await top(`[data-inv-row="${s.oil}"][data-inv-count="9"]`).count()) === 1, 'the oil found among the products — 5 cans + a case of 4');
    check((await top('[data-inv-row="new"]').count()) === 1, 'the coolant — a new product');
    check(/проверьте/.test(await top('[data-inv-row="new"]').locator('xpath=ancestor::*[contains(@class,"list-row")][1]').innerText()), 'the AI unsure of it — «проверьте»');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'phone-count-read.png') });
    // a finger puts the coolant right: 3
    await top('[data-inv-row="new"] button[aria-label="+"]').tap();
    await top('[data-inv-done]').tap();
    await page.waitForTimeout(1500);
    l = await lefts(page);
    check(l['SAMPLELUBE ULTRA 5W-30 4L'] === 36 && l['SAMPLECOOL GREEN COOLANT 5L'] === 15, 'the shelf counted: 36 L of the oil, 15 L of the new coolant');
    const trust = await page.evaluate(() => JSON.parse(localStorage.getItem('mygarage.aiTrust') || '{}'));
    const day = Object.values(trust)[0] ?? {};
    check(day.shelf?.taken === 2 && day.shelf?.edited === 1, 'the AI\'s trust: 2 taken, 1 put right');
    check((await top('[data-inv-counted]').count()) === 1, '«Посчитано» lists them');
    await page.screenshot({ path: path.join(OUT, 'phone-count-done.png') });
    // the rest is not on any shelf — 0
    check((await top('[data-inv-not-counted]').count()) === 1, '«Ещё не посчитаны» — the filter');
    await top('[data-inv-zero]').tap();
    await page.waitForTimeout(900);
    l = await lefts(page);
    check(l['OIL FILTER SF-7741'] === 0, '«Остальных нет — 0»');
    await top('[data-inv-finish]').tap();
    await page.waitForTimeout(900);
    check(!(await page.evaluate(() => localStorage.getItem('mygarage.shelfCount'))), '«Закончить» — the session gone');

    // «Приход»: the boxes' photo — onto the shelf.
    await page.goto(BASE + '#/parts/count?in=1');
    await top('[data-inventory="in"]').waitFor({ timeout: 10000 });
    await top('[data-camera-input]').first().setInputFiles(SHELF);
    await top('[data-inv-row]').first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'phone-arrival.png') });
    await top('[data-inv-done]').tap();
    await page.waitForTimeout(1500);
    l = await lefts(page);
    check(l['SAMPLELUBE ULTRA 5W-30 4L'] === 72 && l['SAMPLECOOL GREEN COOLANT 5L'] === 25, 'arrived: +36 L of the oil, +10 L of the coolant');

    // A supplier's paper with an oil: «На полку», once.
    const paperId = await page.evaluate(async () => {
      const { db, uid } = await import('/src/db/db.ts');
      const id = uid();
      const now = new Date().toISOString();
      await db.papers.add({ id, hash: id, mediaId: uid(), state: 'done', vendor: 'SAMPLE LUBES LLC', date: now.slice(0, 10), totalFils: 56700, vatFils: 2700, kind: 'parts', lines: [{ name: 'SAMPLELUBE ULTRA 5W-30 4L', qty: 6, unitFils: 9000 }, { name: 'WIPER BLADE 22', qty: 2, unitFils: 1500 }], createdAt: now, updatedAt: now });
      return id;
    });
    await page.goto(BASE + '#/money/papers');
    await top(`[data-paper="${paperId}"]`).waitFor({ timeout: 20000 });
    await top(`[data-paper="${paperId}"]`).tap();
    await sheet().locator('[data-shelf-intake]').waitFor({ timeout: 8000 });
    check((await sheet().locator('[data-shelf-intake-row]').count()) === 1, 'the paper: only its oil goes to the shelf, not the wipers');
    await sheet().locator('[data-shelf-intake]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, 'phone-paper.png') });
    await sheet().locator('[data-shelf-intake-put]').tap();
    await page.waitForTimeout(1200);
    l = await lefts(page);
    check(l['SAMPLELUBE ULTRA 5W-30 4L'] === 96, 'the paper\'s 6 cans onto the shelf');
    check((await sheet().locator('[data-shelf-intake-row][data-done]').count()) === 1 && (await sheet().locator('[data-shelf-intake-put]').count()) === 0, 'the line says «на полке», no second time');
    await ctx.close();

    // ---------------- a PC
    const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await pc.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const desk = await pc.newPage();
    watch(desk);
    await desk.goto(BASE);
    await desk.waitForTimeout(2500);
    await seed(desk);
    await desk.goto(BASE + '#/parts');
    await desk.locator('[data-shelf]').first().waitFor({ timeout: 20000 });
    await desk.waitForTimeout(900);
    await desk.screenshot({ path: path.join(OUT, 'pc-stock.png') });
    await playAi(desk);
    await desk.goto(BASE + '#/parts/count');
    await desk.locator('[data-inventory="count"]').first().waitFor({ timeout: 10000 });
    await desk.locator('[data-camera-input]').first().setInputFiles(SHELF);
    await desk.locator('[data-inv-row]').first().waitFor({ timeout: 10000 });
    await desk.waitForTimeout(600);
    await desk.screenshot({ path: path.join(OUT, 'pc-count.png') });
    await pc.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
    for (const ctxt of browser.contexts()) for (const p of ctxt.pages()) await p.screenshot({ path: path.join(OUT, 'failed.png') }).catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAIL:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
