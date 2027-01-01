const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.152 — a job's lines: in parts («Согласовано · Ждёт клиента · Новое», №19), the pill of a line without a price says its own state («Ждём · Спросить · + Цена», №17), a line to
 * the left — «Мы сами · Отдать · Фото», its sign and second line say who does it (№22). Real fingers (CDP), what the base says after each; invented data only.
 * v1.154.1 — «Мы сами» and «Отдать» take the contractor's price with him; what is new or waits on another tab is said on this one; the discount of
 * a quote agreed by a swipe goes with it, and a draft's follows its line (× 2 in the sheet); a part back from the archive by «Отменить» — its labour
 * with it; «Согласен» taken back is not on the customer's page, the line taken off after it or not; «выбрать» of the shelf's oil is whole, 44 pt under the finger.
 *   node e2e/v1152.cjs [base]        ONLY=390|en|320|320ru|desk — one of them
 * Shots — test-results/v1152/.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1152');
fs.mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: 'en', w: 390, h: 844, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: '320ru', w: 320, h: 640, lang: 'ru', scheme: 'light' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { wait: 'Ждём', ask: 'Спросить', price: 'Цена', agreed: 'Согласовано', waiting: 'Ждёт клиента', fresh: 'Новое', buy: 'Закупка', remind: 'Напомнить', send: 'Отправить', ours: 'Мы сами', give: 'Отдать', photo: 'Фото', undo: 'Отменить', suppliers: 'Поставщики', refused: 'Отказ' },
  en: { wait: 'Waiting', ask: 'Ask', price: 'Price', agreed: 'Agreed', waiting: 'With the customer', fresh: 'New', buy: 'Purchase', remind: 'Remind', send: 'Send', ours: 'In-house', give: 'Outsource', photo: 'Photo', undo: 'Undo', suppliers: 'Suppliers', refused: 'Refused' },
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

/** The garage's WhatsApp, linked — played in the page: what goes is only written down. */
const playWa = async () => {
  const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
  const world = (window.__wa = { out: [] });
  const face = (x) => ({ key: x.key, state: x.state, at: x.at, title: x.title });
  setWaTransport(async (p, init) => {
    if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 0, unread: 0, later: true };
    if (p === 'chats') return { chats: [], total: 0, unread: 0 };
    if (p === 'number') return { ok: true, chat: `${init.query.phone}@c.us` };
    if (p === 'messages') return { messages: [], more: false };
    if (p === 'outbox' && init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: 'sent', at: Date.now() });
    return { items: world.out.map(face) };
  }, () => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#b98b3f"/><circle cx="40" cy="40" r="22" fill="#5b3c10"/></svg>'));
  await refreshWa();
};

const seed = async () => {
  const { checkIn } = await import('/src/services/orders.ts');
  const { addItem, ensureLabourLine, sendVersion, recordDecisions } = await import('/src/services/estimate.ts');
  const { setDiscount } = await import('/src/services/discount.ts');
  const { syncStage } = await import('/src/services/flow.ts');
  const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
  const { db } = await import('/src/db/db.ts');
  const at = (h) => new Date(Date.now() - h * 3600_000).toISOString();
  const now = at(0);
  await db.suppliers.bulkAdd([
    ...['Al Quoz Parts', 'Sharjah Auto', 'Desert Spares', 'Karama Motors', 'Deira Parts'].map((name, n) => ({ id: 's' + n, name, phone: '+97150000001' + n, createdAt: now, updatedAt: now })),
    { id: 'c1', name: 'Union Alignment LLC', service: true, phone: '+971500000030', createdAt: now, updatedAt: now },
    { id: 'c2', name: 'Blue Paint Workshop', service: true, phone: '+971500000031', createdAt: now, updatedAt: now },
  ]);
  const job = (n, make, model) => checkIn({ plate: { emirate: 'DXB', code: 'K', number: n }, make, model, year: 2019, name: 'Test Person', phone: '+971500000099', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
  const line = (o, titleEn, fils, over = {}) => addItem(o.id, { kind: 'part', block: 'A', titleEn, unitPriceFils: fils, ...over });
  const labour = (o, titleEn, fils, over = {}) => line(o, titleEn, fils, { kind: 'labor', ...over });

  // №19 — two agreed, three waiting for five days, a discount, one added since.
  const a = await job('41901', 'Nissan', 'Patrol');
  await db.orders.update(a.id, { labourOff: true });
  await line(a, 'FRONT LOWER ARM BUSH', 24000, { qty: 2 });
  await labour(a, 'LABOUR CHARGE: LOWER ARM BUSHES, STABILIZER LINKS AND BRAKE PADS REPLACEMENT', 20000);
  const v0 = await sendVersion(a.id, { via: 'whatsapp' });
  await recordDecisions(v0.id, Object.fromEntries((await db.items.where('orderId').equals(a.id).toArray()).map((i) => [i.id, 'approved'])), { method: 'whatsapp' }).catch(async () => {
    for (const i of await db.items.where('orderId').equals(a.id).toArray()) await db.items.update(i.id, { approvalState: 'approved' });
  });
  await line(a, 'STABILIZER LINK FRONT', 9500, { qty: 2 });
  await line(a, 'FRONT BRAKE PADS', 28500);
  await labour(a, 'BRAKE FLUID FLUSH', 10000);
  await setDiscount(a.id, { grossFils: 5000 });
  // (sent five days ago: what is sent cannot be changed after, so the clock says it while it is written)
  const { forgetLastNow } = await import('/src/domain/dates.ts');
  const D = Date;
  const ago = 5 * 24 * 3600_000 + 60_000;
  window.Date = class extends D { constructor(...x) { super(...(x.length ? x : [D.now() - ago])); } static now() { return D.now() - ago; } };
  forgetLastNow();
  await sendVersion(a.id, { via: 'whatsapp' }).finally(() => (window.Date = D));
  await syncStage(a.id);
  const fresh = await line(a, 'CABIN AIR FILTER', 9000);
  await syncStage(a.id);

  // №17 — one part silent, one asked a minute ago, one of the customer's, one never asked about.
  const p = await job('41717', 'Toyota', 'Camry');
  await db.orders.update(p.id, { labourOff: true });
  const pads = await line(p, 'REAR BRAKE PADS', 0);
  const disc = await line(p, 'BRAKE DISC REAR', 0);
  const belt = await line(p, 'FAN BELT', 0, { unconfirmed: undefined });
  const wash = await labour(p, 'CAR WASH', 0);
  const ask = (id, supplierId, h, items) => ({ id, supplierId, phone: '9715000000' + '1' + supplierId.slice(1), at: at(h), items, text: 'x', via: 'link' });
  await db.orders.update(p.id, { asks: [ask('q1', 's0', 72, [pads.id]), ask('q2', 's1', 0.02, [disc.id])] });
  await syncStage(p.id);

  // №22 — an oil change, an alignment given away, a wash with the group's photo, a part.
  const g = await job('42206', 'Lexus', 'LX 570');
  await db.orders.update(g.id, { labourOff: true });
  const shelf = await addShelfProduct({ name: 'TESTOL ATF WS', role: 'gearOil', brand: 'TESTOL', grade: 'ATF WS', packL: 4 });
  await countShelf(shelf.id, 40);
  const oil = await labour(g, 'GEAR OIL CHANGE', 0, { detail: '7L' });
  const align = await labour(g, 'WHEEL ALIGNMENT', 12000);
  const skim = await labour(g, 'DISC SKIMMING', 16000);
  await db.items.update(skim.id, { outsource: { state: 'todo', supplierId: 'c2' }, costPriceFils: 9000, purchaseVatFils: 0 });
  const clean = await labour(g, 'CAR WASH', 5000);
  await db.items.update(clean.id, { fromPhoto: { kind: 'wash', chat: 'g@g.us', msg: 'false_g_1', at: now, fils: 5000 } });
  const filter = await line(g, 'OIL FILTER', 4500);
  await syncStage(g.id);
  // №19 — one refused, one agreed, one still waited for; the parts on the way from the shop.
  const { answerLines } = await import('/src/services/flow.ts');
  const r = await job('41955', 'Mitsubishi', 'Pajero');
  await db.orders.update(r.id, { labourOff: true });
  const pump = await line(r, 'WATER PUMP', 35000);
  const hose = await line(r, 'RADIATOR HOSE UPPER', 8000);
  await labour(r, 'COOLANT FLUSH', 9000);
  await sendVersion(r.id, { via: 'whatsapp' });
  await answerLines([pump.id], 'approve');
  await answerLines([hose.id], 'decline').catch(() => db.items.update(hose.id, { approvalState: 'declined' }));
  await syncStage(r.id);
  // v1.154.1 — a quote sent, then an addition on a tab of its own; a quote with a discount, one line; an oil change with nothing picked for it.
  const { addLineGroup } = await import('/src/services/lineGroups.ts');
  const u = await job('41960', 'Toyota', 'Hilux');
  await db.orders.update(u.id, { labourOff: true });
  await line(u, 'SHOCK ABSORBER FRONT', 30000);
  await sendVersion(u.id, { via: 'whatsapp' });
  await syncStage(u.id);
  const more = await addLineGroup(u.id);
  await line(u, 'WIPER BLADE', 5000, { group: more.id });
  await syncStage(u.id);
  const d = await job('41961', 'Toyota', 'Yaris');
  await db.orders.update(d.id, { labourOff: true });
  const disk = await line(d, 'BRAKE DISC FRONT', 30000);
  await setDiscount(d.id, { pctBp: 1000 });
  await sendVersion(d.id, { via: 'whatsapp' });
  await syncStage(d.id);
  // …two lines, the dear one refused; one agreed line, taken off and put back.
  const e = await job('41963', 'Toyota', 'Avalon');
  await db.orders.update(e.id, { labourOff: true });
  const cheap = await labour(e, 'BATTERY CHECK', 10000);
  const dear = await labour(e, 'GEARBOX OVERHAUL', 200000);
  await setDiscount(e.id, { pctBp: 1000 });
  await sendVersion(e.id, { via: 'whatsapp' });
  await syncStage(e.id);
  const f = await job('41964', 'Toyota', 'Prado');
  await db.orders.update(f.id, { labourOff: true });
  const brake = await labour(f, 'BRAKE SERVICE', 30000);
  await setDiscount(f.id, { pctBp: 1000 });
  await sendVersion(f.id, { via: 'whatsapp' });
  await answerLines([brake.id], 'approve');
  await syncStage(f.id);
  // …a draft with 10 % off: what its sheet changes.
  const q = await job('41965', 'Toyota', 'Fortuner');
  await db.orders.update(q.id, { labourOff: true });
  const alt = await line(q, 'ALTERNATOR', 100000);
  await setDiscount(q.id, { pctBp: 1000 });
  await syncStage(q.id);
  // …the same with the labour the app put for its part; and a quote with the customer, the car's page made.
  const t = await job('41966', 'Toyota', 'Avalon');
  const altr = await line(t, 'ALTERNATOR', 200000);
  await line(t, 'BATTERY', 50000);
  await ensureLabourLine(t.id);
  await setDiscount(t.id, { pctBp: 1000 });
  await syncStage(t.id);
  const h = await job('41967', 'Toyota', 'Yaris');
  await db.orders.update(h.id, { labourOff: true });
  await line(h, 'WATER PUMP', 100000);
  const rad = await line(h, 'RADIATOR', 50000);
  await sendVersion(h.id, { via: 'whatsapp' });
  await syncStage(h.id);
  await db.clientLinks.add({ id: 'TestLink22', vehicleId: h.vehicleId, customerId: h.customerId, createdAt: now });
  const k = await job('41962', 'Toyota', 'Corolla');
  await db.orders.update(k.id, { labourOff: true });
  for (const n of ['A', 'B']) await countShelf((await addShelfProduct({ name: `SAMPLELUBE ${n} 5W-30 4L`, role: 'engineOil', brand: `SAMPLELUBE ${n}` })).id, 20);
  await addShelfProduct({ name: 'OIL FILTER SF-7741', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-7741', make: 'Lexus', model: 'LX 570' });
  const change = await labour(k, 'ENGINE OIL CHANGE', 0);
  const gear = await labour(k, 'GEAR OIL CHANGE', 0);
  await syncStage(k.id);
  return { t: t.id, altr: altr.id, h: h.id, rad: rad.id, q: q.id, alt: alt.id, e: e.id, cheap: cheap.id, dear: dear.id, f: f.id, brake: brake.id, u: u.id, more: more.id, d: d.id, disk: disk.id, k: k.id, change: change.id, gear: gear.id, r: r.id, a: a.id, fresh: fresh.id, p: p.id, pads: pads.id, disc: disc.id, belt: belt.id, wash: wash.id, g: g.id, oil: oil.id, align: align.id, skim: skim.id, clean: clean.id, filter: filter.id };
};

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
    if (!location.protocol.startsWith('http')) return;
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787|WebSocket|EventSource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const text = async (loc) => (await loc.first().innerText()).replace(/\u00a0/g, ' ').replace(/\n/g, ' ');
  const until = async (fn) => {
    for (let k = 0; k < 40; k++) {
      if (await fn().catch(() => false)) return true;
      await wait(150);
    }
    return false;
  };
  const row = (id) => page.locator(`.job-lines .list-row:visible`).filter({ has: page.locator(`[data-line="${id}"]`) });
  const item = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.items.get(x), id);
  const open = async (id) => {
    await page.evaluate((x) => (location.hash = `#/orders/${x}`), id);
    await page.locator(`.job-lines:visible [data-line]`).first().waitFor();
    await wait(900);
  };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  /** A word cut, a thing over another thing's words, a touch under 44: of the lines and their headings on the screen. */
  const ugly = () =>
    page.evaluate((desk) => {
      const out = [];
      const seen = (e) => e.offsetParent !== null;
      for (const e of [...document.querySelectorAll('.part-head-name, .part-head-act .mantine-Button-label, .add-extra-word, .swipe-btn > span')].filter(seen)) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') out.push(['cut', e.textContent]);
      if (!desk) for (const e of [...document.querySelectorAll('.part-head-act, .job-lines .price-add, [data-line-act]')].filter(seen)) if (e.getBoundingClientRect().height < 43.5) out.push(['small', e.textContent, e.getBoundingClientRect().height]);
      for (const r of [...document.querySelectorAll('.job-lines > .list-row')].filter(seen)) {
        const body = r.querySelector('.body')?.getBoundingClientRect();
        const right = r.querySelector(':scope > .price-add, :scope > .price-tap-row, :scope > .money')?.getBoundingClientRect();
        if (body && right && body.right > right.left + 13) out.push(['over', r.textContent.slice(0, 40), body.right, right.left]);
      }
      return out;
    }, !!S.desk);
  /** A finger's swipe over a line, as the phone sends it. */
  const cdp = S.desk ? null : await ctx.newCDPSession(page);
  const swipe = async (id, dx) => {
    await row(id).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(250);
    const box = await row(id).boundingBox();
    const y = box.y + box.height / 2;
    const x0 = dx < 0 ? box.x + box.width * 0.62 : box.x + 90;
    const send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await send('touchStart', x0);
    for (let k = 1; k <= 10; k++) {
      await send('touchMove', x0 + (dx * k) / 10);
      await wait(16);
    }
    await wait(60);
    await send('touchEnd');
    await wait(420);
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1500);
    await page.evaluate(playWa);
    const s = await page.evaluate(seed);

    /* ---------- №19: in parts ---------- */
    await open(s.a);
    await shot('1-parts');
    const heads = page.locator('.part-head:visible');
    const parts = await heads.evaluateAll((x) => x.map((e) => e.dataset.part));
    check(parts.join() === 'agreed,waiting,new', 'three parts in their order', parts);
    const said = [];
    for (let k = 0; k < parts.length; k++) said.push(await text(heads.nth(k)));
    check(said[0]?.includes(w.agreed) && said[0].includes(w.buy) && said[1]?.includes(w.waiting) && /5\s*(д|d)/.test(said[1]) && said[2]?.includes(w.fresh) && said[2].includes(w.send), 'each says what it is, since when, its one step', said);
    check(!said.join(' ').includes(w.remind), 'no «Напомнить» while there is something he has not seen');
    const money = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { itemAmounts } = await import('/src/domain/items.ts');
      const { liveLines } = await import('/src/domain/flow.ts');
      const its = liveLines(await db.items.where('orderId').equals(id).toArray());
      return its.reduce((n, i) => n + itemAmounts(i).gross, 0);
    }, s.a);
    const nums = (x) => [...x.matchAll(/−?-?[\d,]+\.\d\d/g)].map((m) => Math.round(Number(m[0].replace('−', '-').replace(/,/g, '')) * 100));
    const sums = said.map((x) => nums(x)[0]);
    const off = nums(await text(page.locator('.list-row:visible').filter({ has: page.locator('[data-line="discount"]') })))[0];
    check(sums.reduce((n, x) => n + x, 0) - Math.abs(off) === money, 'the parts with the discount come to the total, to the fils', [sums, off, money]);
    check((await page.locator('.line-mark, [data-line-state], [data-quote-state], [data-autopilot]').count()) === 0, 'no marks before the lines, no state rows under them');
    // (v1.158: a phone has no tiles — the suppliers by the lines' tabs, the profit for the owner in the total's card)
    const tiles = await page.locator('[data-line-act]:visible').evaluateAll((l) => l.map((x) => x.dataset.lineAct));
    check(tiles.slice().sort().join() === 'owner,suppliers', 'a thing in one place: no «Скидка», no «Заказать» among the tiles', tiles);
    check((await ugly()).length === 0 && (await fits()), 'nothing cut, small or over another', await ugly());
    // «≡» within its part, then the customer's yes: his lines go to «Согласовано» themselves.
    await page.locator('.job-sums:visible').first().scrollIntoViewIfNeeded();
    await wait(300);
    await shot('1b-total');
    // the new line to the customer: one quote with it and the new sum
    await page.locator('[data-part-act="send"]:visible').scrollIntoViewIfNeeded();
    await press(page.locator('[data-part-act="send"]:visible'));
    await wait(1500);
    await shot('1c-send');
    await page.keyboard.press('Escape');
    await wait(500);
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { sendVersion } = await import('/src/services/estimate.ts');
      const { syncStage } = await import('/src/services/flow.ts');
      if (await db.items.where('orderId').equals(id).filter((i) => i.approvalState === 'draft').count()) await sendVersion(id, { via: 'whatsapp' });
      await syncStage(id);
    }, s.a);
    check(await until(async () => (await heads.evaluateAll((x) => x.map((e) => e.dataset.part))).join() === 'agreed,waiting'), 'sent: nothing new any more');
    check(await page.locator('[data-part-act="remind"]:visible').isVisible(), '«Напомнить» is back: he has it all');
    await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { answerLines } = await import('/src/services/flow.ts');
      await answerLines((await db.items.where('orderId').equals(id).toArray()).filter((i) => i.approvalState === 'pending' && i.kind !== 'discount').map((i) => i.id), 'approve');
    }, s.a).catch((e) => check(false, 'answered', String(e).slice(0, 200)));
    check(await until(async () => (await heads.count()) === 0), 'all agreed — no headings', await heads.allInnerTexts());
    await wait(500);
    await shot('1d-agreed');

    await open(s.r);
    const three = await heads.evaluateAll((x) => x.map((e) => e.dataset.part));
    check(three.join() === 'agreed,waiting,refused', 'one refused — a part of its own, last', three);
    await shot('1e-refused');

    // v1.154.1: what is on another tab is said on this one.
    await open(s.u);
    const tabHeads = () => heads.evaluateAll((x) => x.map((e) => [e.dataset.part, e.dataset.away ?? '', e.innerText.replace(/\s+/g, ' ')]));
    await until(async () => (await tabHeads()).length === 2);
    const main = await tabHeads();
    check(main.map((x) => x[0]).join() === 'waiting,new' && main[1][1] === 'true' && main[1][2].includes('52.50') && main[1][2].includes(w.fresh), 'the main tab: he waits — and what he has not seen, with its sum', main);
    check((await page.locator('[data-part-act]:visible').count()) === 1 && (await page.locator('.part-head[data-away] [data-part-act="send"]:visible').isVisible()), 'one step there: «Отправить», no «Напомнить»');
    check((await ugly()).length === 0 && (await fits()), 'its heading: nothing cut or small', await ugly());
    await shot('1f-elsewhere');
    await press(page.locator('[data-group-tab]:visible').nth(1));
    await wait(700);
    const add = await tabHeads();
    check(add.map((x) => x[0]).sort().join() === 'new,waiting' && add.find((x) => x[0] === 'new')[1] === '' && add.find((x) => x[0] === 'waiting')[1] === 'true', 'the addition’s tab: its own «Новое», and that he waits on the main one', add);
    await shot('1g-elsewhere-2');
    await press(page.locator('[data-group-tab]:visible').nth(0));
    await page.evaluate(async (id) => {
      const { sendVersion } = await import('/src/services/estimate.ts');
      const { syncStage } = await import('/src/services/flow.ts');
      await sendVersion(id, { via: 'whatsapp' });
      await syncStage(id);
    }, s.u);
    check(await until(async () => (await tabHeads()).map((x) => x.slice(0, 2).join('')).join() === 'waiting' && (await page.locator('[data-part-act="remind"]:visible').count()) === 1), 'sent: one heading, «Напомнить» again', await tabHeads());

    // v1.154.1: the only line agreed by a swipe — its quote's discount with it.
    await open(s.d);
    if (S.desk) {
      await row(s.disk).hover();
      await wait(300);
      const yes = row(s.disk).locator('.row-hover-btn').filter({ hasText: 'Согласен' }).first();
      await yes.click();
      // (a deed that fills the row on a phone is asked twice under the mouse)
      await wait(300);
      if ((await row(s.disk).locator('.row-hover-btn[data-armed]').count()) > 0) await wait(400), await yes.click();
    } else {
      await swipe(s.disk, 150);
      await row(s.disk).locator('.swipe-action.lead .swipe-btn').first().tap();
    }
    const states = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.items.where('orderId').equals(id).toArray()).map((i) => i.approvalState).join(), s.d);
    check(await until(async () => (await states()) === 'approved,approved'), 'the line agreed — the discount with it', await states());
    check(await until(async () => (await page.locator('[data-done]:visible').count()) === 1 && (await page.locator('[data-agree-waiting]:visible').count()) === 0), 'the button is «Готово», nobody is asked any more');
    await wait(500);
    await shot('1h-discount');
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await states()) === 'pending,pending'), '«Отменить» — both wait for him again', await states());

    // …the first agreed, the dear one refused in its card: 10 % of what is left, not of both — and the invoice so.
    await open(s.e);
    const live = (id) => page.evaluate(async (x) => {
      const { itemAmounts } = await import('/src/domain/items.ts');
      const { liveLines } = await import('/src/domain/flow.ts');
      return liveLines(await (await import('/src/db/db.ts')).db.items.where('orderId').equals(x).toArray()).reduce((n, i) => n + itemAmounts(i).gross, 0);
    }, id);
    const card = page.locator('.mantine-Modal-content:visible').last();
    const inCard = async (id, name) => {
      const title = row(id).locator('.title').first();
      // (at its first letters: under the mouse the buttons stand over the middle of the row)
      await (S.desk ? title.click({ position: { x: 24, y: 8 } }) : title.tap());
      await card.waitFor();
      await wait(600);
      await press(card.getByRole('button', { name, exact: true }));
      await card.waitFor({ state: 'hidden' });
      await wait(500);
    };
    const L = S.lang === 'ru' ? { yes: 'Согласен', no: 'Отказ', drop: 'Убрать', make: 'Выписать инвойс' } : { yes: 'Agreed', no: 'Refused', drop: 'Remove', make: 'Issue invoice' };
    await inCard(s.cheap, L.yes);
    await inCard(s.dear, L.no);
    check(await until(async () => (await live(s.e)) === 9450), 'the gearbox refused: 10 % of the battery check only', await live(s.e));
    const doneBtn = page.locator('[data-done]:visible');
    check(await until(async () => (await doneBtn.count()) === 1 && (await doneBtn.innerText()).includes('94.50')), 'the button — «Готово · 94.50»', await doneBtn.allInnerTexts());
    await shot('1j-refused');
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await live(s.e)) === 198450), '«Отменить» — the gearbox and 10 % of both', await live(s.e));
    await wait(500);
    await shot('1k-refused-undo');
    // (it waits for him again — refused once more)
    await page.evaluate(async (id) => {
      const { answerLines } = await import('/src/services/flow.ts');
      await answerLines([id], 'decline');
    }, s.dear);
    await until(async () => (await doneBtn.count()) === 1 && (await doneBtn.innerText()).includes('94.50'));
    await press(doneBtn);
    await card.waitFor();
    await wait(600);
    await shot('1l-invoice');
    await press(card.getByRole('button', { name: L.make }).last());
    const billed = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(id).toArray()).map((i) => i.totalFils), s.e);
    check(await until(async () => (await billed()).length === 1) && (await billed())[0] === 9450, 'the invoice — 94.50', await billed());
    await wait(800);

    // …the only agreed line taken off and put back: its 10 % is back with it.
    await open(s.f);
    check((await live(s.f)) === 28350, 'agreed at 283.50');
    await inCard(s.brake, L.drop);
    check(await until(async () => (await live(s.f)) === 0), 'taken off — nothing on the job, no discount of nothing', await live(s.f));
    await shot('1m-dropped');
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await live(s.f)) === 28350), '«Отменить» — 283.50 again', await live(s.f));
    await wait(500);
    await shot('1n-back');

    // …a draft × 2 in its sheet: one sum on the button, in the message, in «Согласовано лично», in «Готово» and in the invoice.
    await open(s.q);
    const toClient = page.locator('[data-to-client]:visible');
    check((await toClient.innerText()).includes('945.00'), 'a draft with 10 % — 945.00 to the customer', await toClient.innerText());
    // (changed on another device by an older version, the discount left as it was: the open job puts it right, outside the live query that drew it)
    for (const [n, sum] of [[3, '2,835.00'], [1, '945.00']]) {
      await page.evaluate(async ([id, qty]) => (await import('/src/db/db.ts')).db.items.update(id, { qty }), [s.alt, n]);
      check(await until(async () => (await toClient.innerText()).includes(sum)), `come from elsewhere × ${n} — ${sum}`, await toClient.innerText());
    }
    const inSheet = async (change) => {
      const title = row(s.alt).locator('.title').first();
      await (S.desk ? title.click({ position: { x: 24, y: 8 } }) : title.tap());
      await card.waitFor();
      await wait(600);
      await change();
      await press(card.getByRole('button', { name: S.lang === 'ru' ? 'Сохранить' : 'Save' }).last());
      await card.waitFor({ state: 'hidden' });
    };
    await inSheet(async () => {
      const fold = card.locator('.qty-step[aria-label="+"]:visible');
      // (v1.160: one of it — in «Ещё» of a part's card)
      if (!(await fold.count())) await press(card.locator('.svc-more-row'));
      await wait(500);
      await press(fold.first());
    });
    await wait(900);
    const offRow = async () => nums(await text(page.locator('.list-row:visible').filter({ has: page.locator('[data-line="discount"]') })))[0];
    check((await toClient.innerText()).includes('1,890.00') && Math.abs(await offRow()) === 21000, '× 2 — 1,890.00, 210.00 off, not 1,995.00', [await toClient.innerText(), await offRow()]);
    await shot('1o-two');
    await press(toClient);
    await card.waitFor();
    check(await until(async () => (await card.locator('textarea').first().inputValue()).includes('1,890.00')), 'the message — the same sum', await card.locator('textarea').first().inputValue().catch(() => ''));
    await wait(400);
    await shot('1p-message');
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });
    await wait(400);
    if (await page.locator('[data-agreed-in-person]:visible').count()) {
      await press(page.locator('[data-agreed-in-person]:visible'));
      await press(page.locator('[data-agreed-in-person-sure]:visible'));
      check(await until(async () => (await doneBtn.count()) === 1 && (await doneBtn.innerText()).includes('1,890.00')), '«Согласовано лично» — «Готово · 1,890.00»', await doneBtn.allInnerTexts());
      await wait(500);
      await press(doneBtn);
      await card.waitFor();
      await wait(600);
      check((await card.innerText()).includes('1,890.00'), 'the window of the invoice — 1,890.00', await card.innerText());
      await shot('1q-two-invoice');
      await press(card.getByRole('button', { name: L.make }).last());
      const made = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.invoices.where('orderId').equals(id).toArray()).map((i) => i.totalFils), s.q);
      check(await until(async () => (await made()).length === 1) && (await made())[0] === 189000, 'the invoice — 1,890.00', await made());
      await wait(800);
    } else check(false, '«Согласовано лично» is there');

    // …a part into the archive and «Отменить»: the labour the app took off with it is back, the same sum on the button.
    await open(s.t);
    const before = [await live(s.t), await toClient.innerText()];
    if (S.desk) {
      await row(s.altr).hover();
      await wait(300);
      const put = row(s.altr).locator('.row-hover-btn').filter({ hasText: 'В архив' }).first();
      await put.click();
      await wait(700);
      if ((await row(s.altr).locator('.row-hover-btn[data-armed]').count()) > 0) await put.click();
    } else {
      await swipe(s.altr, 150);
      await row(s.altr).locator('.swipe-action.lead .swipe-btn').first().tap();
    }
    check(await until(async () => (await live(s.t)) === 47250), 'the alternator in the archive, its labour off: 472.50', await live(s.t));
    await wait(500);
    await shot('1r-archived');
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await live(s.t)) === before[0]) && (await until(async () => (await toClient.innerText()) === before[1])), '«Отменить» — the labour too, the sum as it was', [before, await live(s.t), await toClient.innerText()]);
    await wait(500);
    await shot('1s-archived-undo');

    // …«Согласен» taken back, then a line of it taken off: the customer's page says he agreed to nothing.
    await open(s.h);
    const quotes = () => page.evaluate(async () => (await (await import('/src/services/clientPage.ts')).makePage('TestLink22')).page.visits.flatMap((v) => v.quotes ?? []).map((x) => x.total));
    await press(page.locator('[data-agree-waiting]:visible'));
    check(await until(async () => (await quotes()).join() === '157500'), 'agreed to — on the page, 1,575.00', await quotes());
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => (await quotes()).length === 0), '«Отменить» — not on it', await quotes());
    await wait(500);
    await inCard(s.rad, L.drop);
    check(await until(async () => (await live(s.h)) === 105000), 'the radiator off', await live(s.h));
    check((await quotes()).length === 0, '…still nothing agreed to on the page', await quotes());
    await shot('1t-off-after-undo');

    // v1.154.1: nothing picked for the oil — what to do is read whole, 44 pt under the finger, each use its own.
    await open(s.k);
    const chips = page.locator('.job-lines:visible .shelf-chip[data-pick="none"]');
    check(await until(async () => (await chips.count()) >= 2), 'the oil changes ask to pick their oil', await chips.allInnerTexts());
    await shot('1i-shelf');
    const seen = await chips.evaluateAll((els) =>
      els.map((e) => {
        e.scrollIntoView({ block: 'center' });
        const word = e.querySelector('.shelf-chip-qty');
        const b = e.getBoundingClientRect();
        const x = b.left + Math.min(30, b.width / 2);
        const own = (y) => document.elementFromPoint(x, y)?.closest('.shelf-chip') === e;
        const name = e.querySelector('span');
        const said = name.getClientRects();
        let top = b.top;
        let bottom = b.bottom;
        while (own(top - 1)) top--;
        while (own(bottom + 1)) bottom++;
        return { word: word.textContent, name: name.textContent, whole: name.scrollWidth <= name.clientWidth + 1 && word.getBoundingClientRect().right <= b.right + 1, text: own(said[0].top + 3) && own(said[said.length - 1].bottom - 3), zone: bottom - top };
      }),
    );
    check(seen.every((x) => x.whole && (S.lang === 'ru' ? /выбрать/ : /pick/).test(x.word) && x.text), 'the word «выбрать» is whole, the words of each are its own', seen);
    if (!S.desk) check(seen.every((x) => x.zone >= 36) && seen.at(-1).zone >= 43, 'one use — 44 pt under the finger, two over one another share the room', seen);

    /* ---------- №17: the pill ---------- */
    await open(s.p);
    const pill = (id) => row(id).locator('[data-pill]');
    check(await until(async () => (await pill(s.pads).getAttribute('data-pill')) === 'ask'), 'silent for two hours — «Спросить»', await pill(s.pads).getAttribute('data-pill'));
    check((await pill(s.disc).getAttribute('data-pill')) === 'wait' && (await text(pill(s.disc))) === w.wait, 'asked just now — «Ждём»');
    check((await pill(s.wash).getAttribute('data-pill')) === 'price' && (await text(pill(s.wash))).includes(w.price), 'work — «+ Цена»');
    check((await pill(s.belt).getAttribute('data-pill')) === 'ask', 'nobody was asked about it — «Спросить» too');
    await shot('2-pills');
    check((await ugly()).length === 0 && (await fits()), 'pills: nothing cut, small or over another', await ugly());
    await press(pill(s.pads));
    const menu = page.locator('.pill-menu:visible');
    await menu.waitFor();
    await wait(300);
    await shot('2b-menu');
    const box = await menu.boundingBox();
    check(box.x >= 8 && box.x + box.width <= S.w - 8 && box.y + box.height <= S.h, 'its two ways are inside the screen', box);
    const ways = await text(menu);
    check(ways.includes('3') && !ways.includes('Al Quoz') && (await menu.getByRole('menuitem').count()) === 2, 'three more shops by name, not the one asked', ways);
    check((await menu.getByRole('menuitem').first().boundingBox()).height >= 56, 'a row for a thumb');
    await press(menu.locator('[data-pill-ask]'));
    check(await until(async () => (await pill(s.pads).getAttribute('data-pill')) === 'wait' && (await pill(s.belt).getAttribute('data-pill')) === 'wait'), 'asked — both parts wait');
    await wait(600);
    await shot('2c-review');
    const gone = await page.evaluate(async () => [window.__wa.out.length, (await import('/src/services/waConfirm.ts')).waAsks().length]);
    check(gone[0] === 0 && gone[1] === 3, 'nothing went by itself: three wait in «Проверить и отправить»', gone);
    await page.evaluate(async () => {
      const m = await import('/src/services/waConfirm.ts');
      m.forgetAsks(m.waAsks().map((a) => a.id));
    });
    await page.keyboard.press('Escape');
    await until(async () => (await pill(s.pads).getAttribute('data-pill')) === 'ask');
    await wait(500);
    if (await page.locator('.mantine-Modal-content:visible').count()) await page.keyboard.press('Escape'), await wait(500);
    await press(pill(s.pads));
    await menu.waitFor();
    await press(menu.locator('[data-pill-price]'));
    const field = page.locator('.mantine-Modal-content:visible input').first();
    await field.waitFor();
    check(true, '«Вписать цену» — the price’s sheet');
    await wait(400);
    await page.keyboard.press('Escape');
    await wait(600);

    /* ---------- №22: to the left ---------- */
    await open(s.g);
    await shot('3-signs');
    const sign = (id) => row(id).locator('.kind-thumb').first().getAttribute('data-kind').catch(() => null);
    check((await sign(s.oil)) === 'oil' && (await sign(s.align)) === 'own' && (await sign(s.skim)) === 'out', 'the sign: a drop, our tool, a shop', [await sign(s.oil), await sign(s.align), await sign(s.skim)]);
    check((await text(row(s.skim))).includes('Blue Paint'), 'given away — by name', await text(row(s.skim)));
    check(/7/.test(await text(row(s.oil).locator('.subtitle'))), 'the oil and its litres in the second line', await text(row(s.oil)));
    const picture = row(s.clean).locator('[data-work-photo="group"]');
    check(await picture.isVisible(), 'the group’s photo itself in the square');
    await press(picture);
    await wait(700);
    await shot('3b-photo');
    check((await page.locator('.photo-viewer:visible, [class*="viewer"]:visible').count()) > 0, 'a tap on it — the photo');
    await page.keyboard.press('Escape');
    await wait(600);
    check((await ugly()).length === 0 && (await fits()), 'signs: nothing cut, small or over another', await ugly());
    if (S.desk) {
      await row(s.align).hover();
      await wait(300);
      await shot('3c-hover');
      const names = await row(s.align).locator('.row-hover-btn').allInnerTexts();
      check(names.some((x) => x.includes(w.give)) && names.some((x) => x.includes(w.photo)), 'under the mouse — the same buttons', names);
      const hov = await row(s.align).locator('.row-hover').boundingBox();
      const sum = await row(s.align).locator('.price-tap-row, .money').first().boundingBox();
      check(hov.x + hov.width <= sum.x + 2, 'not over the price', [hov, sum]);
      await row(s.align).locator('.row-hover-btn').filter({ hasText: w.give }).click();
    } else {
      await swipe(s.align, -150);
      await shot('3c-swipe');
      const btns = row(s.align).locator('.swipe-action:not(.lead) .swipe-btn');
      const names = await btns.allInnerTexts();
      check(names.join() === [w.ours, w.give, w.photo].join(), 'three deeds under the finger, none of them deletes', names);
      const wide = await btns.evaluateAll((x) => x.map((e) => [e.getBoundingClientRect().width, e.scrollWidth <= e.clientWidth]));
      check(wide.every(([n, ok]) => n >= 70 && ok), 'each whole', wide);
      // a long swipe does nothing by itself
      await btns.nth(1).tap();
    }
    const sheet = page.locator('.mantine-Modal-content:visible');
    await sheet.waitFor();
    await wait(500);
    await shot('3d-give');
    await press(sheet.locator('.list-row').filter({ hasText: 'Union Alignment' }));
    check(await until(async () => (await item(s.align)).outsource?.supplierId === 'c1'), 'given: kept on the line');
    await wait(500);
    await shot('3e-given');
    check((await sign(s.align)) === 'out' && (await text(row(s.align))).includes('Union Alignment'), 'the shop and its name on the line');
    await press(page.getByRole('button', { name: w.undo }).last());
    check(await until(async () => !(await item(s.align)).outsource), '«Отменить» — ours again');
    if (!S.desk) {
      await wait(500);
      // v1.154.1: his price goes with him — and is back with «Отменить»
      const outside = () =>
        page.evaluate(async (id) => {
          const { jobProfit } = await import('/src/domain/profit.ts');
          const b = await (await import('/src/services/orders.ts')).loadOrderBundle(id);
          return jobProfit({ order: b.order, items: b.items, invoices: b.invoices, expenses: [] }).outside;
        }, s.g);
      const ourselves = async () => {
        await swipe(s.skim, -150);
        await row(s.skim).locator('.swipe-action:not(.lead) .swipe-btn').first().tap();
        return until(async () => !(await item(s.skim)).outsource);
      };
      check((await outside()) === 9000, 'given away — his price is the job’s cost');
      // …the same in its card: another name — not at his price, back to him — it is there again; nothing saved
      await row(s.skim).locator('.title').first().tap();
      const card = page.locator('.mantine-Modal-content:visible').last();
      await card.locator('[data-line-more]').tap();
      await page.locator('[data-line-unlock]').tap();
      const pays = card.locator('[data-sum="cost"] input');
      await pays.waitFor();
      const paid = [await pays.inputValue()];
      for (const name of ['Union Alignment', 'Blue Paint']) {
        const chip = card.locator('[data-svc-who] .chip-supplier').filter({ hasText: name });
        // (the row of names moves first: a tap on a row still moving only stops it)
        await chip.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
        await wait(500);
        await chip.tap();
        await wait(400);
        paid.push(await pays.inputValue());
      }
      check(paid.join() === '90.00,,90.00', 'the card: his price goes and comes with his name', paid);
      // (one of the two asked: the figures are as they were)
      await page.keyboard.press('Escape');
      const leave = page.getByRole('button', { name: S.lang === 'ru' ? 'Закрыть' : 'Close', exact: true });
      await wait(600);
      if ((await page.locator('.mantine-Modal-content:visible').count()) > 0) await leave.last().tap();
      await wait(700);
      check(await ourselves(), '«Мы сами» — not given any more');
      check((await item(s.skim)).costPriceFils === undefined && (await outside()) === 0, 'and his price is not the job’s any more', await item(s.skim));
      await wait(400);
      await shot('3f-ours');
      await page.getByRole('button', { name: w.undo }).last().tap();
      check(await until(async () => (await item(s.skim)).outsource?.supplierId === 'c2' && (await item(s.skim)).costPriceFils === 9000), '«Отменить» — his again, at his price', await item(s.skim));
      await wait(600);
      await swipe(s.skim, -150);
      await row(s.skim).locator('.swipe-action:not(.lead) .swipe-btn').nth(1).tap();
      await sheet.waitFor();
      await wait(500);
      await sheet.locator('.list-row').filter({ hasText: 'Union Alignment' }).tap();
      check(await until(async () => (await item(s.skim)).outsource?.supplierId === 'c1' && (await item(s.skim)).costPriceFils === undefined), 'to another shop — not at the first one’s price', await item(s.skim));
      await wait(600);
      check(await ourselves(), '«Мы сами» again');
      await wait(400);
      check((await sign(s.skim)) === 'own', 'its sign is our tool');
      // a part: its suppliers and the camera
      await swipe(s.filter, -130);
      const of = await row(s.filter).locator('.swipe-action:not(.lead) .swipe-btn').allInnerTexts();
      check(of.length === 2 && of.includes(w.photo) && of.includes(w.suppliers), 'a part — its suppliers and the camera', of);
      const chooser = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
      await row(s.filter).locator('.swipe-action:not(.lead) .swipe-btn').filter({ hasText: w.photo }).tap();
      await wait(200);
      const files = await chooser;
      check(!!files, 'the camera opens in the tap');
      await files?.setFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
      check(await until(async () => (await item(s.filter)).mediaIds?.length === 1), 'the camera: the photo is on the line');
      // right — the archive, as before
      await swipe(s.oil, 130);
      const right = await row(s.oil).locator('.swipe-action.lead .swipe-btn').allInnerTexts();
      check(right.length === 1, 'to the right — the archive, one button, as before', right);
      await wait(300);
    }
    check((await page.locator(S.desk ? '.job-lines:visible [data-line]' : '.screen[data-role="top"] .job-lines [data-line]').count()) === 5, 'no line went anywhere');
    if (S.desk) {
      // beside the board's list — the same lines in a narrow column
      await page.evaluate(() => (location.hash = '#/'));
      const card = page.locator('.jobs-pane, .board-split, main').first().getByText('42206').first();
      await card.waitFor();
      await wait(700);
      await card.click();
      await page.locator('.job-lines:visible [data-line]').first().waitFor();
      await wait(1200);
      await row(s.skim).hover();
      await wait(300);
      await shot('4-beside');
      check((await fits()) && (await ugly()).length === 0, 'beside the board: nothing cut or over another', await ugly());
    }
  } catch (e) {
    check(false, `broke: ${String(e).slice(0, 400)}`);
    await shot('broke').catch(() => undefined);
  }
  check(errors.length === 0, 'no errors in the console', errors);
  await ctx.close();
  console.log(say.join('\n'));
}

(async () => {
  const browser = await launch();
  await Promise.all(SCREENS.map((s) => screen(browser, s)));
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}:\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
