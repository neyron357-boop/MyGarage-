const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { fromMore } = require('./boardlists.cjs');

/*
 * v1.140, the audit of 30/12/2026, package 6 («списки и порядок»): a company's page — statement, jobs with their sums, then the cars; a
 * customer without a name — by the car's number; the price book — the usual price and one make; the oil off the shelf in the job's cost; a day
 * of the till counted already and an expense of it changed after; the archive's step in words; the names in the invoice's question in one
 * column; the import's year taken off, with «Отменить». Everything is made up.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1140.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1140');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

async function launch() {
  for (const channel of [undefined, 'chrome', 'msedge']) {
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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: desk ? { width: 1440, height: 900 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      if (!location.protocol.startsWith('http')) return;
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket|EventSource/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : 'phone'}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 50; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  const text = async (loc) => (await loc.allInnerTexts()).join(' | ').replace(/\u00a0/g, ' ');
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const open = async (hash) => {
    await page.goto('about:blank');
    await page.goto(BASE + hash);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1500);
    const s = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { archiveJob } = await import('/src/services/flow.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { quickInvoice, addExpense, closeCashDay } = await import('/src/services/money.ts');
      const { setOpeningBalances } = await import('/src/services/ledger.ts');
      const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { db } = await import('/src/db/db.ts');
      await setOpeningBalances(100000, 0);
      const car = async (n, model, more = {}) => checkIn({ plate: { emirate: 'DXB', code: 'K', number: n }, make: 'Nissan', model, year: 2019, name: '', phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true, ...more });
      // a company of ten cars
      const first = await car('42000', 'Urvan', { name: 'TEST FLEET LLC' });
      await db.customers.update(first.customerId, { type: 'company', companyName: 'TEST FLEET LLC' });
      const fleet = [first];
      for (let k = 1; k < 10; k++) {
        const o = await car('4200' + k, 'Urvan');
        const was = o.customerId;
        await db.orders.update(o.id, { customerId: first.customerId });
        await db.vehicles.update(o.vehicleId, { customerId: first.customerId });
        await db.customers.delete(was);
        fleet.push(o);
      }
      for (const o of fleet.slice(0, 3)) await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 25000, vatRateBp: 0 });
      await quickInvoice(fleet[0].id);
      // nobody's name, only a number
      const nameless = await car('43001', 'Tiida');
      // the shelf's oil on a job
      const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', costFils: 2000 });
      await countShelf(oil.id, 20);
      const oily = await car('43002', 'Patrol', { name: 'Test Oil' });
      await addItem(oily.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE', unitPriceFils: 20000, vatRateBp: 500 });
      await quickInvoice(oily.id, { shelf: true });
      // the invoice's question: a short and a long name
      const ask = await car('43003', 'Altima', { name: 'Test Ask' });
      await addItem(ask.id, { kind: 'part', block: 'A', titleEn: 'BULB', unitPriceFils: 2000, vatRateBp: 0 });
      await addItem(ask.id, { kind: 'part', block: 'A', titleEn: 'FRONT LOWER CONTROL ARM BUSHING LEFT AND RIGHT', unitPriceFils: 32000, vatRateBp: 0 });
      await (await import('/src/services/flow.ts')).approveAll(ask.id);
      // the archive: taken off by hand, still open
      const gone = await car('43004', 'Sunny', { name: 'Test Gone' });
      await archiveJob(gone.id, true);
      // the price book
      const now = new Date().toISOString();
      const pt = (id, make, costFils, supplierId) => ({ id, part: 'FRONT BRAKE PADS', make, model: 'C200', kind: 'oem', via: 'wa', at: now, updatedAt: now, costFils, supplierId });
      await db.suppliers.bulkAdd(['a', 'b', 'c'].map((x) => ({ id: 'sup-' + x, name: 'Shop ' + x.toUpperCase(), phone: '', createdAt: now })));
      await db.priceBook.bulkPut([pt('p1', 'MERCEDES', 100, 'sup-a'), pt('p2', 'Mercedes-Benz', 18000, 'sup-b'), pt('p3', 'Mercedes-Benz', 19000, 'sup-c')]);
      // a day counted, then an expense of it
      const cat = (await db.expenseCategories.toArray()).find((c) => c.code === 'other');
      const day = dubaiDate();
      const exp = await addExpense({ date: day, categoryId: cat.id, amountFils: 5000, vatFils: 0, method: 'cash', note: 'tea', noLimit: true });
      await db.expenseCategories.put({ id: 'cat-en', code: 'cat-en', nameRu: '', nameEn: 'Parking', monthlyLimitFils: 0, active: true });
      await closeCashDay(95000);
      // the import's year
      await db.vehicles.put({ id: 'ec-v-1', plate: { emirate: 'DXB', code: 'B', number: '43009' }, make: 'Kia', model: 'Rio', year: 2026, customerId: first.customerId, createdAt: now });
      return { company: first.customerId, fleet: fleet.map((o) => o.id), nameless: nameless.customerId, oily: oily.id, ask: ask.id, exp: exp.id, closing: (await db.cashClosings.toArray()).map((c) => c.differenceFils) };
    });
    const row = (db, id) => page.evaluate(async ([t, x]) => (await import('/src/db/db.ts')).db[t].get(x), [db, id]);

    // 1. the company's page: statement, jobs with their sums, cars
    await open('#/customers/' + s.company);
    await page.locator('[data-all-jobs]').first().waitFor();
    await wait(900);
    const order = await page.evaluate(() => {
      const top = (re, sel) => [...document.querySelectorAll(sel)].filter((x) => re.test(x.textContent) && x.offsetParent).map((x) => Math.round(x.getBoundingClientRect().top))[0];
      return { statement: top(/Выписка|Statement/, '.list-row'), jobs: top(/№/, '.list-row'), all: top(/./, '[data-all-jobs]'), cars: [...document.querySelectorAll('.list-row[data-route^="/vehicles/"]')].filter((x) => x.offsetParent).map((x) => Math.round(x.getBoundingClientRect().top))[0], n: document.querySelectorAll('.list-row[data-route^="/orders/"]').length };
    });
    check(order.statement < order.jobs && order.all < order.cars && order.jobs < order.cars, 'the statement, the jobs, then the cars', order);
    check(order.n === 8, 'eight jobs, the rest behind «Все»', order.n);
    await shot('company');
    await press(page.locator('[data-all-jobs]:visible').first());
    check(await until(async () => (await page.locator('.list-row[data-route^="/orders/"]:visible').count()) === 10), '«Все» — all ten');
    check(/250\.00/.test(await text(page.locator('.list-row[data-route^="/orders/"]:visible'))), 'a job’s row says its sum');
    const cl = page.locator('button.cl-car:visible').first();
    check((await cl.count()) > 0 && (await cl.boundingBox()).height >= 44, 'a car in the garage can be tapped');
    await press(cl);
    check(await until(async () => /#\/orders\//.test(page.url())), 'it opens the job', page.url());

    // 2. the customers: without a name — the number; a company — how many cars
    await open('#/customers');
    await wait(1500);
    const people = await text(page.locator(desk ? '.dt tbody tr:visible, [data-row]:visible' : '.list-row:visible'));
    check(/43001/.test(people), 'no name — the car’s number', people.slice(0, 300));
    check(!/Клиент без имени|No name/i.test(people), 'nobody is «Клиент без имени»');
    check(/1[01] (машин|cars)/.test(people), 'a company — the number of its cars', people.slice(0, 300));
    await shot('customers');

    // 3. the price book
    await open('#/parts?tab=prices');
    await wait(1500);
    const book = await text(page.locator('.list-row:visible, [data-row]:visible').filter({ hasText: /BRAKE PADS/i }));
    check(/180\.00/.test(book) && !/[^0-9]1\.00/.test(book), 'the usual price, not a misread one', book);
    check(!/MERCEDES,|, MERCEDES/.test(book), 'one make', book);
    await shot('prices');

    // 4. the oil in the job’s cost
    await open('#/orders/' + s.oily);
    await page.locator('[data-job-sums]:visible').first().waitFor();
    await wait(900);
    await press(page.locator('[data-job-sums]:visible .job-sums-cell, [data-job-sums]:visible .profit-hidden').first());
    check(await until(async () => /84\.00/.test(await text(page.locator('[data-job-sums]:visible')))), 'four litres off the shelf are in the cost', await text(page.locator('[data-job-sums]:visible')));
    check(/С полки|Off the shelf/.test(await text(page.locator('[data-job-sums]:visible, .job-sums-box:visible'))), 'it says «С полки»');
    await shot('shelf');

    // 5. the invoice's question
    await open('#/orders/' + s.ask);
    await wait(1500);
    const done = page.locator('button:visible').filter({ hasText: /^(Готово|Ready|Done)/ }).last();
    await press(done);
    await page.locator('[data-invoice-lines]:visible').waitFor({ timeout: 8000 });
    await wait(700);
    const lefts = await page.evaluate(() => {
      const box = document.querySelector('[data-invoice-lines]');
      return [...box.querySelectorAll('*')].filter((x) => /^(BULB|FRONT LOWER)/.test(x.textContent) && !x.children.length).map((x) => { const r = document.createRange(); r.selectNodeContents(x); return Math.round(r.getBoundingClientRect().left); });
    });
    check(lefts.length === 2 && Math.abs(lefts[0] - lefts[1]) <= 1, 'the names start in one column', lefts);
    await shot('invoice');

    // 6. the till: an expense of a day counted already
    await open('#/money?tab=book');
    await wait(1500);
    await shot('ledger');
    await page.evaluate(async (id) => (await import('/src/services/entries.ts')).updateEntry({ source: 'expense', id }, { amountFils: 7000 }), s.exp);
    const shut = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.cashClosings.toArray())[0]);
    check(shut.moved?.length === 1, 'the counted day says what moved it', shut);
    await open('#/money?tab=cash');
    await wait(1500);
    await shot('till');

    // 7. the archive’s step
    if (!desk) {
      await open('#/');
      await wait(1200);
      const arch = page.locator('[data-board-steps] button:visible').filter({ hasText: /Архив|Archive/ }).first();
      if (await arch.count()) await press(arch);
      else await fromMore(page, 'archive');
      await wait(1200);
      check((await page.locator('[data-archive-step]:visible').count()) > 0, 'the step in words', await text(page.locator('.job-row:visible')));
      await shot('archive');
    }

    // 8. the import’s year
    await open('#/settings?tab=data');
    await wait(1500);
    let years = page.locator('[data-doubtful-years]:visible').first();
    if (!(await years.count())) {
      const data = page.locator('button:visible, .list-row:visible').filter({ hasText: /^(Данные|Data)/ }).first();
      if (await data.count()) await press(data);
      await wait(900);
    }
    await years.scrollIntoViewIfNeeded().catch(() => undefined);
    check((await years.count()) > 0, 'the row of the import’s year', page.url());
    if (await years.count()) {
      await shot('years');
      await press(page.locator('[data-clear-years]:visible').first());
      check(await until(async () => (await row('vehicles', 'ec-v-1')).year === undefined), 'the year taken off');
      await wait(500);
      await press(page.locator('button:visible').filter({ hasText: /^(Отменить|Undo)$/ }).last());
      check(await until(async () => (await row('vehicles', 'ec-v-1')).year === 2026), '«Отменить» — back');
    }
    check((await wide()) <= 0, 'nothing wider than the screen');
  } catch (e) {
    errors.push(e.message.split('\n')[0]);
    console.log('FAIL', e.message.split('\n').slice(0, 4).join(' | '));
    await shot('fail').catch(() => {});
  }
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
