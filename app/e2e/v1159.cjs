const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.159 — №33 «Как в банке»: «Заказать» begins with the sum and whose yes is there; the rest — quiet rows opened in place; one button does the next step.
 * The mechanic first — and the yeses may go on without him; «Клиент согласен» writes his yes with «Отменить»; no shop — the button opens them; the parts,
 * the time, the payment change where they stand; «Маршрут» — every shop with an address, the nearest to the garage first; nothing is ordered without both yeses.
 * WhatsApp is played in the page — nothing goes out; no server needed.
 *   node e2e/v1159.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1159/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1159');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { parts: /^3 детали · с VAT$/, silent: /^смета уже 4 ч, молчит$/, unsent: /смета не ушла/, after: 'после клиента', mech: 'можно заказывать', yes: 'Клиент согласен', ask: 'Спросить владельца', askMech: /^Запросить подтверждение · 3$/, go: 'Заказать · 514.50', shop: 'Выбрать магазин', price: /^Нужна цена · 1$/, two: '2 адреса', oneOf: '1 из 2 адресов', evening: 'Сейчас', deliver: 'Привезут', undo: 'Отменить', hm: /^Устно · \d\d:\d\d$/ },
  en: { parts: /^3 parts · incl\. VAT$/, silent: /^quote sent 4 h ago, no reply$/, unsent: /quote not sent/, after: 'after the customer', mech: 'may be ordered', yes: 'Customer agreed', ask: 'Ask the owner', askMech: /^Request confirmation · 3$/, go: 'Order · 514.50', shop: 'Pick a shop', price: /^Price needed · 1$/, two: '2 addresses', oneOf: '1 of 2 addresses', evening: 'Now', deliver: 'They deliver', undo: 'Undo', hm: /^In person · \d\d:\d\d$/ },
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

/** Two jobs: one priced, its quote with the customer for four hours; one with a part nobody offered. */
async function seed(page) {
  return page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    const { db, uid } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, updateItem, sendVersion } = await import('/src/services/estimate.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const world = { out: [], chats: [] };
    window.__wa = world;
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: world.chats.length, unread: 0, later: true };
      if (p === 'chats') return { chats: world.chats, total: world.chats.length, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'number') return { ok: true, chat: 'x@c.us' };
      if (p === 'outbox') {
        if (init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: 'sent', at: Date.now() });
        return { items: world.out.map((x) => ({ key: x.key, state: x.state, at: x.at, title: x.title })) };
      }
      return {};
    });
    await refreshWa();
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const at = (h, f) => runAt(ago(h), f);
    await db.settings.update('main', { cashStartFils: 12000, place: { point: { lat: 25.1, lng: 55.1 } } });
    await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Test Owner' }, on: false });
    const shop = (id, name, n, more) => ({ id, name, phone: `+9715077700${n}`, whatsapp: `+9715077700${n}`, waBy: 'hand', createdAt: ago(3000), ...more });
    await db.suppliers.bulkPut([
      shop('t-far', 'Crescent Korean Parts', '01', { makes: ['Kia'], locationUrl: 'https://www.google.com/maps/place/Far/@25.300000,55.300000,17z' }),
      shop('t-near', 'Pearl Coast Auto Parts', '04', { makes: ['Kia'], address: '25.120000, 55.120000' }),
      shop('t-bare', 'Silver Anchor Parts', '07', { makes: ['Kia'] }),
    ]);
    const kia = { make: 'Kia', model: 'Sportage', year: 2019 };
    const of = (who, aed, kind) => ({ id: uid(), supplierId: who, costFils: aed * 100, kind });
    const o = await at(30, () => checkIn({ plate: { emirate: 'DXB', code: 'N', number: '58213' }, ...kia, name: 'Test Client', phone: '050 700 3344', docLanguage: 'en', complaint: 'Knocking', arrivedNow: true }));
    const ids = [];
    await at(29, async () => {
      for (const [titleEn, qty, sell, who, aed, kind] of [['FRONT LOWER ARM', 1, 320, 't-far', 240, 'oem'], ['STABILIZER LINK', 2, 60, 't-far', 35, 'aftermarket'], ['ENGINE MOUNTING', 1, 260, 't-near', 180, 'oem']]) {
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn, qty, unitPriceFils: sell * 100 });
        await updateItem(i.id, { offers: [of(who, aed, kind)], supplierId: who, costPriceFils: aed * 100 });
        ids.push(i.id);
      }
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 40000 });
    });
    await at(4, () => sendVersion(o.id, { via: 'whatsapp' }));
    const two = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '10203' }, ...kia, name: 'Second Client', phone: '050 700 3355', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
    const hose = await addItem(two.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR HOSE', qty: 1, unitPriceFils: 9000 });
    const now = new Date(Date.now() + 1000).toISOString();
    await db.partChecks.put({ id: 'setup', orderId: '', since: now, v: 1, updatedAt: now });
    return { job: o.id, ids, two: two.id, hose: hose.id };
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
    // (noon in Dubai: «Сегодня 17:00» is there whenever this runs)
    const Real = Date;
    const day = new Real().toISOString().slice(0, 10);
    const shift = Real.parse(`${day}T08:00:00Z`) - Real.now();
    window.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + shift]));
      }
      static now() {
        return Real.now() + shift;
      }
    };
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const text = async (loc) => (await loc.innerText()).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const sheet = page.locator('.mantine-Modal-content.buy-sheet');
  const row = (who) => sheet.locator(`[data-buy-step="${who}"]`);
  const set = (name) => sheet.locator(`[data-buy-set="${name}"]`);
  const head = (name) => set(name).locator('.buy-set-line').first();
  const next = sheet.locator('[data-buy-next]');
  const open = async (id) => {
    await page.goto(BASE + `#/orders/${id}`);
    const door = top(`:is(button.add-extra[aria-label="${S.lang === 'ru' ? 'Заказать' : 'Order'}"], [data-part-act="buy"])`).first();
    await door.waitFor();
    await wait(500);
    await press(door);
    await sheet.waitFor();
    await wait(700);
  };
  const close = async () => (await page.keyboard.press('Escape'), sheet.waitFor({ state: 'detached' }).catch(() => undefined), wait(600));
  const until = async (fn) => {
    for (let k = 0; k < 50; k++) {
      if (await fn()) return true;
      await wait(150);
    }
    return false;
  };
  /** Inside the sheet, nothing cut, a finger finds every control. */
  const fits = async (what) => {
    const bad = await sheet.evaluate((root, desk) => {
      const out = [];
      const box = root.getBoundingClientRect();
      for (const b of root.querySelectorAll('button, a[href]')) {
        const r = b.getBoundingClientRect();
        if (!r.width || b.closest('[inert]')) continue;
        const name = (b.getAttribute('aria-label') || b.innerText || '').slice(0, 30);
        const chip = !!b.closest('.chip-row');
        if (!chip && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(['out', name]);
        const label = b.querySelector('.mantine-Button-label');
        if (label && label.scrollWidth > label.clientWidth + 1) out.push(['cut', name]);
        if (!desk && r.top > box.top && r.bottom < box.bottom) {
          const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
          const at = (dy) => { const e = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), y + dy); return !e || e === b || b.contains(e) || !!e.closest('.sheet-footer') || !root.contains(e); };
          if (r.height < 43.5 && !(at(-21) && at(21))) out.push(['small', name, Math.round(r.height)]);
        }
      }
      const a = root.querySelectorAll('.buy-set-word, .buy-set-value, .buy-ok-sub, .buy-ok-name');
      for (const x of a) for (const y of a) if (x !== y && x.parentElement === y.parentElement) {
        const [p, q] = [x.getBoundingClientRect(), y.getBoundingClientRect()];
        if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) out.push(['over', x.innerText, y.innerText]);
      }
      if (root.scrollWidth > root.clientWidth + 1) out.push(['wide', root.scrollWidth]);
      return out;
    }, !!S.desk);
    check(!bad.length, `${what}: nothing cut, every control can be hit`, bad);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1800);
    const { job, ids, two, hose } = await seed(page);
    const look = (list) => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.items.bulkGet(x)).map((i) => `${i.approvalState},${i.procurementStatus ?? 'needed'}`), list);

    /* ---------- The sheet as it opens ---------- */
    await open(job);
    check((await text(sheet.locator('.buy-sum-figure'))).replace(/ /g, '') === '514.50' && w.parts.test(await text(sheet.locator('.buy-sum-sub'))), 'the sum with VAT and how many parts — first', await text(sheet.locator('[data-buy-sum]')));
    check((await row('mechanic').getAttribute('data-state')) === 'ok' && (await text(row('mechanic'))).includes(w.mech), 'the mechanic — may be ordered');
    check((await row('client').getAttribute('data-state')) === 'asked' && w.silent.test(await text(row('client').locator('.buy-ok-sub'))), 'the customer — the quote is with him, silent', await text(row('client')));
    check((await text(row('owner'))).includes(w.after), 'the owner — after him', await text(row('owner')));
    check(/Crescent/.test(await text(head('shops'))) && /17:00/.test(await text(head('when'))) && (await text(sheet.locator('[data-buy-route]'))).endsWith(w.two), 'the quiet rows say what they stand at', await text(sheet.locator('.buy-sets')));
    check((await sheet.locator('[data-buy-part]').count()) === 0, 'the parts are folded');
    check((await text(next)) === w.yes && (await sheet.locator('[data-buy-shot="client"]').isVisible()) && (await sheet.locator('[data-buy-go]').count()) === 0, 'one button — the next step, «Скрин» beside it; no order', await text(next));
    const order = await sheet.evaluate((r) => ['.buy-sum', '[data-buy-steps]', '.buy-sets', '.sheet-footer'].map((s) => r.querySelector(s).getBoundingClientRect().top));
    check(order.join() === [...order].sort((a, b) => a - b).join(), 'the sum, the yeses, the rows, the button');
    if (S.h > 780) check(await sheet.evaluate((r) => { const b = [...r.querySelectorAll('.buy-set')].at(-1).getBoundingClientRect(); return b.bottom <= r.querySelector('.sheet-footer').getBoundingClientRect().top + 8; }), 'all of it on one screen');
    await fits('as it opens');
    await shot('1-open');

    /* ---------- «Маршрут» ---------- */
    const href = () => sheet.locator('[data-buy-route]').getAttribute('href');
    const url = new URL(await href());
    check(url.origin + url.pathname === 'https://www.google.com/maps/dir/' && url.searchParams.get('waypoints') === '25.12,55.12' && url.searchParams.get('destination') === '25.3,55.3', 'the maps — both shops, the nearest to the garage first', url.href);
    const shops = (list) => page.evaluate(async (x) => { const { db } = await import('/src/db/db.ts'); for (const [id, more] of x) await db.suppliers.update(id, more); }, list);
    await shops([['t-near', { address: '' }]]);
    check(await until(async () => (await text(sheet.locator('[data-buy-route]'))).endsWith(w.oneOf)), 'one has no address — said');
    await shops([['t-far', { locationUrl: '' }]]);
    check(await until(async () => (await sheet.locator('[data-buy-route]').count()) === 0), 'none known — no row');
    await shops([['t-near', { address: '25.120000, 55.120000' }], ['t-far', { locationUrl: 'https://www.google.com/maps/place/Far/@25.300000,55.300000,17z' }]]);
    await sheet.locator('[data-buy-route]').waitFor();

    /* ---------- The rows change in place ---------- */
    await press(head('when'));
    await wait(450);
    await press(set('when').locator('[data-buy-when="deliver"]'));
    await wait(200);
    check((await text(head('when'))).endsWith(w.deliver) && (await sheet.locator('[data-buy-route]').count()) === 0, 'they deliver — said on the row, nowhere to drive', await text(head('when')));
    await press(set('when').locator('[data-buy-when="evening"]'));
    await wait(500);
    await press(head('pay'));
    await wait(450);
    check((await set('pay').locator('[data-buy-pay="cash"]').getAttribute('aria-disabled')) === 'true' && /120\.00/.test(await text(set('pay').locator('[data-buy-cash]'))), 'the cash box is short of all of it — the card only', await text(set('pay')));
    await set('pay').scrollIntoViewIfNeeded();
    await wait(200);
    await fits('the time and the payment open');
    await shot('2-when-pay');
    await press(head('pay'));
    await wait(350);
    await press(head('when'));
    await wait(350);
    await press(head('shops'));
    await wait(500);
    await head('shops').scrollIntoViewIfNeeded();
    check((await sheet.locator('[data-buy-part][data-on]').count()) === 3, '«Магазины» — the parts with their ticks and prices');
    await fits('the shops open');
    await shot('3-shops');
    await press(sheet.locator(`[data-buy-part="${ids[2]}"] [data-buy-tick]`));
    check(await until(async () => (await text(sheet.locator('.buy-sum-figure'))).replace(/ /g, '') === '325.50'), 'a part left out — the sum follows', await text(sheet.locator('.buy-sum-figure')));
    await press(sheet.locator(`[data-buy-part="${ids[2]}"] [data-buy-tick]`));
    await wait(300);
    await press(sheet.locator(`[data-buy-part="${ids[0]}"] [data-buy-price]`));
    await wait(500);
    await sheet.locator(`[data-buy-part="${ids[0]}"]`).scrollIntoViewIfNeeded();
    await fits('a part’s price open');
    await shot('4-price');
    await press(sheet.locator(`[data-buy-part="${ids[0]}"] [data-buy-price]`));
    await wait(350);
    await close();

    /* ---------- The mechanic first ---------- */
    const since = (h) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.partChecks.update('setup', { since: new Date(Date.now() - x * 3600e3).toISOString() }), h);
    await since(40);
    await open(job);
    check(await until(async () => w.askMech.test(await text(next))), 'the mechanic is to be asked — before anybody’s yes', await text(next));
    check((await row('mechanic').getAttribute('data-state')) === 'none', 'his row is not ticked');
    await fits('the mechanic first');
    await shot('5-mechanic');
    await press(row('client').locator('[data-buy-pass]'));
    await wait(300);
    check((await text(next)) === w.yes, 'a tap on the customer — his yes can be taken meanwhile', await text(next));
    await close();
    await since(-1);

    /* ---------- The yeses ---------- */
    // his own words in the chat after the quote: not «silent»
    await page.evaluate(async () => { const { refreshWa } = await import('/src/services/whatsapp.ts'); window.__wa.chats = [{ id: '971507003344@c.us', name: 'Test Client', group: false, phone: '971507003344', unread: 1, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: { id: 'm1', t: Date.now() - 60000, me: false, type: 'chat', text: 'How long?', ack: 0 } }]; await refreshWa(); await (await import('/src/services/whatsapp.ts')).loadChats(true); });
    await open(job);
    check(!w.silent.test(await text(row('client').locator('.buy-ok-sub'))) && /4 (ч|h)/.test(await text(row('client'))), 'he wrote since — not said to be silent', await text(row('client')));
    await press(next);
    await row('client').and(page.locator('[data-state="ok"]')).waitFor();
    await wait(400);
    const said = await page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.decisions.where('orderId').equals(x).toArray()).map((d) => `${d.decision},${d.via}`), job);
    check((await look(ids)).every((x) => x === 'approved,needed') && said.length === 3 && said.every((x) => x === 'approve,in_person'), '«Клиент согласен» — his yes on the three parts, as «Устно»', said);
    check(w.hm.test(await text(row('client').locator('.buy-ok-sub'))), 'how and when — on his row', await text(row('client')));
    check((await text(next)) === w.ask && (await text(row('owner'))).includes('Test Owner'), 'then the owner — who he is', await text(row('owner')));
    await fits('the owner’s turn');
    await shot('6-owner');
    await press(page.locator('.mantine-Notification-root').getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await text(next)) === w.yes) && (await look(ids)).every((x) => x.startsWith('pending')), '«Отменить» — as it was', await look(ids));
    await wait(900);
    await press(next);
    await row('client').and(page.locator('[data-state="ok"]')).waitFor();
    await wait(900);
    await press(row('owner').locator('[data-buy-spoken]'));
    await sheet.locator('[data-buy-go]').waitFor();
    await wait(500);
    check((await text(sheet.locator('[data-buy-go]'))) === w.go, 'both yeses — the order, its sum', await text(sheet.locator('[data-buy-go]')));
    check(/325\.50/.test(await text(sheet.locator('[data-buy-to]'))) && /189\.00/.test(await text(sheet.locator('[data-buy-to]'))), 'to two shops — how much to each', await text(sheet.locator('[data-buy-to]')));
    await fits('both yeses');
    await shot('7-go');
    await press(sheet.locator('[data-buy-go]'));
    const review = page.locator('.mantine-Modal-content').filter({ hasText: /ORDER \d+ — please/ });
    await review.waitFor();
    check((await look(ids)).every((x) => x.endsWith('needed')), 'not «заказано» while it is not sent');
    await wait(600);
    await press(page.locator('[data-wa-send-fresh]'));
    check(await until(async () => (await look(ids)).every((x) => x.endsWith('ordered'))), 'sent — ordered', await look(ids));
    await wait(600);

    /* ---------- No shop, no price, no quote ---------- */
    await open(two);
    check((await text(next)) === w.shop && w.unsent.test(await text(row('client'))) && (await text(sheet.locator('.buy-sum-figure'))) === '—', 'no shop: the button picks it; the quote never went; no sum made up', await text(sheet));
    await fits('no shop');
    await shot('8-no-shop');
    await press(next);
    await wait(900);
    const chip = sheet.locator('[data-buy-to-row] [data-supplier="t-bare"]');
    check(await chip.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), 'the shops are open, in sight');
    await press(chip);
    await wait(400);
    check(w.price.test(await text(next)), 'then the price', await text(next));
    await press(next);
    await wait(700);
    const field = sheet.locator(`[data-buy-part="${hose}"] input`);
    check(await field.evaluate((e) => e === document.activeElement), 'its field is focused in the tap');
    await shot('9-price');
    await field.fill('60');
    check(await until(async () => (await text(next)) === w.yes) && (await text(sheet.locator('.buy-sum-figure'))).replace(/ /g, '') === '63.00', 'then the customer; the sum is known', await text(next));
    await field.blur();
    await wait(500);
    check(/Silver Anchor/.test(await text(head('shops'))) && (await sheet.locator('[data-buy-route]').count()) === 0, 'one shop, no address — no route');
    await fits('one shop');
    await shot('10-one-shop');
    await close();
    check(!errors.length, 'no errors in the console', errors);
  } catch (e) {
    failed.push(`[${S.name}] ${e.message}`);
    say.push(`✗ [${S.name}] ${e.message}`);
    await shot('failed').catch(() => undefined);
    if (errors.length) say.push(JSON.stringify(errors));
  }
  await ctx.close();
  return say;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const all = await Promise.all(SCREENS.map((S) => screen(browser, S)));
  for (const say of all) console.log(say.join('\n'));
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
