const fs = require('fs');
const path = require('path');
const { openJobTab } = require('./jobtab.cjs');
const { chromium } = require('playwright');
const { unfoldBuy } = require('./buyfold.cjs');

/*
 * v1.111 (№128) — the golden rule of buying, as the manager's hand does it: «Заказать» on a job — the price first, then the customer's
 * yes (a screenshot), then the owner (asked through «Проверить и отправить», the cash box short — the card by itself), his yes (a
 * screenshot, taken back, then aloud), and only then the order to the shops; the job's row while it waits, its history; and with no
 * WhatsApp of the garage — nothing said to be sent. Everything is made up; the garage's server is played in the page.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/buyok.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'buyok');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const T = {
  ru: { order: 'Заказать', price: /Нужна цена · 1/, clientQ: 'Клиент согласен', ask: /^Спросить владельца$/, short: /В кассе 120\.00 · не хватает 226\.50/, okShot: /Подтвердил · скрин/, go: /^Заказать · 346\.50$/, waits: /^ждём владельца · \d\d:\d\d/, said: /^владелец подтвердил · \d\d:\d\d/, off: 'Снять', undo: 'Отменить', original: /оригинал/i, hist: [/Клиент согласен/, /Владельцу на подтверждение закупки/, /Владелец подтвердил закупку/, /Подтверждение владельца снято/], send: /^Отправить/ },
  en: { order: 'Order', price: /Price needed · 1/, clientQ: 'Customer agreed', ask: /^Ask the owner$/, short: /In the till 120\.00 · short 226\.50/, okShot: /Confirmed · screenshot/, go: /^Order · 346\.50$/, waits: /^waiting for the owner · \d\d:\d\d/, said: /^owner confirmed · \d\d:\d\d/, off: 'Take back', undo: 'Undo', original: /original|genuine/i, hist: [/customer agreed/i, /Purchase sent to the owner/, /Owner confirmed the purchase/, /confirmation taken back/], send: /^Send/ },
}[L];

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
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const top = (sel) => page.locator(desk ? sel : `.screen[data-role="top"] ${sel}`);
  const shot = async (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());

  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const { jobId, ids, a, b } = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 12000 });
      window.__sent = [];
      window.__play = async () => {
        setWaTransport(async (p, init) => {
          if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
          if (p === 'chats') return { chats: [{ id: '971501230000@c.us', name: 'Omar', group: false, phone: '971501230000', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
          if (p === 'messages') return { messages: [], more: false };
          if (p === 'number') return { ok: true, chat: 'x@c.us' };
          if (p === 'outbox') {
            const items = init?.body?.items ?? [];
            window.__sent.push(...items);
            return { items: items.map((x) => ({ key: x.key, state: 'sent' })) };
          }
          return {};
        });
        await refreshWa();
      };
      await window.__play();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const wa = (phone) => ({ phone, whatsapp: phone, waBy: 'hand' });
      await db.suppliers.bulkPut([{ id: 'x-a', name: 'Desert Spare Parts Trading LLC', ...wa('+971501110001') }, { id: 'x-b', name: 'Al Noor Auto Parts', ...wa('+971501110002') }]);
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '12800' }, make: 'Toyota', model: 'Camry', year: 2019, name: 'Buy Test', phone: '050 128 0128', docLanguage: 'en', complaint: '', arrivedNow: true });
      const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Water pump', unitPriceFils: 30000 });
      await updateItem(pump.id, { offers: [{ id: 'of1', kind: 'oem', costFils: 21000, supplierId: 'x-a' }] });
      const thermo = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Thermostat', qty: 2, unitPriceFils: 9000 });
      await updateItem(thermo.id, { offers: [{ id: 'of2', kind: 'aftermarket', brand: 'Aisin', costFils: 3000, supplierId: 'x-a' }] });
      const cap = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 7000 });
      await updateItem(cap.id, { supplierId: 'x-b' });
      return { jobId: o.id, ids: [pump.id, thermo.id, cap.id], a: 'x-a', b: 'x-b' };
    });
    // A made-up picture of a chat.
    const pic = Buffer.from(
      (
        await page.evaluate(() => {
          const c = Object.assign(document.createElement('canvas'), { width: 780, height: 1200 });
          const g = c.getContext('2d');
          g.fillStyle = '#e7ddd3';
          g.fillRect(0, 0, 780, 1200);
          g.fillStyle = '#d9fdd3';
          g.fillRect(260, 200, 480, 300);
          g.fillStyle = '#fff';
          g.fillRect(40, 560, 300, 90);
          g.fillStyle = '#111';
          g.font = '40px sans-serif';
          g.fillText('Ok, go ahead', 70, 620);
          return c.toDataURL('image/png');
        })
      ).split(',')[1],
      'base64',
    );
    const file = { name: 'screenshot.png', mimeType: 'image/png', buffer: pic };
    const events = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.events.where('orderId').equals(id).toArray()).filter((e) => e.type.startsWith('buy_')).map((e) => e.type), jobId);
    const sheet = page.locator('.mantine-Modal-content.buy-sheet');
    const unfold = (name) => unfoldBuy(sheet, name, press);
    const row = (who) => sheet.locator(`[data-buy-step="${who}"]`);
    const open = async () => {
      await press(top(`:is([data-line-act="buy"], [data-part-act="buy"])`));
      await sheet.waitFor({ timeout: 8000 });
      await wait(700);
    };

    await page.goto(BASE + `#/orders/${jobId}`);
    await top(`:is([data-line-act="buy"], [data-part-act="buy"])`).waitFor({ timeout: 15000 });
    await wait(500);
    await open();
    // 1. a part without a price: nobody is asked about «сколько-то»
    const next = sheet.locator('[data-buy-next]');
    check(T.price.test(await next.innerText()), `a part without a price — said on the button: ${await next.innerText()}`);
    await shot('1-price');
    await press(next);
    await wait(700);
    await sheet.locator(`[data-buy-part="${ids[2]}"] input`).fill('60');
    await wait(500);
    // 2. the customer
    check((await next.innerText()) === T.clientQ, 'then — whether the customer agrees');
    check((await sheet.locator('[data-buy-go]').count()) === 0, 'no order can go yet');
    await unfold('pay');
    check(T.short.test(await sheet.locator('[data-buy-cash]').innerText()), `the cash box is short — said: ${await sheet.locator('[data-buy-cash]').innerText()}`);
    check((await sheet.locator('[data-buy-pay="card"]').getAttribute('aria-checked')) === 'true' && (await sheet.locator('[data-buy-pay="cash"]').getAttribute('aria-disabled')) === 'true', 'the card by itself, cash cannot be picked');
    await (desk ? sheet.locator('[data-buy-pay="cash"]').click({ force: true }) : sheet.locator('[data-buy-pay="cash"]').tap({ force: true }));
    check((await sheet.locator('[data-buy-pay="card"]').getAttribute('aria-checked')) === 'true', '…nor by a tap');
    check((await row('owner').locator('[data-buy-spoken]').count()) === 0, 'the owner’s row waits for the customer');
    await press(sheet.locator('[data-buy-price]').nth(2));
    await wait(400);
    await shot('2-client');
    const fits = await sheet.evaluate((el) => {
      const s = el.closest('.mantine-Modal-inner')?.querySelector('.mantine-Modal-body, .mantine-Modal-content') ?? el;
      const box = [...el.querySelectorAll('*')].concat(el).find((x) => x.scrollHeight - x.clientHeight > 2 && /auto|scroll/.test(getComputedStyle(x).overflowY));
      return { over: box ? box.scrollHeight - box.clientHeight : 0, wide: s.scrollWidth - s.clientWidth };
    });
    console.log('   the sheet: more than a screen by', fits.over, 'px, wider by', fits.wide);
    check(fits.wide <= 0, 'nothing is wider than the sheet');
    // (on a computer the screenshot is pasted — Ctrl+V; a file that is no picture is not a yes)
    const paste = (type) =>
      page.evaluate(
        ({ b64, type: kind }) => {
          const d = new DataTransfer();
          d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'pasted', { type: kind }));
          document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        },
        { b64: pic.toString('base64'), type },
      );
    if (desk) {
      await paste('application/pdf');
      await wait(500);
      check((await row('client').getAttribute('data-state')) === 'none', 'a PDF pasted — nothing said');
      await paste('image/png');
    } else await row('client').locator('[data-buy-shot-input]').setInputFiles([file]);
    await sheet.locator('[data-buy-step="client"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(500);
    await row('client').locator('[data-buy-shot-open]').waitFor({ timeout: 8000 });
    check((await row('client').locator('[data-buy-shot-open]').count()) === 1, 'his screenshot — on the row');
    // 3. the owner asked
    check(T.ask.test(await next.innerText()) && /^Omar · /m.test(await row('owner').innerText()) && /^346\.50$/.test(await sheet.locator('.buy-sum-figure').innerText()), `then the owner: ${await next.innerText()} — ${(await row('owner').innerText()).replace(/\s+/g, ' ')}, ${await sheet.locator('.buy-sum-figure').innerText()}`);
    check(await next.evaluate((el) => el.querySelector('.mantine-Button-label').scrollWidth <= el.clientWidth - 8), 'the button’s words fit in it');
    await shot('3-owner');
    await press(sheet.locator('[data-buy-ask-owner]'));
    const review = page.locator('.mantine-Modal-content').filter({ hasText: 'Parts to buy' });
    await review.waitFor({ timeout: 10000 });
    await wait(500);
    const words = (await review.locator('textarea').first().inputValue().catch(() => '')) || (await review.innerText());
    check(/WATER PUMP \(original\) — 210\.00 AED/.test(words) && /not enough, short 226\.50 AED\. Card payment only\./.test(words) && /Customer agreed · \d\d\/\d\d\/\d{4} \d\d:\d\d · WhatsApp/.test(words), 'the words to the owner: the parts, the cash short, the customer’s yes');
    check(!/300|315|90\.00|189/.test(words), 'never what the customer pays');
    await shot('4-review');
    check(!(await events()).includes('buy_asked'), 'not «asked» while it was not sent');
    await press(review.getByRole('button', { name: T.send }).first());
    await review.waitFor({ state: 'detached', timeout: 10000 });
    for (let k = 0; k < 20 && !(await events()).includes('buy_asked'); k++) await wait(250);
    check((await events()).includes('buy_asked'), 'sent — asked');
    const state = top('[data-buy-state-row]');
    await state.waitFor({ timeout: 8000 });
    check(T.waits.test((await state.innerText()).replace(/\u00a0/g, ' ')), `the job says it: ${await state.innerText()}`);
    await state.scrollIntoViewIfNeeded();
    await wait(400);
    await shot('5-job-waits');
    // 4. the page opened anew: the sheet is as he was asked
    await page.reload();
    await page.evaluate(() => 0);
    await wait(1200);
    await state.waitFor({ timeout: 15000 });
    await press(top('[data-part-act="buy"]'));
    await sheet.waitFor({ timeout: 8000 });
    await wait(900);
    await unfold('shops');
    check((await row('owner').getAttribute('data-state')) === 'asked' && (await sheet.locator('[data-buy-part][data-on]').count()) === 3, 'opened again after a restart: the three parts and «asked»');
    check(T.okShot.test(await next.innerText()), `the button: ${await next.innerText()}`);
    await shot('6-asked');
    // …his offers too; another shop for all of them — its price is not made up of the first one's in silence; back — as he was asked
    const pump = sheet.locator(`[data-buy-part="${ids[0]}"]`);
    check(T.original.test(await pump.innerText()) && /210\.00/.test(await pump.innerText()), `the offer he was asked about: ${(await pump.innerText()).replace(/\s+/g, ' ')}`);
    const chip = sheet.locator(`[data-buy-to-row] [data-supplier="${b}"]`);
    await press(chip);
    await wait(400);
    check((await pump.locator('[data-buy-price-of]').count()) === 1, `another shop for all — whose price it is: ${(await pump.innerText()).replace(/\s+/g, ' ')}`);
    await press(chip);
    await wait(400);
    check((await pump.locator('[data-buy-price-of]').count()) === 0 && (await row('owner').getAttribute('data-state')) === 'asked', '…and back');
    await row('owner').locator('[data-buy-shot-input]').setInputFiles([file, file]);
    await sheet.locator('[data-buy-step="owner"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(500);
    check(T.go.test(await sheet.locator('[data-buy-go]').innerText()), `both agreed — the order: ${await sheet.locator('[data-buy-go]').innerText()}`);
    await shot('7-ok');
    await press(row('owner').locator('[data-buy-shot-open]'));
    await page.locator('.viewer').waitFor({ timeout: 8000 });
    await wait(700);
    await shot('8-viewer');
    await press(page.locator('.viewer button[aria-label]').first());
    await page.locator('.viewer').waitFor({ state: 'detached', timeout: 5000 });
    await wait(500);
    // 5. taken back, and said aloud
    await press(row('owner').locator('[data-buy-off]'));
    const q = page.locator('.mantine-Modal-content').filter({ hasText: T.off }).last();
    await q.getByRole('button', { name: T.off, exact: true }).waitFor({ timeout: 8000 });
    await wait(400);
    await shot('9-take-back');
    await press(q.getByRole('button', { name: T.off, exact: true }));
    await sheet.locator('[data-buy-step="owner"][data-state="asked"]').waitFor({ timeout: 8000 });
    check((await sheet.locator('[data-buy-go]').count()) === 0, 'taken back — no order again');
    await wait(600);
    await press(row('owner').locator('[data-buy-spoken]'));
    await sheet.locator('[data-buy-step="owner"][data-state="ok"]').waitFor({ timeout: 8000 });
    // a price raised after his yes: he is asked again
    await press(sheet.locator(`[data-buy-part="${ids[2]}"] [data-buy-price]`));
    await wait(500);
    await sheet.locator(`[data-buy-part="${ids[2]}"] input`).fill('80');
    await wait(500);
    check((await row('owner').getAttribute('data-state')) === 'none' && (await sheet.locator('[data-buy-go]').count()) === 0, `dearer than he confirmed — again: ${(await row('owner').innerText()).replace(/\s+/g, ' ')}`);
    await shot('10-dearer');
    await press(sheet.locator(`[data-buy-part="${ids[2]}"] [data-buy-price]`));
    await wait(500);
    // 6. no WhatsApp of the garage here: the owner is asked by the phone's share sheet (a PC — copied), from that moment
    await page.evaluate(async () => {
      (await import('/src/services/whatsapp.ts')).setWaTransport(undefined);
      window.__shared = [];
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => void window.__shared.push(d.text) });
      const write = async (text) => void window.__shared.push(text);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    });
    await wait(300);
    await press(sheet.locator('[data-buy-ask-owner]'));
    await sheet.locator('[data-buy-step="owner"][data-state="asked"]').waitFor({ timeout: 8000 });
    const shared = await page.evaluate(() => window.__shared);
    const lastAsk = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.events.where('orderId').equals(id).toArray()).filter((e) => e.type === 'buy_asked').sort((x, y) => (x.at < y.at ? -1 : 1)).at(-1).payload, jobId);
    check(shared.length === 1 && /RADIATOR CAP — 80\.00 AED/.test(shared[0]) && /= \*367\.50 AED\*/.test(shared[0]) && lastAsk.via === 'share' && lastAsk.sumFils === 36750, `asked by hand — the same words, noted at once: ${lastAsk.via} ${lastAsk.sumFils}`);
    await press(row('owner').locator('[data-buy-spoken]'));
    await sheet.locator('[data-buy-step="owner"][data-state="ok"]').waitFor({ timeout: 8000 });
    await wait(400);
    // …and nothing is said to be sent to the shops
    await press(sheet.locator('[data-buy-go]'));
    await sheet.locator('[data-buy-by-hand]').waitFor({ timeout: 8000 });
    await wait(500);
    check((await sheet.locator('[data-buy-hand]').count()) === 2 && /wa\.me\/971501110001\?text=/.test((await sheet.locator(`[data-buy-hand="${a}"]`).getAttribute('href')) ?? ''), 'no WhatsApp here — each shop’s chat to open by hand, the sheet stays');
    await shot('11-by-hand');
    const ordered = () => page.evaluate(async (list) => (await (await import('/src/db/db.ts')).db.items.bulkGet(list)).map((i) => i.procurementStatus ?? 'needed'), ids);
    check((await ordered()).every((x) => x === 'needed'), '…and nothing is «заказано»');
    // one shop's chat opened: its parts are ordered and off the list, the other shop's button stays; «Отменить» — as it was
    await page.evaluate(() => document.addEventListener('click', (e) => e.target.closest?.('[data-buy-hand]') && e.preventDefault()));
    await press(sheet.locator(`[data-buy-hand="${a}"]`));
    for (let k = 0; k < 20 && (await ordered())[0] !== 'ordered'; k++) await wait(200);
    await wait(500);
    check((await ordered()).join() === 'ordered,ordered,needed' && (await sheet.locator('[data-buy-hand]').count()) === 1 && (await sheet.locator('[data-buy-part][data-on]').count()) === 1, `one shop written to: ${await ordered()}, the other’s button stays`);
    await shot('11-one-sent');
    await press(page.locator('.mantine-Notification-root').last().getByRole('button', { name: T.undo }));
    for (let k = 0; k < 50 && (await ordered())[0] === 'ordered'; k++) await wait(200);
    check((await ordered()).every((x) => x === 'needed'), '«Отменить» — to buy again');
    // 7. linked again: the order seen before it goes, then ordered
    await page.keyboard.press('Escape');
    await wait(600);
    await page.evaluate(async () => {
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'outbox') {
          const items = init?.body?.items ?? [];
          window.__sent.push(...items);
          return { items: items.map((x) => ({ key: x.key, state: window.__says ?? 'sent' })) };
        }
        return {};
      });
      window.__says = 'queued';
      await refreshWa();
    });
    check(T.said.test((await state.innerText()).replace(/\u00a0/g, ' ')), `the job says he confirmed: ${await state.innerText()}`);
    await shot('12-job-ok');
    await press(top('[data-part-act="buy"]'));
    await sheet.waitFor({ timeout: 8000 });
    await wait(700);
    await unfold('when');
    await press(sheet.locator('[data-buy-when="deliver"]'));
    await wait(400);
    await press(sheet.locator('[data-buy-go]'));
    const orders = page.locator('.mantine-Modal-content').filter({ hasText: /ORDER \d+ — please/ });
    await orders.waitFor({ timeout: 10000 });
    await wait(500);
    await shot('13-orders');
    await press(page.locator('[data-wa-send-fresh]'));
    await orders.waitFor({ state: 'detached', timeout: 10000 });
    // the server holds them: on their way — said on the job, not offered a second time
    await top('[data-buy-state-row="going"]').waitFor({ timeout: 8000 });
    check((await ordered()).every((x) => x === 'needed'), `handed over, not gone: ${await state.innerText()}`);
    await shot('13-going');
    await press(top('[data-part-act="buy"]'));
    await sheet.waitFor({ timeout: 8000 });
    await wait(700);
    await unfold('shops');
    check((await sheet.locator('[data-buy-going]').count()) === 3 && (await sheet.locator('[data-buy-part][data-on]').count()) === 0 && (await sheet.locator('[data-buy-go]').count()) === 0, 'opened — the three parts on their way, none taken again');
    await shot('13-going-sheet');
    await page.keyboard.press('Escape');
    await wait(500);
    await page.evaluate(async () => (await import('/src/services/waSentMarks.ts')).allWentNow());
    for (let k = 0; k < 24 && (await ordered()).some((x) => x !== 'ordered'); k++) await wait(250);
    check((await ordered()).every((x) => x === 'ordered'), 'sent — the parts are ordered');
    check((await page.evaluate(() => window.__sent.length)) === 2, 'a message to each shop');
    await wait(600);
    check((await state.count()) === 0, 'ordered — the row is gone');
    // 8. the history
    await page.goto(BASE + `#/orders/${jobId}?tab=notes`);
    await wait(1200);
    const said = await top('.hf').innerText();
    for (const x of T.hist) check(x.test(said), `the history says: ${x}`);
    await shot('14-history');
    await press(top('[data-hist-shots]').first());
    await page.locator('.viewer').waitFor({ timeout: 8000 });
    check(true, 'a tap on a yes with a screenshot opens it');
    await page.keyboard.press('Escape');
    void b;
    void openJobTab;
  } catch (e) {
    errors.push(`${e.message.split('\n').slice(0, 3).join(' ')} ${(e.stack.match(/buyok\.cjs:\d+/) ?? [''])[0]}`);
    await shot('fail').catch(() => undefined);
  }
  await browser.close();
  if (errors.length) {
    console.log('\nFAILED\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log('\nall good');
})();
