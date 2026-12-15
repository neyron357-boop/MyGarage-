const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.24 — the garage's own stock (the owner: «у нас в наличии есть несколько готовых автозапчастей… если подходящий заказ будет и
 * ему нужно такие же детали — чтобы не заказывать; система должна подсказывать»). A phone 390×844 with touch, every name made up:
 * - «Запчасти → Склад → На склад»: a part typed, its make, 2 pieces, its cost — on the shelf;
 * - a Toyota Camry's job needs a FRONT BUMPER: under the line «На складе · 2 шт. · Взять»; another model's part — not offered;
 * - «Взять» — the line «Со склада», its cost and price by the markup; «Отменить» — as it was; «Взять» again;
 * - the shelf: 1 left, the job that took it; another job that needs it — «Нужна заказу»;
 * - «Поставщики» of a job: the part the shelf has is not picked at first, said «На складе»;
 * - a PC 1440×900: the shelf as it is.
 * Shots — test-results/v124/.
 *
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5191/ node e2e/v124.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v124');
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
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1200);

    // 1. A part onto the shelf by hand.
    await page.goto(BASE + '#/parts?tab=stock');
    await page.reload();
    await top('[data-stock-add]').waitFor({ timeout: 20000 });
    await top('[data-stock-add]').tap();
    await sheet().locator('[data-stock-name]').waitFor();
    await page.waitForTimeout(500);
    await sheet().locator('[data-stock-name]').fill('front bumper');
    await sheet().locator('[data-stock-make]').fill('Toyota');
    await sheet().locator('[data-stock-model]').fill('Camry');
    await sheet().locator('.mantine-Modal-title').tap();
    await sheet().locator('.qty-step[aria-label="+"]').tap();
    await sheet().getByRole('textbox', { name: 'Закупка за шт.' }).fill('450');
    await sheet().locator('[data-stock-kinds] .chip').first().tap();
    await shot('01-sheet');
    await sheet().locator('[data-stock-save]').tap();
    await sheet().waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    const part = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.stock.toArray())[0]);
    check(part && part.name === 'FRONT BUMPER' && part.make === 'Toyota' && part.model === 'Camry' && part.qty === 2 && part.costFils === 45000 && part.kind === 'oem', `on the shelf: ${JSON.stringify(part && { name: part.name, make: part.make, model: part.model, qty: part.qty, cost: part.costFils, kind: part.kind })}`);

    // 2. Jobs: a Camry that needs a bumper, another Camry that needs one too, a Corolla that needs one (another model).
    const jobs = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const make = async (number, model, name) => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'S', number }, make: 'Toyota', model, name, phone: `050 4${number.slice(3)} 0${number.slice(2)}`, docLanguage: 'en', complaint: 'Accident', arrivedNow: true });
        const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front bumper', unitPriceFils: 0 });
        await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LEFT', unitPriceFils: 0 });
        return { id: o.id, item: it.id };
      };
      return { a: await make('24101', 'Camry', 'Stock Test A'), b: await make('24102', 'Camry', 'Stock Test B'), c: await make('24103', 'Corolla', 'Stock Test C') };
    });
    await page.goto(BASE + `#/orders/${jobs.a.id}`);
    await page.reload();
    await top('[data-stock-panel]').first().waitFor({ timeout: 20000 });
    check((await top('[data-stock-panel]').count()) === 1, 'the job: one panel — under the bumper, not under the headlight');
    check(/На складе · 2 шт/.test(await top('[data-stock-panel]').innerText()), `the job: «${(await top('[data-stock-panel]').innerText()).replace(/\s+/g, ' ')}»`);
    await shot('02-job-panel');

    // 2b. The phone told (the server played in the page): both Camry jobs; on job A's own screen — no toast of A (its panel says it).
    const heard = await page.evaluate(async () => {
      const { setNewsTransport } = await import('/src/services/news.ts');
      const { stockNews } = await import('/src/services/stockNews.ts');
      const got = [];
      setNewsTransport(async (x) => void got.push(x));
      const n = await stockNews();
      setNewsTransport(undefined);
      return { n, got };
    });
    const nos = await page.evaluate(async (ids) => { const { db } = await import('/src/db/db.ts'); return Promise.all(ids.map(async (id) => (await db.orders.get(id)).number)); }, [jobs.a.id, jobs.b.id]);
    const urlOf = (id) => `#/orders/${id}`;
    check(heard.got.some((x) => x.url === urlOf(jobs.a.id)) && heard.got.some((x) => x.url === urlOf(jobs.b.id)) && !heard.got.some((x) => x.url === urlOf(jobs.c.id)), `news: both Camry jobs, not the Corolla (${heard.got.map((x) => x.title).join(' | ')})`);
    check(/📦/.test(heard.got[0]?.title ?? '') && /FRONT BUMPER/.test(heard.got[0]?.body ?? ''), 'news: its words');
    await page.waitForTimeout(400);
    const toasts = await page.locator('[data-zam-says="news"]').allInnerTexts();
    check(!toasts.some((x) => x.includes(`№${nos[0]} `)) && toasts.some((x) => x.includes(`№${nos[1]} `)), `news here: not of the job on the screen, of the other one (${toasts.join(' | ').replace(/\s+/g, ' ')})`);
    await shot('02b-news');

    // 3. «Взять», «Отменить», «Взять» again.
    await top('[data-stock-take]').tap();
    await page.waitForTimeout(800);
    let line = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)), jobs.a.item);
    check(line.fromStock?.qty === 1 && line.costPriceFils === 45000 && line.unitPriceFils > 45000 && line.procurementStatus === 'received', `taken: from stock ${line.fromStock?.qty}, cost ${line.costPriceFils}, price ${line.unitPriceFils}, ${line.procurementStatus}`);
    check((await top('.part-note').filter({ hasText: 'Со склада' }).count()) === 1, 'the line says «Со склада»');
    await shot('03-taken');
    await page.getByRole('button', { name: 'Отменить' }).last().tap();
    await page.waitForTimeout(800);
    line = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.get(id)), jobs.a.item);
    check(!line.fromStock && line.costPriceFils === undefined && line.unitPriceFils === 0, 'undone: the line as it was');
    await top('[data-stock-take]').waitFor({ timeout: 10000 });
    await top('[data-stock-take]').tap();
    await page.waitForTimeout(800);

    // 4. The Corolla's job: another model — nothing offered.
    await page.goto(BASE + `#/orders/${jobs.c.id}`);
    await page.reload();
    await top('.list-row').filter({ hasText: 'FRONT BUMPER' }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    check((await top('[data-stock-panel]').count()) === 0, 'another model’s job: nothing offered');

    // 5. The shelf: 1 left, taken by A, wanted by B.
    await page.goto(BASE + '#/parts?tab=stock');
    await page.reload();
    await top('[data-stock-jobs]').first().waitFor({ timeout: 20000 });
    check((await top('[data-stock-left="1"]').count()) === 1, 'the shelf: 1 left');
    check((await top(`[data-stock-taken="${jobs.a.item}"]`).count()) === 1, 'the shelf: the job that took it');
    check((await top(`[data-stock-fit="${jobs.b.item}"]`).count()) === 1 && (await top('[data-stock-fit]').count()) === 1, 'the shelf: the other Camry needs it, the Corolla not');
    await shot('04-shelf');

    // 6. «Поставщики» of job B: the bumper not picked, said «На складе».
    await page.goto(BASE + `#/orders/${jobs.b.id}`);
    await page.reload();
    await top('[data-stock-panel]').first().waitFor({ timeout: 20000 });
    await top('.action-tile').filter({ hasText: 'Поставщики' }).first().tap();
    await sheet().locator('[data-ask-part]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    const bumper = sheet().locator(`[data-ask-part="${jobs.b.item}"]`);
    check((await bumper.getAttribute('aria-pressed')) === 'false' && (await bumper.locator('[data-in-stock]').count()) === 1, 'suppliers: the bumper not picked, «На складе»');
    check((await sheet().locator('[data-ask-part][aria-pressed="true"]').count()) === 1, 'suppliers: the headlight picked');
    await shot('05-suppliers');
    await ctx.close();

    // 7. A PC: the shelf.
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ru-RU' });
    await desk.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const pc = await desk.newPage();
    pc.on('pageerror', (e) => errors.push(`pc page: ${e.message}`));
    await pc.goto(BASE + '#/parts?tab=stock');
    await pc.waitForTimeout(1500);
    // a new context has its own empty database: the same shelf put again
    await pc.evaluate(async () => {
      const { addStockPart } = await import('/src/services/stock.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      await addStockPart({ name: 'CAMRY FRONT BUMPER', qty: 2, costFils: 45000, kind: 'oem', place: 'Shelf 3' });
      await addStockPart({ name: 'OIL FILTER', make: 'Nissan', model: 'Patrol', qty: 4, costFils: 2500 });
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'S', number: '24104' }, make: 'Toyota', model: 'Camry', name: 'Stock Test D', phone: '050 404 2410', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', unitPriceFils: 0 });
    });
    await pc.locator('[data-stock-fit]').first().waitFor({ timeout: 20000 }).catch(async (e) => (await pc.screenshot({ path: `${OUT}/06-pc-fail.png` }), Promise.reject(e)));
    await pc.screenshot({ path: `${OUT}/06-pc-shelf.png` });
    check((await pc.locator('[data-stock-fit]').count()) === 1, 'PC: the shelf says which job needs it');
    await desk.close();
  } catch (e) {
    errors.push(String(e && e.stack ? e.stack : e));
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('v1.24 e2e: all ok');
})();
