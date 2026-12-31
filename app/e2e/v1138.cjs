const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.138, the audit of 30/12/2026, package 4 («меньше касаний»): a part's ready price in one tap, its cost while the profit is shown;
 * parts nobody named a price of — «Спросить ещё»; the invoice rounded in its window; paid and handed over in one; the things to do
 * ticked together. Everything is made up.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1138.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1138');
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
      const { addItem } = await import('/src/services/estimate.ts');
      const { db } = await import('/src/db/db.ts');
      const { addTodo } = await import('/src/services/todos.ts');
      const car = (n, make, model) => checkIn({ plate: { emirate: 'DXB', code: 'K', number: n }, make, model, year: 2019, name: 'Test Person', phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
      await db.suppliers.bulkAdd([1, 2, 3, 4].map((n) => ({ id: 's' + n, name: 'TEST SHOP ' + n, phone: '+97150000000' + n, createdAt: '', updatedAt: '' })));
      const o = await car('31021', 'Toyota', 'Hiace');
      const add = (id, titleEn, over = {}) => addItem(id, { kind: 'part', block: 'A', titleEn, unitPriceFils: 0, ...over });
      await db.orders.update(o.id, { labourOff: true });
      const pads = await add(o.id, 'FRONT BRAKE PAD', { costPriceFils: 10000 });
      const lamp = await add(o.id, 'FOG LAMP LEFT');
      const belt = await add(o.id, 'FAN BELT');
      const days = new Date(Date.now() - 2 * 86400000).toISOString();
      await db.orders.update(o.id, { asks: [{ id: 'a1', supplierId: 's1', phone: '971500000001', at: days, items: [lamp.id, belt.id], text: 'x', via: 'server' }] });
      const p = await car('31022', 'Nissan', 'Urvan');
      await db.orders.update(p.id, { labourOff: true });
      await add(p.id, 'OIL FILTER', { unitPriceFils: 34570 });
      await (await import('/src/services/flow.ts')).approveAll(p.id);
      for (const w of ['Call the paint shop', 'Send the photos', 'Buy oil', 'Check the lift']) await addTodo(w);
      return { ask: o.id, pay: p.id, pads: pads.id };
    });
    const item = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(x), id);
    const order = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.orders.get(x), id);
    const undo = page.locator('.undo-toast button:visible').last();

    // 1. the ready price
    await open('#/orders/' + s.ask);
    const take = page.locator('[data-ready-take]:visible');
    check(await until(async () => (await take.count()) === 1), 'one part has its price ready', await take.count());
    check(/125|126/.test(await text(take)), 'its sum — the cost, the step, VAT', await text(take));
    check((await page.locator('[data-line-cost]:visible').count()) === 0, 'the cost is not said while the profit is closed');
    // 2. silent shops
    // (v1.152: on the parts themselves — the pill «Спросить», its menu says whom)
    const more = page.locator('[data-pill="ask"]:visible');
    check(await until(async () => (await more.count()) === 2), 'two parts without a price — «Спросить»', await more.count());
    await press(more.first());
    const ways = page.locator('.pill-menu:visible');
    await ways.waitFor();
    check(/2 /.test(await text(ways)) && /3/.test(await text(ways)), 'two parts, three shops', await text(ways));
    check(!(await text(ways)).includes('SHOP 1'), 'not the shop asked already');
    await page.keyboard.press('Escape');
    await wait(400);
    check((await wide()) <= 0, 'no wider than the screen');
    await wait(900);
    await shot('1-job');
    await press(take);
    check(await until(async () => (await item(s.pads)).unitPriceFils === 12000), 'one tap — the price is on the line', (await item(s.pads)).unitPriceFils);
    await wait(500);
    await shot('2-taken');
    await undo.click();
    check(await until(async () => (await item(s.pads)).unitPriceFils === 0), '«Отменить» takes it off');
    check(await until(async () => (await take.count()) === 1), 'and it is ready again');
    // the cost — with the eye open
    const eye = page.locator('[data-job-earn]:visible').first();
    if (await eye.count()) {
      await press(eye);
      check(await until(async () => /100/.test(await text(page.locator('[data-line-cost]:visible')))), 'the profit shown — the cost is said', await text(page.locator('[data-line-cost]')));
      await wait(500);
      await shot('3-cost');
    } else check(false, 'the profit has its eye');

    // 5. the invoice rounded in its window
    await open('#/orders/' + s.pay);
    const main = (re) => page.locator('button:visible').filter({ hasText: re }).last();
    await until(async () => (await main(/^(Готово|Done)/).count()) > 0);
    await wait(900);
    await press(main(/^(Готово|Done)/));
    const round = page.locator('[data-invoice-round]:visible');
    await round.waitFor();
    const chip = round.locator('.chip').nth(1);
    const sums = await text(round);
    await press(chip);
    check(await until(async () => (await page.locator('[data-invoice-off]:visible').count()) === 1), 'a round sum picked — what it takes off is said', sums);
    await wait(500);
    await shot('4-round');
    await page.keyboard.press('Escape');
    await wait(700);
    check(!(await page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(x).toArray()).some((i) => i.kind === 'discount'), s.pay)), 'the window closed — no discount on the job');
    await press(main(/^(Готово|Done)/));
    await round.waitFor();
    check((await round.locator('.chip[data-active="true"]').count()) === 0, 'opened again — nothing picked');
    await press(round.locator('.chip').nth(1));
    await press(page.locator('.mantine-Modal-content button:visible').filter({ hasText: /^(Выписать инвойс|Issue)/ }).last());
    const invoices = () => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(x).toArray()).map((i) => i.totalFils), s.pay);
    check(await until(async () => (await invoices()).length === 1), 'issued');
    check((await invoices())[0] === 36000, 'for the round sum', await invoices());

    // 8. paid and handed over
    await until(async () => (await main(/^(Оплата|Pay)/).count()) > 0);
    await wait(900);
    await press(main(/^(Оплата|Pay)/));
    const leave = page.locator('[data-pay-leave]:visible');
    await leave.waitFor();
    const save = page.locator('[data-pay-save]:visible');
    check((await leave.getAttribute('aria-checked')) === 'true' && /(выдать|hand over)/.test(await text(save)), 'the car goes with the payment', await text(save));
    // (its words measured themselves: the label's box is as wide as they are, whatever the button's)
    const inside = (say) => save.evaluate((e, words) => {
      const l = e.querySelector('.mantine-Button-label');
      const was = l.textContent;
      if (words) l.textContent = words;
      const r = document.createRange();
      r.selectNodeContents(l);
      const [t, box, icon] = [r.getBoundingClientRect(), e.getBoundingClientRect(), e.querySelector('svg').getBoundingClientRect()];
      const ok = t.right <= box.right - 8 && icon.left >= box.left + 8 && t.top >= box.top && t.bottom <= box.bottom;
      if (words) l.textContent = was;
      return ok;
    }, say);
    check(await inside(), 'the button says it whole');
    check(await inside('Наличными · 12,360.00 · и выдать'), 'thousands too');
    check(await inside('Наличными · 12,360.00 · день закрыт · и выдать'), 'a closed day too');
    await wait(500);
    await shot('5-pay');
    // a part of the sum — it stays
    const sum = page.locator('.mantine-Modal-content input:visible').first();
    await sum.fill('100');
    check(await until(async () => (await leave.count()) === 0), 'a part of the sum — no hand-over');
    await sum.fill('360');
    await leave.waitFor();
    await press(save);
    check(await until(async () => (await order(s.pay)).stage === 'closed'), 'paid and handed over', (await order(s.pay)).stage);
    if (!desk) check(await until(async () => /#\/$/.test(page.url())), 'back on the board', page.url());
    await wait(700);
    await shot('6-gone');
    await undo.click();
    check(await until(async () => (await order(s.pay)).stage !== 'closed'), '«Отменить» — the car is back');
    check(await until(async () => (await page.evaluate(async (x) => (await import('/src/db/db.ts')).db.payments.where('orderId').equals(x).count(), s.pay)) === 0), 'and the money is not taken');
    if (!desk) {
      // Back once — out of the board's first screen, not a second time into the job
      check(await page.evaluate(() => !document.querySelector('.mantine-Modal-content')), 'no sheet left');
    }

    // 4. ticked together
    await open('#/todo/all');
    const all = page.locator('[data-day-done-all]:visible').first();
    check(await until(async () => (await all.count()) === 1), '«Отметить все»');
    await wait(900);
    await shot('7-todos');
    const opened = () => page.evaluate(async () => (await (await import('/src/db/db.ts')).db.todos.toArray()).filter((x) => !x.doneAt).length);
    await press(all);
    check(await until(async () => (await opened()) === 0), 'all four done', await opened());
    await wait(500);
    await shot('8-done');
    await undo.click();
    check(await until(async () => (await opened()) === 4), '«Отменить» — all four back', await opened());
    check(errors.length === 0, 'nothing in the console');
  } catch (e) {
    await shot('error').catch(() => undefined);
    errors.push(e.message);
  }
  await browser.close();
  if (errors.length) {
    console.log('ERRORS', errors);
    process.exit(1);
  }
  console.log('OK');
})();
