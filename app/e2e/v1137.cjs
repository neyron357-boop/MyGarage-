const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { unfoldBuy } = require('./buyfold.cjs');

/*
 * v1.137, the audit of 30/12/2026, package 3: a part's price by three steps to five dirhams, what the shop asks now of a line the customer
 * agreed to, a sale under its cost in red, a line renamed after its shop was asked. Everything is made up.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1137.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1137');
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
    const id = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { db } = await import('/src/db/db.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '31011' }, make: 'Toyota', model: 'Hiace', year: 2019, name: 'Test Person', phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
      const s = 'sup-1';
      await db.suppliers.add({ id: s, name: 'TEST PARTS', phone: '+971500000001', createdAt: '', updatedAt: '' });
      const add = (titleEn, over = {}) => addItem(o.id, { kind: 'part', block: 'A', titleEn, unitPriceFils: 0, ...over });
      const lamp = await add('FOG LAMP LEFT');
      const pads = await add('FRONT BRAKE PAD', { unitPriceFils: 33000 });
      const belt = await add('FAN BELT', { unitPriceFils: 9000 });
      await add('OIL FILTER');
      const offer = (costFils, n) => ({ id: 'of-' + n, kind: 'oem', costFils, supplierId: s, msg: 'false_x_' + n });
      await db.orders.update(o.id, { asks: [{ id: 'a1', supplierId: s, phone: '971500000001', at: new Date().toISOString(), items: [lamp.id, pads.id], names: { [lamp.id]: 'FOG LAMP LEFT', [pads.id]: 'FRONT BRAKE PAD' }, text: 'x', via: 'link', replies: [] }] });
      await updateItem(lamp.id, { offers: [offer(12000, 1)], costPriceFils: 12000, supplierId: s, unitPriceFils: 14500, titleEn: 'FOG LAMP LEFT & RIGHT' });
      await updateItem(belt.id, { costPriceFils: 11000 });
      await db.items.update(pads.id, { approvalState: 'approved', offers: [offer(33000, 2)], costPriceFils: 30000, supplierId: s, shopNow: { fils: 33000, was: 30000, offer: 'of-2', supplierId: s, who: 'TEST PARTS', at: new Date().toISOString() } });
      return o.id;
    });
    await open('#/orders/' + id);
    const again = page.locator('[data-ask-again]:visible');
    check(await until(async () => (await again.count()) === 1), 'a renamed line asks to be asked again', await again.count());
    await wait(900);
    check(/330/.test(await text(page.locator('[data-shop-now]:visible'))), 'what the shop asks now', await text(page.locator('[data-shop-now]')));
    const red = page.locator('.price-tap-row[data-loss]:visible');
    check((await red.count()) === 1, 'one sum under its cost', await red.count());
    const ink = await red.evaluate((e) => getComputedStyle(e).color);
    check(((c) => c[0] > 160 && c[1] < 130 && c[2] < 130)(ink.match(/\d+/g).map(Number)), 'it is red', ink);
    check((await wide()) <= 0, 'no wider than the screen');
    await shot('1-job');
    await again.scrollIntoViewIfNeeded();
    // «+ Цена»: the cost typed — the price by its step, to five dirhams
    await press(page.locator('.price-add:visible').first());
    // (v1.152: nobody was asked about it — «Спросить» has two ways)
    const byHand = page.locator('[data-pill-price]:visible');
    await wait(400);
    if (await byHand.count()) await press(byHand);
    const cost = page.locator('.price-block [data-sum="cost"] input:visible');
    await cost.waitFor();
    await wait(700);
    for (const [c, p] of [['50', '75'], ['120', '145'], ['300', '330']]) {
      await cost.fill(c);
      const price = page.locator('.price-block [data-sum="price"] input:visible');
      check(await until(async () => parseFloat((await price.inputValue()).replace(/,/g, '')) === Number(p)), 'cost ' + c + ' — price ' + p, await price.inputValue());
    }
    await shot('2-price');
    const chips = await text(page.locator('[data-markup-chips] button'));
    check(/10/.test(chips) && (await page.locator('[data-markup-chips] button[data-active]').count()) === 1, 'the step among the chips, lit', chips);
    // the lit chip is one, though two come to one sum (cost 20: 40 % and 45 % — 30 both)
    await cost.fill('20');
    await wait(400);
    check((await page.locator('[data-markup-chips] button[data-active]').count()) === 1, 'one chip lit', await page.locator('[data-markup-chips] button[data-active]').count());
    // typed by hand — it stays, whatever the cost
    const typed = page.locator('.price-block [data-sum="price"] input:visible');
    await typed.fill('44');
    await cost.fill('60');
    await wait(400);
    check(parseFloat(await typed.inputValue()) === 44, 'a price typed by hand stays', await typed.inputValue());
    // the shop's new price — in «Заказать» too, before anything is ordered at the old one
    await open('#/orders/' + id);
    await until(async () => (await page.locator('[data-shop-now]:visible').count()) > 0);
    await wait(900);
    await press(page.locator(`:is([data-line-act="buy"], [data-part-act="buy"]):visible`).first());
    const buySheet = page.locator('.mantine-Modal-content.buy-sheet');
    await buySheet.waitFor();
    await wait(900);
    check(/330/.test(await text(buySheet.locator('[data-buy-set="shops"] .buy-set-warn'))), '…on the closed «Магазин» at once');
    await unfoldBuy(buySheet, 'shops', press);
    const said = buySheet.locator('[data-buy-old="new"]');
    check(await until(async () => (await said.count()) === 1), '«Заказать» says the new price too');
    check(/330/.test(await text(said)), 'which one', await text(said));
    await wait(700);
    await shot('4-buy');
    // the job by its number: first
    const number = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).number, id);
    await page.evaluate(async (n) => {
      const { checkIn } = await import('/src/services/orders.ts');
      await checkIn({ plate: { emirate: 'DXB', code: 'L', number: String(n) + '77' }, make: 'Nissan', model: 'Urvan', year: 2020, name: 'Other Person', phone: '', docLanguage: 'en', complaint: 'Oil', arrivedNow: true });
    }, number);
    await open('#/search?q=' + number);
    const exact = page.locator('[data-search-exact]:visible');
    check(await until(async () => (await exact.count()) === 1), 'the job of the number typed');
    await wait(900);
    const above = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.list-row')].filter((e) => e.offsetParent);
      return !!rows[0]?.closest('[data-search-exact]');
    });
    check(above, 'it is above everything found');
    await shot('4-search');
    if (desk) {
      await open('#/');
      await wait(1200);
      await page.keyboard.press('Control+k');
      await page.locator('.desk-pal-field input').fill(String(number));
      const first = page.locator('.desk-pal-row[data-selected]');
      check(await until(async () => (await text(first)).includes('№' + number)), 'Ctrl K: the job is the picked row', await text(first));
      await wait(400);
      await shot('5-palette');
      await page.keyboard.press('Enter');
      check(await until(async () => page.url().includes('/orders/' + id)), 'Enter opens it', page.url());
    } else {
      // a receipt with no word of how it was paid
      await open('#/');
      await wait(1200);
      await page.evaluate(async () => {
        const ai = await import('/src/services/ai.ts');
        ai.setAiTransport(async (path) => {
          if (path !== 'receipt') throw new Error('not here');
          return { isReceipt: true, kind: 'parts', vendor: 'TEST STAR PARTS', invoiceNo: 'T-1', date: '', dateText: '', items: [{ name: 'FAN BELT', qty: 1, unitPrice: 35, total: 35 }], subtotal: 35, vat: 1.75, total: 36.75, paymentMethod: '', confidence: 0.95 };
        });
      });
      const paper = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 600;
        c.height = 800;
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 600, 800);
        g.fillStyle = '#111';
        g.font = '30px Arial';
        g.fillText('TEST STAR PARTS', 40, 80);
        return c.toDataURL('image/jpeg', 0.85).split(',')[1];
      });
      await page.locator('input[data-quick-receipt]').first().setInputFiles({ name: 'r.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(paper, 'base64') });
      const ask = page.locator('[data-receipt-ask]');
      await ask.waitFor({ timeout: 60000 });
      check(await until(async () => (await page.locator('[data-way-ask]').count()) === 1), 'it asks how it was paid');
      check((await ask.locator('[data-way][data-active="true"]').count()) === 0, 'no way is lit');
      await wait(900);
      await shot('6-receipt');
      const job = ask.locator('[data-suggest-jobs] .chip').first();
      await job.tap();
      check(await until(async () => (await job.getAttribute('data-active')) === 'true'), 'the job tapped stays, lit');
      const e = () => page.evaluate(async () => (await (await import('/src/db/db.ts')).db.expenses.toArray())[0]);
      check((await e()).wayAsk === true && (await e()).method === 'cash', 'counted as cash, with a question', await e());
      await wait(500);
      await ask.locator('[data-way="cash"]').tap();
      check(await until(async () => !(await e()).wayAsk), 'cash said by a person — no question left', await e());
      check(await until(async () => (await page.locator('[data-way-ask]').count()) === 0 && (await ask.locator('[data-way-row="cash"] .entry-ic[data-on]').count()) === 1), 'cash is named in its row, on the ink');
      await shot('7-receipt-said');
      const moves = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.cashMovements.toArray()).length);
      check(moves === 1, 'one movement of the cash', moves);
    }
    // the settings: three steps
    await open('#/settings?tab=rules');
    await wait(1500);
    await shot('3-settings');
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
