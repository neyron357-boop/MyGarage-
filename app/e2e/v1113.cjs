const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { unfoldBuy } = require('./buyfold.cjs');

/*
 * v1.113 (the calm-decisions audit, release 2 «Честный заказ магазину»): a shop's old price said on «Заказать» and asked again, his answer
 * back on the row; the customer's debt and money; a shop that gives no credit; the photos of the parts with a request; the order's sum with
 * VAT; when it comes and its return put from his words; the profit under a discount; the debt on «Новый заказ». Everything is made up; the
 * garage's server is played in the page.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v1113.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1113');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const T = {
  ru: { suppliers: 'Поставщики', photos: /^Фото деталей · 1$/, order: 'Заказать', send: /^Отправить/, old: 'цене 9 дн.', asked: /переспросили \d\d:\d\d/, still: 'Переспросить цену · 1', now: 'магазин: теперь 235.00', gone: 'магазин: уже нет', go: /^Заказать · 399\.00$/, cashOnly: /Al Noor в долг не даёт · должны 700\.00/, comes: /WATER PUMP.*Al\sNoor:\sпривезёт\s\d\d:\d\d.*LINK ROD.*Al\sNoor:\sпривезёт\s\d\d:\d\d/s, back: /до \d\d\/\d\d/, prepaid: 'Клиент уже заплатил 200.00 AED', discount: 'Скидка на всё', hist: [/Переспросили цену: Al Noor/, /Al Noor.*цена та же/, /Al Noor.*будет .*возврат 7 дн\./] },
  en: { suppliers: 'Suppliers', photos: /^Photos of the parts · 1$/, order: 'Order', send: /^Send/, old: 'price 9 d old', asked: /asked again \d\d:\d\d/, still: 'Ask the price again · 1', now: 'shop: 235.00 now', gone: 'shop: none left', go: /^Order · 399\.00$/, cashOnly: /Al Noor gives no credit · we owe 700\.00/, comes: /WATER PUMP.*Al\sNoor:\sbrings\sit\s\d\d:\d\d.*LINK ROD.*Al\sNoor:\sbrings\sit\s\d\d:\d\d/s, back: /until \d\d\/\d\d/, prepaid: 'The customer has paid 200.00 AED', discount: 'Discount on all', hist: [/Price asked again: Al Noor/, /Al Noor.*the price is the same/, /Al Noor.*comes .*return within 7 d/] },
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
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const text = async (loc) => (await loc.innerText()).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const until = async (f, ms = 8000) => {
    for (let k = 0; k < ms / 200; k++) {
      if (await f()) return true;
      await wait(200);
    }
    return false;
  };
  /** Nothing in the sheet wider than it, no word cut on a button. */
  const fits = (loc) =>
    loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [...el.querySelectorAll('button, span, div')].filter((x) => x.offsetParent && !x.closest('.chip-row, .fade-row') && (x.getBoundingClientRect().right > r.right + 1 || (x.matches('.mantine-Button-label') && x.scrollWidth > x.clientWidth + 1))).map((x) => `${x.className} ${x.textContent.slice(0, 40)}`);
    });

  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const { jobId, ids, shop } = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa, loadChats } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { quickInvoice, addPayment, addExpense } = await import('/src/services/money.ts');
      const { leaveOnDebt } = await import('/src/services/flow.ts');
      const today = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
      const { recordLinkAsk } = await import('/src/services/waAsk.ts');
      const { confirmByOwner } = await import('/src/services/buyOk.ts');
      const { addMedia } = await import('/src/services/media.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 500000 });
      const CHAT = '971501110002@c.us';
      window.__sent = [];
      window.__msgs = [];
      window.__chat = CHAT;
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
        if (p === 'chats') return { chats: [{ id: CHAT, name: 'Noor', group: false, phone: '971501110002', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: { me: false, type: 'chat', text: 'ok' } }], total: 1, unread: 0 };
        if (p === 'messages') return { messages: window.__msgs, more: false };
        if (p === 'number') return { ok: true, chat: CHAT };
        if (p === 'outbox') {
          const items = init?.body?.items ?? [];
          window.__sent.push(...items);
          return { items: items.map((x) => ({ key: x.key, state: 'sent' })) };
        }
        return {};
      });
      await refreshWa();
      await loadChats(true);
      const shop = 'x-b';
      await db.suppliers.put({ id: shop, name: 'Al Noor Auto Parts', phone: '+971501110002', whatsapp: '+971501110002', waBy: 'hand' });
      // an older job of his gone unpaid
      const old = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '12801' }, make: 'Toyota', model: 'Yaris', name: 'Buy Test', phone: '050 128 0128', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(old.id, { kind: 'labour', block: 'A', titleEn: 'Oil change', unitPriceFils: 60000 });
      await quickInvoice(old.id);
      const sig = await new Promise((r) => Object.assign(document.createElement('canvas'), { width: 60, height: 30 }).toBlob(r));
      await leaveOnDebt(old.id, { amountFils: (await db.invoices.where('orderId').equals(old.id).first()).totalFils, dueDate: '2030-01-01', signature: sig });
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '12800' }, make: 'Toyota', model: 'Camry', year: 2019, name: 'Buy Test', phone: '050 128 0128', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addPayment(o.id, { kind: 'prepayment', amountFils: 20000, method: 'card' });
      const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Water pump', unitPriceFils: 40000 });
      const rods = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Link rod left and right', qty: 2, unitPriceFils: 14000 });
      await recordLinkAsk(o.id, shop, [pump, rods], '*Toyota Camry 2019*\n\n1. WATER PUMP\n2. LINK ROD LEFT AND RIGHT × 2');
      const said = new Date(Date.now() - 9 * 86400000 - 3600000).toISOString();
      const now = await db.orders.get(o.id);
      await db.orders.update(o.id, { asks: now.asks.map((a) => ({ ...a, at: said, replies: [{ id: 'false_971501110002@c.us_OLD', at: said, text: '1. 210 2. 85', lines: 2 }] })) });
      const offer = (id, costFils) => ({ id, kind: 'oem', costFils, supplierId: shop, msg: 'false_971501110002@c.us_OLD' });
      await updateItem(pump.id, { offers: [offer('of1', 21000)] });
      await updateItem(rods.id, { offers: [offer('of2', 8500)] });
      const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 });
      c.getContext('2d').fillRect(40, 40, 200, 150);
      const photo = await addMedia({ ownerType: 'item', ownerId: pump.id, slot: 'photo', file: await new Promise((r) => c.toBlob(r, 'image/jpeg')) });
      await updateItem(pump.id, { mediaIds: [photo.id] });
      const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts').id;
      await addExpense({ categoryId: cat, date: today, amountFils: 70000, method: 'credit', vendor: 'Al Noor Auto Parts', supplierId: shop, owedTo: { kind: 'supplier', id: shop, name: 'Al Noor Auto Parts' } });
      const { agreeByClient } = await import('/src/services/buyOk.ts');
      const picks = [{ itemId: pump.id, costFils: 21000, supplierId: shop }, { itemId: rods.id, costFils: 8500, supplierId: shop }];
      await agreeByClient(o.id, picks.map((x) => x.itemId), { by: 'spoken' });
      await confirmByOwner(o.id, { by: 'spoken' }, picks, 'cash');
      return { jobId: o.id, ids: [pump.id, rods.id], shop };
    });
    const sheet = page.locator('.mantine-Modal-content.buy-sheet');
    const line = (n) => sheet.locator(`[data-buy-part="${ids[n]}"]`);
    const shut = [];
    const open = async () => {
      await press(top(`:is([data-line-act="buy"], [data-part-act="buy"])`));
      await sheet.waitFor({ timeout: 8000 });
      await wait(900);
      // (v1.159: an old price is said on the closed «Магазин» too)
      if (await sheet.locator('[data-buy-set="shops"] .buy-set-warn').count()) shut.push(await text(sheet.locator('[data-buy-set="shops"] .buy-set-warn')));
      await unfoldBuy(sheet, 'shops', press);
    };
    const reads = (...said) =>
      page.evaluate(async (list) => {
        const chat = window.__chat;
        const t0 = Date.now() - list.length * 1000;
        window.__msgs.push(...list.map((m, k) => ({ id: `${m.me ? 'true' : 'false'}_${chat}_${Math.random().toString(36).slice(2, 12)}`, chat, t: t0 + k * 1000, me: !!m.me, type: 'chat', text: m.text, ack: 3 })));
        await (await import('/src/services/waAsk.ts')).readReplies();
      }, said);
    const sentText = (n) => page.evaluate((k) => window.__sent.at(k)?.parts[0].text, n);
    const sendReview = async (has) => {
      const review = page.locator('.mantine-Modal-content').filter({ hasText: has });
      await review.waitFor({ timeout: 10000 });
      await wait(500);
      return review;
    };

    // 1. the request: the parts' photos go with it
    await page.goto(BASE + `#/orders/${jobId}`);
    await top(`:is([data-line-act="buy"], [data-part-act="buy"])`).waitFor({ timeout: 15000 });
    await wait(500);
    await press(top(`[data-line-act="suppliers"]`));
    // (v1.157: the photos are taken off in the whole window; the one shop asked already and both parts priced — it opens at once, nothing ticked)
    await page.locator('[data-ask-all-window]').waitFor({ timeout: 8000 });
    await wait(600);
    await press(page.locator('[data-ask-all]'));
    const chip = page.locator('[data-ask-photos]');
    await chip.waitFor({ timeout: 8000 });
    await wait(700);
    check((await chip.getAttribute('data-active')) === 'true' && T.photos.test(await text(chip)), `the parts’ photos go with the request: ${await text(chip)}`);
    await shot('0-ask');
    await press(chip);
    await wait(250);
    check((await chip.getAttribute('data-active')) !== 'true', '…and can be left out');
    await page.keyboard.press('Escape');
    await wait(600);
    // the profit under a discount: behind the eye (known once every part's cost is on its line)
    const costs = (list) => page.evaluate(async ([keys, fils]) => { const { db } = await import('/src/db/db.ts'); for (const [k, id] of keys.entries()) await db.items.update(id, { costPriceFils: fils[k] }); }, [ids, list]);
    await costs([21000, 8500]);
    await wait(700);
    await press(top(`[data-line-act="discount"]`));
    const profit = page.locator('[data-discount-profit]');
    await profit.waitFor({ timeout: 8000 });
    await wait(600);
    check(!/\d/.test(await text(profit)), `hidden until a tap: ${await text(profit)}`);
    await page.locator('.mantine-Modal-content input:not([type="radio"])').first().fill('50');
    await press(profit);
    await wait(300);
    // (714 of the customer less 399 to the shop; 50 off)
    check(/315\.00 → 265\.00/.test(await text(profit)), `the profit as it is and with the discount: ${await text(profit)}`);
    await shot('0-discount');
    await page.keyboard.press('Escape');
    await costs([undefined, undefined]);
    await wait(500);
    // 2. «Заказать»: his price of nine days ago
    await open();
    check((await text(line(0))).includes(T.old) && !!shut[0]?.includes(T.old), `an old price said: ${await text(line(0))}; on the closed row: ${shut[0]}`);
    check((await line(1).locator('[data-buy-old]').count()) === 1, 'the two rods together are over the trifle — said too');
    const his = await text(sheet.locator('[data-buy-client]'));
    check(/630\.00/.test(his) && his.includes(T.prepaid), `the customer’s debt and what he has paid: ${his}`);
    const go = sheet.locator('[data-buy-go]');
    check(T.go.test(await text(go)), `the button says the sum: ${await text(go)}`);
    check((await fits(sheet)).length === 0, `nothing cut in the sheet ${JSON.stringify(await fits(sheet))}`);
    await shot('1-old');
    // the shop gives no credit any more
    await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.suppliers.update(id, { cashOnly: '2026-12-01' }), shop);
    await unfoldBuy(sheet, 'pay', press);
    await press(sheet.locator('[data-buy-pay="credit"]'));
    const note = sheet.locator('[data-buy-cash-only]');
    await until(async () => T.cashOnly.test(await text(note).catch(() => '')));
    check(T.cashOnly.test(await text(note)), `no credit there: ${await text(note)}`);
    await note.scrollIntoViewIfNeeded();
    await shot('2-cash-only');
    await press(sheet.locator('[data-buy-pay="cash"]'));
    // one of the two asked again
    await press(line(1).locator('[aria-pressed], [role="checkbox"], button').first());
    await wait(400);
    const still = sheet.locator('[data-buy-still]');
    check((await text(still)) === T.still, `asked again — only the picked: ${await text(still)}`);
    await still.scrollIntoViewIfNeeded();
    await press(still);
    let review = await sendReview(/is your price still the same/);
    await shot('3-still-review');
    await press(review.getByRole('button', { name: T.send }).first());
    await review.waitFor({ state: 'detached', timeout: 10000 });
    const q = await sentText(-1);
    check(/JOB \d+ — is your price still the same\?\n1\. WATER PUMP \(original\) — 210\.00 AED \+ VAT/.test(q) && !/price only/i.test(q), `the question: ${JSON.stringify(q)}`);
    await wait(600);
    await open();
    check(T.asked.test(await text(line(0))), `the row says it was asked: ${await text(line(0))}`);
    await page.keyboard.press('Escape');
    // «yes same»
    await reads({ me: true, text: q }, { text: 'Yes same price' });
    await wait(500);
    await open();
    check((await line(0).locator('[data-buy-old]').count()) === 0, `«yes same» — the price is of today: ${await text(line(0))}`);
    // 3. the order, and what he answers
    await unfoldBuy(sheet, 'when', press);
    await press(sheet.locator('[data-buy-when="deliver"]'));
    await wait(300);
    if ((await line(1).getAttribute('data-on')) === null) await press(line(1).locator('[aria-pressed], [role="checkbox"], button').first());
    await wait(300);
    await press(go);
    review = await sendReview(/ORDER \d+ — please send/);
    await shot('4-order-review');
    await press(page.locator('[data-wa-send-fresh]').or(review.getByRole('button', { name: T.send })).first());
    await review.waitFor({ state: 'detached', timeout: 10000 });
    const order = await sentText(-1);
    check(/Total with VAT: 399\.00 AED/.test(order) && /LINK ROD LEFT AND RIGHT \(original\) × 2 — 85\.00 AED \+ VAT each/.test(order), `the order: ${JSON.stringify(order)}`);
    await until(() => page.evaluate(async (list) => (await (await import('/src/db/db.ts')).db.items.bulkGet(list)).every((i) => i.procurementStatus === 'ordered'), ids));
    await reads({ me: true, text: order }, { text: 'ok 1 hour. 7 days return' });
    await wait(600);
    const comes = top('.list-row').filter({ has: page.locator('[data-coming]') });
    // (v1.152: on each part's own line, not a row under them)
    const told = (await comes.allInnerTexts()).join(' ');
    check((await comes.count()) === 2 && T.comes.test(told), `his answer on the parts: ${told.replace(/\s+/g, ' ')}`);
    await comes.first().scrollIntoViewIfNeeded();
    await wait(300);
    await shot('5-answered');
    // …and the days of return on the part's own card
    await press(top('.job-lines .list-row').filter({ hasText: 'WATER PUMP' }).first());
    await page.locator('[data-return-said]').waitFor({ timeout: 8000 });
    await wait(500);
    const card = await text(page.locator('.group-title').filter({ has: page.locator('[data-return-said]') }));
    check(T.back.test(card) && /Al Noor/.test(card), `the return on the part’s card: ${card}`);
    await page.locator('[data-return-said]').scrollIntoViewIfNeeded();
    await shot('5-card');
    await page.keyboard.press('Escape');
    await wait(500);
    // 4. the history says it
    await page.goto(BASE + `#/orders/${jobId}?tab=notes`);
    await wait(1300);
    // (the question itself is among the day's little changes)
    for (const f of await top('.hf [aria-expanded="false"]').all()) await press(f);
    await wait(500);
    const said = (await top('.hf').innerText()).replace(/\u00a0/g, ' ');
    for (const x of T.hist) check(x.test(said), `the history says: ${x}`);
    await shot('6-history');
    // 5. another car of his taken in: what he owes is seen first
    await page.goto(BASE + '#/orders/new');
    await wait(1200);
    const plate = top(`[aria-label="${L === 'en' ? 'Number' : 'Номер'}"]`).first();
    await plate.waitFor({ timeout: 10000 });
    await plate.fill('12801');
    await until(async () => (await top('[data-cl-debt]').count()) > 0);
    check((await top('[data-cl-debt]').count()) > 0, 'the debt — on «Новый заказ» under his car');
    await shot('7-new-order');
    // 6. the supplier's card
    await page.goto(BASE + '#/parts?tab=suppliers');
    await wait(1200);
    await press(top('.list-row, tr').filter({ hasText: 'Al Noor' }).first());
    await page.locator('[data-cash-only]').first().waitFor({ state: 'attached', timeout: 8000 });
    await wait(600);
    check(await page.locator('input[data-cash-only]').first().isChecked(), 'the card says he gives no credit');
    await page.locator('input[data-cash-only]').first().scrollIntoViewIfNeeded();
    await shot('8-supplier');
  } catch (e) {
    errors.push(e.message.split('\n').slice(0, 6).join(' '));
    await shot('error').catch(() => {});
  }
  await browser.close();
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
