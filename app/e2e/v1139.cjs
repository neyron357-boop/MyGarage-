const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.139, the audit of 30/12/2026, package 5 («чистая доска»): under «Мне» the quotes ready to go stand first; a copy whose original was handed
 * over is under «Машины нет»; to the archive with money open — asked; red — only what is overdue on our side; a word of «Зам» does not stand
 * over the search and the tabs and goes by any tap; one button sends the quote. Everything is made up.
 *
 * Usage: BASE_URL=http://localhost:5181/ node e2e/v1139.cjs   WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1139');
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
      const { checkIn, changeStage } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { duplicateJob } = await import('/src/services/jobCopy.ts');
      const { quickInvoice, addPayment } = await import('/src/services/money.ts');
      const { db } = await import('/src/db/db.ts');
      const car = async (n, model, price) => {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: n }, make: 'Nissan', model, year: 2019, name: 'Test ' + model, phone: '', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
        if (price !== undefined) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: price, vatRateBp: 0 });
        return o.id;
      };
      const old = new Date(Date.now() - 30 * 3600_000).toISOString();
      const ready = await car('41001', 'Patrol', 30000);
      await db.items.where('orderId').equals(ready).modify({ createdAt: old });
      await db.orders.update(ready, { createdAt: old, arrivedAt: old, stageChangedAt: old, updatedAt: old });
      const orig = await car('41002', 'Sunny', 20000);
      const copy = (await duplicateJob(orig)).id;
      const owes = await car('41003', 'Tiida', 10000);
      await quickInvoice(owes);
      const need = await car('41004', 'Altima', 0);
      await db.items.where('orderId').equals(need).modify({ createdAt: old });
      const close = async () => {
        await quickInvoice(orig);
        await addPayment(orig, { kind: 'payment', method: 'cash', amountFils: 20000 });
        await changeStage(orig, 'closed');
      };
      window.__close = close;
      await close();
      return { ready, orig, copy, owes, need };
    });
    const order = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.orders.get(x), id);
    const row = (plate) => page.locator(desk ? '[data-row]:visible, .dcard:visible' : '.job-row:visible').filter({ hasText: plate }).first();
    const tab = (re) => page.locator('[data-board-quick] button:visible, [data-board-steps] button:visible').filter({ hasText: re }).first();
    await open('#/');
    await tab(/^(Мне|Me|Mine|My move)/).waitFor();
    await press(tab(/^(Мне|Me|Mine|My move)/));
    await wait(1200);
    const plates = () => page.evaluate(() => (document.querySelector('.screen[data-role="top"]') ?? document.body).innerText.match(/4100\d/g) ?? []);

    // 1. «Мне»: the ready quote first, though the others are fresher; the copy of the car gone is not here
    check((await plates())[0] === '41001', 'the ready quote first under «Мне»', await plates());
    check((await plates()).includes('41004') && !(await plates()).includes('41002'), 'the copy of a car gone is not under «Мне»', await plates());
    await shot('1-me');
    // 2. red — the quote not told for a day; a price waited for as long — not
    const red = (plate) => row(plate).evaluate((e) => !!e.querySelector('[data-late="true"]'));
    check((await red('41001')) && !(await red('41004')), 'red only what is ours to end', [await red('41001'), await red('41004')]);
    await press(tab(/^(Машины нет|No car|Not here|Car not here)/));
    await wait(900);
    check((await plates()).includes('41002'), 'the copy is under «Машины нет»', await plates());
    await shot('2-away');

    // 3. to the archive with an unpaid invoice — asked
    await press(tab(/^(Клиент|Customer|Client)/));
    await wait(900);
    const menu = async () => {
      const r = row('41003');
      await r.waitFor();
      if (desk) return r.click({ button: 'right' });
      const b = await r.boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const p = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p });
      await wait(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const toArchive = async () => {
      await menu();
      const item = page.locator('[role="menuitem"]:visible, .mantine-Modal-content .list-row:visible').filter({ hasText: /^(В архив|To archive|Archive)/ }).first();
      await item.waitFor();
      await wait(400);
      await press(item);
    };
    await toArchive();
    const ask = page.locator('[data-archive-ask="invoice"]:visible');
    await ask.waitFor();
    await wait(500);
    check(/100\.00/.test(await text(ask)), 'the sum not paid is said', await text(ask));
    check((await wide()) <= 0, 'nothing wider than the screen');
    await shot('3-archive');
    check(!(await order(s.owes)).archivedAt, 'not in the archive yet');
    // on credit — the payment sheet at «В долг»
    await press(page.locator('[data-archive-debt]:visible'));
    check(await until(async () => (await page.locator('.mantine-Modal-content canvas:visible').count()) > 0), 'on credit — with the signature');
    await wait(500);
    await shot('4-debt');
    await page.keyboard.press('Escape');
    await until(async () => (await page.locator('.mantine-Modal-content:visible').count()) === 0);
    await wait(600);
    // to the archive all the same, and back
    await toArchive();
    await press(page.locator('[data-archive-go]:visible'));
    check(await until(async () => !!(await order(s.owes)).archivedAt), '«В архив» all the same');
    await press(page.locator('.mantine-Notification-root button:visible').filter({ hasText: /Отменить|Undo/ }).last());
    check(await until(async () => !(await order(s.owes)).archivedAt), '«Отменить» — back');
    await wait(700);
    // the invoice cancelled — asked, then the credit note and the archive
    await toArchive();
    await press(page.locator('[data-archive-cancel]:visible'));
    await wait(600);
    await shot('5-cancel');
    await press(page.locator('.mantine-Modal-content button:visible').filter({ hasText: /^(Отменить инвойс|Cancel (the )?invoice)$/ }).last());
    check(await until(async () => !!(await order(s.owes)).archivedAt), 'cancelled and archived');
    const types = await page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(x).toArray()).map((i) => i.type === 'credit_note'), s.owes);
    check(types.length === 2 && types.includes(true), 'by a credit note', types);

    // 4. a word of «Зам»
    const news = (k) => page.evaluate(async (key) => (await import('/src/services/news.ts')).tellNews('answer', { key, title: 'Test agreed · Nissan Patrol', body: '«ok»', url: '#/' }), 'answer:' + k);
    await wait(1200);
    await news('n1');
    const says = page.locator('.zam-says');
    await says.waitFor();
    await wait(600);
    if (!desk) {
      const gap = await page.evaluate(() => document.querySelector('.zam-says').getBoundingClientRect().top - document.querySelector('.screen[data-role="top"] [data-board-quick]').getBoundingClientRect().bottom);
      check(gap >= 0, 'under the tabs, not over them', gap);
    }
    await shot('6-says');
    await press(tab(/^(Мне|Me|Mine|My move)/));
    check(await until(async () => (await says.count()) === 0), 'a tap elsewhere — it goes');
    check(await until(async () => (await plates())[0] === '41001'), '…and the tap did its work', await plates());

    // 5. the ready quote: said on the job, sent by the one button at the bottom
    await page.evaluate(async (x) => (await import('/src/db/db.ts')).db.orders.update(x, { asks: [{ id: 'a', supplierId: 'x', phone: '', at: new Date().toISOString(), items: [], text: '', via: 'link' }] }), s.ready);
    await open('#/orders/' + s.ready);
    await page.locator('[data-autopilot="quote"]:visible').waitFor();
    await wait(700);
    check((await page.locator('[data-to-client]:visible').count()) === 1 && (await page.locator('[data-autopilot-send]').count()) === 0, 'one button for the ready quote');
    await shot('7-quote');
  } catch (e) {
    errors.push(e.message.split('\n')[0]);
    console.log('FAIL', e.message.split('\n').slice(0, 4).join(' | '));
    await shot('fail').catch(() => {});
  }
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
