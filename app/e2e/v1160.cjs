const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.160 — №39 «Как карточка услуги»: a part's card — what it is, from whom (each shop with its price, the lupa first), the money, «Ещё»; a shop touched takes all
 * of it together (the cost, the customer's price, the kind and the warranty), what was typed by hand gives way in sight, with «Вернуть»; a shop with no price does not
 * keep the one before's cost; no profit and a loss are said.
 * №40 «Касание берёт»: «Предложения» — two lines a shop, a tap takes it and is back in the card with «Отменить»; the green sign — its message, and the card comes back
 * with what was typed; a swipe takes an offer away with «Отменить»; «Раньше брали» under them; «Клиенту» — the card's own price, no shop named.
 * WhatsApp is played in the page — nothing goes out; no server needed.
 *   node e2e/v1160.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1160/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1160');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { offers: 'Предложения', was: /было 300\.00/, back: 'Вернуть', none: 'Прибыли нет', loss: 'Убыток', before: 'Раньше брали', hour: 'Б/у · через 1 час', here: 'Копия · на месте', korea: 'Копия? · Korea', undo: 'Отменить', save: 'Сохранить', noPrice: 'без цены', client: 'клиенту' },
  en: { offers: 'Offers', was: /was 300\.00/, back: 'Put back', none: 'No profit', loss: 'Loss', before: 'Bought before', hour: 'Used · in 1 hour', here: 'Aftermarket · ready', korea: 'Aftermarket? · Korea', undo: 'Undo', save: 'Save', noPrice: 'no price', client: 'client' },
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

async function seed(page) {
  return page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    await ensureSeed();
    const falconChat = '971500000303@c.us';
    const day = nowIso().slice(0, 10);
    setWaTransport(async (p) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true };
      if (p === 'chats') return { chats: [{ id: falconChat, name: 'Falcon Used Parts', group: false, phone: '971500000303', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [{ id: 'false_971500000303@c.us_M3', chat: falconChat, t: Date.parse(`${day}T06:02:00.000Z`), fromMe: false, type: 'chat', text: 'used 180, 1 hour order', ack: 0 }], more: false };
      return {};
    });
    await refreshWa();
    const ago = (d, fn) => runAt(addDays(nowIso(), -d), fn);
    const who = {};
    for (const [k, name, phone] of [['creek', 'Creek Spares', '+971500000301'], ['union', 'Union Parts', '+971500000302'], ['falcon', 'Falcon Used Parts', '+971500000303'], ['marina', 'Marina Auto', '+971500000304']])
      who[k] = (await ago(90, () => saveSupplier({ name, phone, makes: ['Nissan'], parts: 'Spare parts' }))).id;
    const c = await createCustomer({ name: 'Samir Haddad', phone: '+971500000201', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const cars = [];
    for (const [model, year, code, number] of [['X-Trail', 2019, 'T', '20417'], ['X-Trail', 2017, 'H', '61150'], ['Qashqai', 2018, 'M', '33806']]) cars.push(await createVehicle(c.id, { plate: { emirate: 'DXB', code, number }, make: 'Nissan', model, year }));
    for (const [d, car, cost, price, sup] of [[38, 1, 24000, 31500, 'creek'], [74, 2, 23000, 30000, 'creek'], [121, 1, 28000, 36500, 'marina']])
      await ago(d, async () => {
        const o = await createOrder({ customerId: c.id, vehicleId: cars[car].id, complaint: 'Battery light', arrivedNow: true });
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: price, costPriceFils: cost, supplierId: who[sup] });
        await db.items.update(i.id, { approvalState: 'approved', procurementStatus: 'installed', done: true });
      });
    const job = await ago(1, () => createOrder({ customerId: c.id, vehicleId: cars[0].id, complaint: 'Battery light on, squeal', arrivedNow: true }));
    const line = await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: 27500, costPriceFils: 25000 });
    const belt = await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'DRIVE BELT', qty: 2, unitPriceFils: 0 });
    await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', qty: 1, unitPriceFils: 20000 });
    const ask = (k, n, time, text) => ({ id: `ask-${k}`, supplierId: who[k], phone: `97150000030${n}`, at: `${day}T05:10:00.000Z`, items: [line.id], text: 'ALTERNATOR · NISSAN X-TRAIL 2019', via: 'server', replies: [{ id: `false_97150000030${n}@c.us_M${n}`, at: `${day}T${time}:00.000Z`, text, lines: 1 }] });
    await db.orders.update(job.id, { asks: [ask('creek', 1, '05:24', '250 aftermarket, ready'), ask('union', 2, '05:41', '310 korea'), ask('falcon', 3, '06:02', 'used 180, 1 hour order')] });
    await db.items.update(line.id, {
      supplierId: who.creek,
      detail: 'AFTERMARKET · WARRANTY 6 MONTHS',
      offers: [
        { id: 'o1', kind: 'aftermarket', costFils: 25000, supplierId: who.creek, msg: 'false_971500000301@c.us_M1', ai: true, note: 'ready in shop' },
        { id: 'o2', kind: 'aftermarket', costFils: 31000, supplierId: who.union, msg: 'false_971500000302@c.us_M2', unsure: true, brand: 'KOREA' },
        { id: 'o3', kind: 'used', costFils: 18000, supplierId: who.falcon, msg: 'false_971500000303@c.us_M3', note: '1 hour order' },
      ],
      costBy: { offer: 'o1', fils: 25000, price: 27500, at: `${day}T05:24:00.000Z` },
    });
    return { job: job.id, line: line.id, belt: belt.id, who };
  });
}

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
    window.__shared = [];
    navigator.share = async (d) => void window.__shared.push(d.text);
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
  const val = (what) => sheet.locator(`.svc-row[data-sum="${what}"] input`).inputValue();
  const words = async () => (await sheet.locator('[data-part-words]').innerText()).replace(/\u00a0/g, ' ').trim();
  const tile = (key) => sheet.locator(`[data-shop="${key}"]`);
  const lit = () => sheet.locator('.shop-tile[data-active="true"]').evaluateAll((l) => l.map((x) => x.getAttribute('data-shop') ?? x.getAttribute('data-own-stock')));
  /** Nothing cut, out of the sheet, over another; every button can be hit. */
  const fits = async (root, what) => {
    const bad = await root.evaluate((el, least) => {
      const out = [];
      const box = el.getBoundingClientRect();
      for (const b of el.querySelectorAll('button, input, a.chip')) {
        if (b.closest('.sheet-head-tools, .mantine-Modal-header, [aria-hidden="true"], .swipe-action, .row-hover, .mantine-Switch-root')) continue;
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        const reach = getComputedStyle(b, '::after');
        const more = reach.content !== 'none' && reach.position === 'absolute' ? -(parseFloat(reach.top) || 0) - (parseFloat(reach.bottom) || 0) : 0;
        if (r.height + more < least && b.tagName !== 'INPUT') out.push(['small', b.innerText || b.getAttribute('aria-label'), r.height]);
        if (!b.closest('.shop-strip, .chip-row') && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(['out', b.innerText]);
      }
      for (const t of el.querySelectorAll('.pb-res-value, .pb-res-label, .svc-row-word, .offer-cost, .offer-client, .shop-tile-sub, .mantine-Button-label')) if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).display !== 'inline') out.push(['cut', t.innerText, t.scrollWidth, t.clientWidth]);
      for (const row of el.querySelectorAll('.offer-list .list-row')) {
        const body = row.querySelector('.body').getBoundingClientRect();
        const end = row.querySelector('.offer-end').getBoundingClientRect();
        if (body.right > end.left + 1) out.push(['over', row.innerText]);
      }
      if (el.scrollWidth > el.clientWidth + 1) out.push(['wide', el.scrollWidth]);
      return out;
    }, S.desk ? 29.5 : 43.5);
    check(!bad.length, `${what}: nothing cut or over another, every button can be hit`, bad);
  };
  const openLine = async (id) => {
    await press(page.locator(S.desk ? `.job-lines [data-line="${id}"]:visible` : `.screen[data-role="top"] .job-lines [data-line="${id}"]`).first());
    await sheet.waitFor();
    await wait(700);
  };
  const menu = async (sel) => {
    await press(sheet.locator('[data-line-more]'));
    await wait(350);
    await press(page.locator(sel));
  };
  const toast = () => page.locator('.undo-toast:visible').last();
  try {
    await page.goto(BASE + '#/board');
    await wait(2500);
    const ids = await seed(page);
    await page.evaluate((id) => void (location.hash = `#/orders/${id}`), ids.job);
    await page.locator('.job-lines [data-line]:visible').first().waitFor();
    await wait(1200);

    /* ---------- №39 ---------- */
    await openLine(ids.line);
    if (await sheet.locator('[data-line-read]').count()) {
      await menu('[data-line-unlock]');
      await wait(300);
    }
    await sheet.locator('[data-shop-strip]').waitFor();
    await wait(600);
    check((await words()) === 'AFTERMARKET · 6 MONTHS', 'the kind and the warranty — one line under the name', await words());
    check(JSON.stringify(await lit()) === '["o1"]' && /250\.00/.test(await tile('o1').innerText()), 'his shop is lit, with its price', await lit());
    check((await sheet.locator('.shop-tile').first().getAttribute('data-shop-find')) !== null, 'the lupa is first');
    check((await val('cost')) === '250.00' && (await val('price')) === '275.00', 'the cost and the price', [await val('cost'), await val('price')]);
    const order = () => sheet.locator('.shop-tile').evaluateAll((l) => l.map((x) => x.getAttribute('data-shop')));
    const was = await order();
    await fits(sheet, 'the card');
    await shot('1-card');

    await press(tile('o3'));
    await wait(500);
    check((await words()) === 'USED', 'Falcon touched: «Б/у» in the description — no AFTERMARKET, no six months of another shop', await words());
    check((await val('cost')) === '180.00' && Number(await val('price')) > 180 && (await val('price')) !== '275.00', 'its cost and the customer’s price by the markup', [await val('cost'), await val('price')]);
    check(JSON.stringify(await order()) === JSON.stringify(was), 'the tiles stay in their places');
    check(!(await sheet.locator('[data-was]').count()), 'nothing typed by hand was lost — nothing said');
    await fits(sheet, 'another shop');
    await shot('2-falcon');

    // a price typed by hand gives way in sight, and is back at a tap
    await sheet.locator('.svc-row[data-sum="price"] input').fill('300');
    await press(tile('o1'));
    await wait(400);
    check(w.was.test(await sheet.locator('[data-was="price"]').innerText()), 'a price typed by hand: «было 300.00 · Вернуть»', await sheet.locator('[data-was]').allInnerTexts());
    check((await words()) === 'AFTERMARKET · 6 MONTHS' && (await val('cost')) === '250.00', 'back to Creek — his own words and cost again', await words());
    await fits(sheet, 'a price gave way');
    await shot('3-was');
    await press(sheet.locator('[data-was="price"]'));
    await wait(200);
    check((await val('price')) === '300.00' && !(await sheet.locator('[data-was]').count()), '«Вернуть» — 300.00 again', await val('price'));

    // a shop with no price
    await press(sheet.locator(`.shop-tile[data-supplier="${ids.who.marina}"]`));
    await wait(400);
    check((await val('cost')) === '' && /250\.00/.test(await sheet.locator('[data-was="cost"]').innerText()), 'a shop with no price: the cost of the one before is not left as his', await val('cost'));
    await fits(sheet, 'a shop with no price');
    await shot('4-no-price');
    await sheet.locator('.svc-row[data-sum="cost"] input').fill('300');
    await wait(250);
    const margin = () => sheet.locator('.line-sum-cell[data-sum="margin"]');
    check((await margin().innerText()).includes(w.none) && (await margin().getAttribute('data-tone')) === 'none', 'no profit — said', await margin().innerText());
    await shot('5-no-profit');
    await sheet.locator('.svc-row[data-sum="cost"] input').fill('320');
    await wait(250);
    check((await margin().innerText()).includes(w.loss) && (await margin().getAttribute('data-tone')) === 'bad', 'a loss — said', await margin().innerText());
    await fits(sheet, 'a loss');
    await shot('6-loss');
    await sheet.locator('.svc-row[data-sum="price"] input').fill('27899.99');
    await sheet.locator('.svc-row[data-sum="cost"] input').fill('12345.67');
    await wait(900);
    await fits(sheet, 'five digits');
    await shot('6a-five-digits');
    await sheet.locator('.svc-row[data-sum="price"] input').fill('300');
    await sheet.locator('.svc-row[data-sum="cost"] input').fill('320');
    await wait(300);

    // the kind by hand, «Ещё»
    await press(sheet.locator('[data-part-words]'));
    await sheet.locator('[data-detail-chip="used"]').waitFor();
    await wait(400);
    await fits(sheet, 'the description');
    await shot('7-words');
    await press(sheet.locator('[data-detail-chip="genuine"]'));
    check(/^GENUINE/.test(await words()), 'the kind by a chip', await words());
    await press(sheet.locator('[data-part-words]'));
    await press(sheet.locator('.svc-more-row'));
    await sheet.locator('.part-more input').first().waitFor();
    await sheet.locator('.part-more input').first().fill('23100-4BB0A');
    await wait(500);
    check((await sheet.locator('.svc-more-hint').innerText()).includes('23100-4BB0A'), '«Ещё» says the number that is set');
    check((await sheet.locator('.part-more [data-vin-catalogs]').count()) === 1 && (await sheet.locator('.part-more [data-buy-vat]').count()) === 1 && (await sheet.locator('.part-more [data-customer-part]').count()) === 1, 'the catalogues, the seller’s VAT, the customer’s part are there');
    await sheet.locator('.part-more').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await wait(300);
    await fits(sheet, '«Ещё»');
    await shot('8-more');
    await sheet.locator('.part-more').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await wait(300);
    await shot('8a-more-end');
    await press(sheet.locator('[data-customer-part] .mantine-Switch-track'));
    await wait(400);
    check(!(await sheet.locator('[data-shop-strip]').count()) && !(await sheet.locator('[data-part-money]').count()) && (await sheet.locator('[data-customer-part]').count()) === 1, 'the customer’s own part: no shops, no money; its switch in sight');
    await sheet.locator('.line-name').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await wait(200);
    await shot('9-own');
    await press(sheet.locator('[data-customer-part] .mantine-Switch-track'));
    await wait(400);

    /* ---------- №40 ---------- */
    await press(tile('o1'));
    await wait(300);
    await sheet.locator('.svc-row[data-sum="price"] input').fill('290');
    await wait(200);
    await sheet.locator('[data-shop-strip]').evaluate((el) => el.querySelector('[data-shop-all]').scrollIntoView({ inline: 'center' }));
    await wait(500);
    await press(sheet.locator('[data-shop-all]'));
    await offers.waitFor();
    await offers.locator('[data-purchase-row]').first().waitFor();
    await wait(600);
    const row = (id) => offers.locator(`[data-offer-row="${id}"]`);
    check((await offers.locator('.mantine-Modal-title').innerText()).trim() === w.offers, 'its title is one word');
    const told = async (id) => (await row(id).innerText()).replace(/\u00a0/g, ' ');
    check((await told('o3')).includes(w.hour) && (await told('o1')).includes(w.here) && (await told('o2')).includes(w.korea), 'what it is and when — one line', await offers.locator('[data-offer-row]').allInnerTexts());
    check((await row('o1').getAttribute('data-on')) !== null && (await row('o1').innerText()).includes('304.50'), 'the one taken — at the card’s own price (290.00 with VAT)', await row('o1').innerText());
    const bought = await offers.locator('[data-bought]').innerText();
    check(bought.includes(w.before) && /240\.00/.test(bought) && /280\.00/.test(bought), 'what was paid before — in the same list', bought);
    await fits(offers, 'the offers');
    await shot('10-offers');

    // taken: all of it, back in the card, «Отменить»
    await press(row('o3'));
    await offers.waitFor({ state: 'detached' });
    await wait(500);
    check((await val('cost')) === '180.00' && (await val('price')) === '215.00' && (await words()) === 'USED' && /180\.00/.test(await toast().innerText()), 'a tap takes it: in the card at once, said', [await val('cost'), await words(), await toast().innerText()]);
    await shot('11-taken');
    await press(toast().locator('button'));
    await wait(400);
    check((await val('cost')) === '250.00' && (await val('price')) === '290.00' && /^GENUINE|^AFTERMARKET/.test(await words()), '«Отменить» — all as it was, the price typed by hand too', [await val('cost'), await val('price'), await words()]);

    // away with «Отменить»
    await menu('[data-line-offers-open]');
    await offers.waitFor();
    await wait(600);
    if (S.desk) {
      await row('o2').hover();
      await wait(250);
      await shot('12-hover');
      await row('o2').locator('.row-hover-btn').click();
    } else {
      const box = await row('o2').boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const y = box.y + box.height / 2;
      const at = (x) => [{ x, y }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(box.x + box.width - 90) });
      for (let k = 1; k <= 8; k++) (await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(box.x + box.width - 90 - k * 12) }), await wait(16));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(450);
      await shot('12-swipe');
      await press(row('o2').locator('.swipe-btn'));
    }
    await row('o2').waitFor({ state: 'detached' });
    await wait(300);
    await press(toast().locator('button'));
    await row('o2').waitFor();
    check(true, 'an offer taken away — back by «Отменить»');
    check(JSON.stringify(await offers.locator('[data-offer-row]').evaluateAll((l) => l.map((x) => x.dataset.offerRow))) === '["o3","o1","o2"]', 'in its place');

    // the customer's options: the card's price, two of a kind told apart, no shop named
    await wait(400);
    await press(offers.locator('[data-offers-send]'));
    const text = page.locator('.mantine-Modal-content:visible textarea').last();
    await text.waitFor();
    await wait(500);
    const said = await text.inputValue();
    check(/304\.50/.test(said) && /Korea/.test(said) && !/creek|falcon|union/i.test(said), 'for the customer: the card’s own price, Korea told, no shop', said);
    await shot('13-to-client');
    await page.keyboard.press('Escape');
    await wait(600);

    // to the message and back: what was typed is there, nothing is written
    await sheet.locator('.svc-row[data-sum="price"] input').fill('295');
    await menu('[data-line-offers-open]');
    await offers.waitFor();
    await wait(600);
    await press(row('o3').locator('[data-offer-chat]'));
    await page.waitForFunction(() => /whatsapp/.test(location.hash));
    await wait(1600);
    await shot('14-chat');
    check((await item(ids.line)).unitPriceFils === 27500, 'nothing was written on the way');
    await page.goBack();
    await offers.waitFor();
    await wait(900);
    await shot('15-back');
    await press(offers.locator('.mantine-Modal-close'));
    await offers.waitFor({ state: 'detached' });
    await wait(400);
    check((await val('price')) === '295.00' && (await sheet.locator('.svc-more-hint').innerText()).includes('23100-4BB0A'), 'back from the chat: the price typed and the number are there', await val('price'));

    // one's own price
    await menu('[data-line-offers-open]');
    await offers.waitFor();
    await wait(500);
    await press(offers.locator('[data-offer-own]'));
    await offers.locator('[data-own-price]').waitFor();
    await wait(500);
    await offers.locator('[data-own-price] input[inputmode="decimal"]').fill('200');
    await offers.locator('[data-own-price]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await wait(200);
    await fits(offers, 'one’s own price');
    await shot('16-own-price');
    await press(offers.locator('[data-own-price] .mantine-Button-root').last());
    await wait(400);
    check((await offers.locator('[data-offer-row]').count()) === 4, 'one’s own price is in the list');
    await shot('17-four');
    await press(offers.locator('.mantine-Modal-close'));
    await offers.waitFor({ state: 'detached' });

    // saved
    await press(tile('o3'));
    await wait(300);
    await press(sheet.locator('.sheet-footer .mantine-Button-root').last());
    await sheet.waitFor({ state: 'detached' });
    await wait(1800);
    const it = await item(ids.line);
    check(it.costPriceFils === 18000 && it.supplierId === ids.who.falcon && it.detail === 'USED' && it.partNumber === '23100-4BB0A' && it.offers.length === 4, 'saved: the shop, its cost, USED, the number', { c: it.costPriceFils, d: it.detail, n: it.partNumber, o: it.offers.length });

    // a part with nothing known; two of it
    await openLine(ids.belt);
    await wait(500);
    check((await sheet.locator('.svc-row[data-sum="qty"]:visible').count()) === 1, 'two of it: how many is in sight');
    check(!(await sheet.locator('[data-shop-strip]').innerText()).includes(w.noPrice), 'nobody has said a price: the names alone', await sheet.locator('[data-shop-strip]').innerText());
    await fits(sheet, 'an empty part');
    await shot('18-empty');
    await press(sheet.locator('[data-shop-find]'));
    await page.locator('[data-own-stock="off"]').waitFor();
    await wait(600);
    await shot('19-find');
    await press(page.locator('[data-own-stock="off"]'));
    await sheet.locator('[data-own-stock="on"]').waitFor();
    await wait(700);
    check(!!(await item(ids.belt)).fromStock, '«Со склада» — the first behind the lupa, its tile lit');
    await shot('20-stock');
    await menu('[data-line-offers-open]');
    await offers.waitFor();
    await offers.locator('[data-offers-none]').waitFor();
    await wait(500);
    await fits(offers, 'no offers');
    await shot('21-no-offers');
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.stack.split('\n').slice(0, 6).join(' | ')}`);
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
