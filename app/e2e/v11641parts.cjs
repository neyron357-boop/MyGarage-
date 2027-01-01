const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.164.1 — a part's card and its request:
 *  - an answer come while a shop's chat is read is in the card's offers beside one's own price, and «Сохранить» does not put it out;
 *  - «Вернуть» at the cost brings its «без VAT» too;
 *  - a shop touched on a part «Со склада»: the piece goes back on the shelf, the shop is on the card, «Отменить» — the shelf's again; «Со склада»
 *    after a shop — no shop, its cost and words are left, «Сохранить» does not bring it back;
 *  - the request's words: a line that is no one part is named and nothing goes; one line out and another in his own words — each its own part;
 *  - the truck keeps those who answered while their next request waits for its time.
 * WhatsApp is played in the page — nothing goes out; no server needed.
 *   node e2e/v11641parts.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v11641parts/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v11641parts');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { unclear: 'Поправьте строку «1. that round thing»', was: /было 300\.00/ },
  en: { unclear: 'Fix the line “1. that round thing”', was: /was 300\.00/ },
};
const failed = [];

async function launch() {
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const seed = (page) =>
  page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { nowIso } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { addStockPart } = await import('/src/services/stock.ts');
    await ensureSeed();
    const chat = '971500000303@c.us';
    const world = { out: [] };
    window.__wa = world;
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats: [{ id: chat, name: 'Falcon Used Parts', group: false, phone: '971500000303', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [{ id: `false_${chat}_M3`, chat, t: Date.now() - 3600000, fromMe: false, type: 'chat', text: 'used 180', ack: 0 }], more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') {
        if (init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: x.after ? 'queued' : 'sent', at: Date.now() });
        return { items: world.out.map((x) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title })) };
      }
      return {};
    });
    await refreshWa();
    const who = {};
    for (const [k, name, n] of [['creek', 'Creek Spares', 1], ['union', 'Union Parts', 2], ['falcon', 'Falcon Used Parts', 3], ['marina', 'Marina Auto', 4]]) {
      const phone = `+97150000030${n}`;
      who[k] = (await saveSupplier({ name, phone, makes: ['Nissan'] })).id;
      await db.suppliers.update(who[k], { waChecks: { [phone]: { ok: true, at: nowIso() } } });
    }
    const job = async (number, lines) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number }, make: 'Nissan', model: 'X-Trail', year: 2019, name: 'Test Client', phone: '+971500000201', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
      const ids = [];
      for (const x of lines) ids.push((await addItem(o.id, { kind: 'part', block: 'A', qty: 1, unitPriceFils: 0, ...x })).id);
      return { id: o.id, ids };
    };
    const offer = (id, shop, costFils, kind = 'aftermarket') => ({ id, kind, costFils, supplierId: who[shop], msg: `false_97150000030${{ creek: 1, union: 2, falcon: 3 }[shop]}@c.us_M3` });
    const a = await job('20417', [{ titleEn: 'ALTERNATOR' }, { titleEn: 'RADIATOR' }, { titleEn: 'WATER PUMP' }, { titleEn: 'DRIVE BELT' }]);
    const [alt, rad, pump, belt] = a.ids;
    await db.items.update(alt, { offers: [offer('o1', 'creek', 25000), offer('o2', 'union', 31000), offer('o3', 'falcon', 18000, 'used')] });
    await db.items.update(rad, { costPriceFils: 30000, purchaseVatFils: 0, offers: [offer('r1', 'creek', 18000)] });
    await db.items.update(pump, { offers: [offer('p1', 'creek', 25000), offer('p2', 'union', 31000)] });
    await db.items.update(belt, { costPriceFils: 9000, offers: [offer('b1', 'creek', 25000, 'used')] });
    const shelf = await addStockPart({ name: 'WATER PUMP', make: 'Nissan', model: 'X-Trail', qty: 2, costFils: 10000 });
    const b = await job('20418', [{ titleEn: 'FRONT BRAKE PADS' }, { titleEn: 'OIL FILTER' }, { titleEn: 'HEAD LAMP' }]);
    return { a: a.id, alt, rad, pump, belt, shelf: shelf.id, b: b.id, parts: b.ids, who };
  });

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const sheet = page.locator('.line-sheet:visible').last();
  const offers = page.locator('.offers-screen:visible').last();
  const item = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(x), id);
  const left = () => page.evaluate(async (id) => (await (await import('/src/services/stock.ts')).loadStock()).find((r) => r.part.id === id)?.left, ids.shelf);
  const val = (what) => sheet.locator(`.svc-row[data-sum="${what}"] input`).inputValue();
  const card = async () => [await val('cost'), await val('price'), (await sheet.locator('[data-part-words]').innerText()).trim()];
  const tile = (key) => sheet.locator(`[data-shop="${key}"]`);
  const lit = async () => (await sheet.locator('.shop-tile[data-active="true"]').evaluateAll((l) => l.map((x) => x.getAttribute('data-shop') ?? x.getAttribute('data-own-stock')))).join();
  const undo = async () => (await press(page.locator('.undo-toast:visible').last().locator('button')), await wait(900));
  const go = async (id) => {
    await page.evaluate((x) => void (location.hash = `#/orders/${x}`), id);
    await page.locator('.job-lines [data-line]:visible').first().waitFor();
    await wait(1200);
  };
  const openLine = async (id) => {
    await press(page.locator(S.desk ? `.job-lines [data-line="${id}"]:visible` : `.screen[data-role="top"] .job-lines [data-line="${id}"]`).first());
    await sheet.waitFor();
    await wait(700);
    // (all its money in — it opens to be read)
    if (!(await sheet.locator('[data-shop-strip]').count())) {
      await press(sheet.locator('[data-line-more]'));
      await wait(300);
      await press(page.locator('[data-line-unlock]'));
    }
    await sheet.locator('[data-shop-strip]').waitFor();
  };
  const save = async () => {
    await press(sheet.locator('.sheet-footer .mantine-Button-root').last());
    await sheet.waitFor({ state: 'detached' });
    await wait(1500);
  };
  const fromShelf = async () => {
    await press(sheet.locator('[data-shop-find]'));
    await page.locator('[data-own-stock="off"]').waitFor();
    await wait(500);
    await press(page.locator('[data-own-stock="off"]'));
    await sheet.locator('[data-own-stock="on"]').waitFor();
    await wait(800);
  };
  let ids;
  try {
    await page.goto(BASE + '#/board');
    await wait(2500);
    ids = await seed(page);
    await go(ids.a);

    /* ---------- an answer come while the chat is read ---------- */
    await openLine(ids.alt);
    await press(sheet.locator('[data-line-more]'));
    await wait(350);
    await press(page.locator('[data-line-offers-open]'));
    await offers.waitFor();
    await wait(600);
    await press(offers.locator('[data-offer-own]'));
    await offers.locator('[data-own-price]').waitFor();
    await offers.locator('[data-own-price] input[inputmode="decimal"]').fill('200');
    await wait(300);
    await press(offers.locator('[data-own-price] .mantine-Button-root').last());
    await wait(400);
    await press(offers.locator('[data-offer-row="o3"] [data-offer-chat]'));
    await page.waitForFunction(() => /whatsapp/.test(location.hash));
    await wait(1000);
    await page.evaluate(async ({ id, shop }) => {
      const { db } = await import('/src/db/db.ts');
      const i = await db.items.get(id);
      await db.items.update(id, { offers: [...i.offers, { id: 'new', kind: 'oem', costFils: 22000, supplierId: shop }] });
    }, { id: ids.alt, shop: ids.who.marina });
    await page.goBack();
    await offers.waitFor();
    await wait(900);
    check((await offers.locator('[data-offer-row]').count()) === 5 && (await offers.locator('[data-offer-row="new"]').count()) === 1, 'back from the chat: the answer come meanwhile is in the list, with one’s own price', await offers.locator('[data-offer-row]').evaluateAll((l) => l.map((x) => x.dataset.offerRow)));
    await shot('1-answer');
    await press(offers.locator('.mantine-Modal-close'));
    await offers.waitFor({ state: 'detached' });
    await wait(300);
    await save();
    const kept = (await item(ids.alt)).offers;
    check(kept.length === 5 && kept.some((o) => o.id === 'new') && kept.some((o) => o.costFils === 20000), '«Сохранить» does not put it out', kept.map((o) => o.id));

    /* ---------- «Вернуть» with «без VAT» ---------- */
    await openLine(ids.rad);
    await press(tile('r1'));
    await wait(400);
    check((await val('cost')) === '180.00' && w.was.test(await sheet.locator('[data-was="cost"]').innerText()), 'a shop touched: his cost of 300.00 gave way, said');
    await press(sheet.locator('[data-was="cost"]'));
    // (its figures run to the new ones)
    await wait(1200);
    const paid = (await sheet.locator('.part-money').innerText()).replace(/\u00a0/g, ' ');
    check((await val('cost')) === '300.00' && /300\s*\.00/.test(paid) && !/315\s*\.00/.test(paid), '«Вернуть» — 300.00 without VAT, not 315.00', paid);
    await shot('2-back');
    await save();
    check((await item(ids.rad)).costPriceFils === 30000 && (await item(ids.rad)).purchaseVatFils === 0, 'saved without the seller’s VAT', (await item(ids.rad)).purchaseVatFils);

    /* ---------- a shop over «Со склада» ---------- */
    await openLine(ids.pump);
    await fromShelf();
    const shelf = await card();
    check((await lit()) === 'on' && shelf[0] === '100.00' && (await left()) === 1, '«Со склада»: its cost, one piece less on the shelf', [await lit(), shelf, await left()]);
    await press(tile('p1'));
    await wait(1000);
    const creek = await card();
    check((await lit()) === 'p1' && !(await sheet.locator('[data-own-stock="on"]').count()) && creek[0] === '250.00' && creek[2] === 'AFTERMARKET', 'a shop touched: it is lit, no «Со склада»', [await lit(), creek]);
    check(!(await sheet.locator('[data-was]').count()), 'the shelf’s own cost is not said as typed by hand');
    check((await left()) === 1 && !!(await item(ids.pump)).fromStock, 'nothing is written until «Сохранить»', await left());
    await shot('3-shop-over-stock');
    await undo();
    check((await lit()) === 'on' && JSON.stringify(await card()) === JSON.stringify(shelf) && (await left()) === 1, '«Отменить» — «Со склада» again, all as it was', [await lit(), await card(), await left()]);
    await shot('4-undone');
    // closed without «Сохранить»: the line is from the shelf as it was
    await press(tile('p1'));
    await wait(500);
    const had = await item(ids.pump);
    await page.keyboard.press('Escape');
    await wait(500);
    await press(page.getByRole('dialog').last().getByRole('button', { name: S.lang === 'en' ? 'Close' : 'Закрыть', exact: true }).last());
    await sheet.waitFor({ state: 'detached' });
    await wait(500);
    const still = await item(ids.pump);
    check(JSON.stringify(still) === JSON.stringify(had) && !!still.fromStock && still.costPriceFils === 10000 && (await left()) === 1, '«Закрыть без сохранения»: still from the shelf', still);
    // the shop, then «Со склада» again — in the card alone
    await openLine(ids.pump);
    await press(tile('p1'));
    await wait(500);
    await fromShelf();
    check((await lit()) === 'on' && JSON.stringify(await card()) === JSON.stringify(shelf) && (await left()) === 1, 'the shop, then «Со склада» again', [await lit(), await card()]);
    // saved with a shop; «Отменить» after it — the shelf's, the words too
    await press(tile('p1'));
    await wait(500);
    await save();
    await wait(300);
    const shops = await item(ids.pump);
    check(!shops.fromStock && shops.costPriceFils === 25000 && shops.detail === 'AFTERMARKET' && shops.procurementStatus !== 'received' && (await left()) === 2, '«Сохранить»: the shop’s, the piece is back on the shelf', { c: shops.costPriceFils, d: shops.detail, p: shops.procurementStatus });
    await undo();
    const again = await item(ids.pump);
    check(!!again.fromStock && again.costPriceFils === 10000 && (again.detail ?? '') === (had.detail ?? '') && !again.autoDetail && (again.supplierId ?? '') === (had.supplierId ?? '') && again.procurementStatus === 'received' && (await left()) === 1, '«Отменить» after it: from the shelf, its words too', { c: again.costPriceFils, d: again.detail, s: again.supplierId });
    await openLine(ids.pump);
    // from «Предложения» too
    await press(sheet.locator('[data-line-more]'));
    await wait(350);
    await press(page.locator('[data-line-offers-open]'));
    await offers.waitFor();
    await wait(600);
    check(!(await offers.locator('[data-offer-row][data-on]').count()), 'none of the offers is the line’s while it is from the shelf');
    await press(offers.locator('[data-offer-row="p2"]'));
    await offers.waitFor({ state: 'detached' });
    await wait(900);
    check((await lit()) === 'p2' && (await val('cost')) === '310.00' && (await left()) === 1, 'taken in «Предложения» — the same', [await lit(), await val('cost'), await left()]);
    await save();
    const pump = await item(ids.pump);
    check(pump.supplierId === ids.who.union && pump.costPriceFils === 31000 && !pump.fromStock && pump.procurementStatus !== 'received', 'saved: the shop’s, to be bought', { s: pump.supplierId === ids.who.union, c: pump.costPriceFils, f: pump.fromStock, p: pump.procurementStatus });

    /* ---------- «Со склада» after a shop ---------- */
    await openLine(ids.belt);
    await sheet.locator('.svc-row[data-sum="price"] input').fill('140');
    await wait(200);
    await press(tile('b1'));
    await wait(400);
    const before = await card();
    check(before[0] === '250.00' && before[2] === 'USED', 'a shop on the card', before);
    await fromShelf();
    check((await lit()) === 'on' && (await val('cost')) === '90.00' && (await val('price')) === '140.00' && !/USED/.test((await card())[2]), '«Со склада»: no shop, no cost and words of its; the price typed by hand is back', [await lit(), await card()]);
    check(!(await sheet.locator('[data-was]').count()), 'nothing of the shop is offered back');
    await shot('5-stock-over-shop');
    await undo();
    check((await lit()) === 'b1' && JSON.stringify(await card()) === JSON.stringify(before) && !(await item(ids.belt)).fromStock, '«Отменить» — the shop again', [await lit(), await card()]);
    await fromShelf();
    await save();
    const belt = await item(ids.belt);
    check(!!belt.fromStock && !belt.supplierId && belt.costPriceFils === 9000 && belt.detail !== 'USED', '«Сохранить» does not bring the shop back', { s: belt.supplierId, c: belt.costPriceFils, d: belt.detail });

    /* ---------- the request in his own words ---------- */
    await go(ids.b);
    const ask = page.locator('.mantine-Modal-content.ask-sheet');
    const open = async () => {
      await press(page.locator(`${S.desk ? '' : '.screen[data-role="top"] '}[data-line-act="suppliers"]:visible`).first());
      await ask.waitFor();
      await wait(900);
    };
    await open();
    await press(ask.locator('[data-ask-words-open]'));
    await wait(500);
    const words = ask.locator('textarea').first();
    const own = await words.inputValue();
    const put = async (lines) => (await words.fill(own.replace(/1\. FRONT BRAKE PADS\n2\. OIL FILTER\n3\. HEAD LAMP/, lines)), await wait(300));
    const send = ask.locator('[data-ask-send]');
    check(await send.isEnabled(), 'as the app wrote it — it may go');
    await put('1. that round thing\n2. HEAD LAMP');
    const told = ask.locator('[data-ask-unclear]');
    check((await told.count()) === 1 && (await told.innerText()).includes(w.unclear) && (await send.isDisabled()), 'a line that is no one part: named, nothing goes', (await told.count()) && (await told.innerText()));
    const seen = await told.evaluate((el) => [el.getBoundingClientRect().bottom, el.closest('.mantine-Modal-content').querySelector('.sheet-footer').getBoundingClientRect().top]);
    check(seen[0] <= seen[1], 'it is in sight, not under the buttons', seen);
    await shot('6-unclear');
    const wide = await ask.evaluate((el) => [el.querySelector('.mantine-Modal-body').scrollWidth, el.querySelector('.mantine-Modal-body').clientWidth]);
    check(wide[0] <= wide[1] + 1, 'nothing wider than the sheet', wide);
    await press(ask.locator('[data-ask-more]'));
    await ask.locator('[data-ask-all-window]').waitFor();
    await wait(500);
    check((await told.count()) === 1 && (await send.isDisabled()), 'the whole window says it too');
    await ask.locator('.mantine-Modal-body').evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await wait(300);
    await shot('7-unclear-all');
    await page.keyboard.press('Escape');
    await ask.waitFor({ state: 'detached' });
    await wait(500);
    await open();
    await press(ask.locator('[data-ask-words-open]'));
    await wait(500);
    // one out, one in his own words, the numbers left as they stood
    await put('1. FRONT PADS ORIGINAL\n3. HEAD LAMP');
    check((await send.isEnabled()) && !(await told.count()), 'one line out, another in his own words — it may go');
    await shot('8-own-words');
    await press(send);
    await ask.waitFor({ state: 'detached' });
    await wait(900);
    const sent = await page.evaluate(async (id) => ({ asks: (await (await import('/src/db/db.ts')).db.orders.get(id)).asks, text: window.__wa.out.map((x) => x.parts[0].text) }), ids.b);
    check(sent.asks.length >= 2 && sent.asks.every((a) => a.items.join() === [ids.parts[0], ids.parts[2]].join()), 'asked about those two, in the order of the lines; the one out — not', sent.asks.map((a) => a.items.map((i) => ids.parts.indexOf(i))));
    check(sent.text.every((t) => /1\. FRONT PADS ORIGINAL\n2\. HEAD LAMP/.test(t)), 'his words went to each, the lines counted 1, 2', sent.text[0]);

    /* ---------- the truck ---------- */
    await page.evaluate(async ({ b, parts }) => {
      const { db } = await import('/src/db/db.ts');
      const at = new Date(Date.now() - 3600000).toISOString();
      const o = await db.orders.get(b);
      const two = o.asks.slice(0, 2);
      for (const x of window.__wa.out) Object.assign(x, { state: 'sent', after: undefined });
      const asks = two.map((x, k) => ({ ...x, id: `a${k}`, key: undefined, at, replies: [{ id: `m${k}`, at, text: '180', lines: 1 }] }));
      const later = { ...two[1], id: 'later', key: undefined, items: [parts[1]], replies: undefined, at: new Date(Date.now() + 1200000).toISOString() };
      await db.orders.update(b, { askTurns: undefined, asks: [...asks, later] });
      await db.items.update(parts[0], { offers: two.map((x, k) => ({ id: `t${k}`, kind: 'oem', supplierId: x.supplierId, costFils: 18000 + k })) });
    }, { b: ids.b, parts: ids.parts });
    await wait(900);
    const truck = (await page.locator('[data-line-act="suppliers"]:visible').first().innerText()).replace(/\s+/g, ' ');
    check(/2\/2/.test(truck), 'two answered, one of them is to be asked of the next part — «2/2»', truck);
    await shot('9-truck');
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.stack.split('\n').slice(0, 8).join(' | ')}`);
    await shot('fail').catch(() => undefined);
    if (errors.length) say.push(JSON.stringify(errors));
  }
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}:\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
