const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.143.3 — three faults of «Детали и механик», end to end on the real server code (a temp folder; WhatsApp is played in the page, so
 * nothing goes out): «Заказать» → «Запросить подтверждение» → «Сообщение» — «Проверить и отправить» is on top and its button takes the tap
 * at once; a part's long name leaves the «×» whole on the screen, its touch no less than 44 pt; the button says the name with no case.
 *   node e2e/v11433.cjs [base]        W=320 SCHEME=dark LANG_UI=en · W=1440 — the PC
 * Shots — test-results/v11433/. Invented data only.
 */
const BASE = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const W = Number(process.env.W || 390);
const L = process.env.LANG_UI || 'ru';
const SCHEME = process.env.SCHEME || 'light';
const desk = W > 800;
const H = desk ? 900 : W < 350 ? 640 : 844;
const OUT = path.join(__dirname, '..', 'test-results', 'v11433');
const LONG = 'REAR CRANKSHAFT OIL SEAL';
const LONGER = 'REAR CRANKSHAFT OIL SEAL WITH HOUSING AND GASKET KIT';
const failed = [];
const check = (is, m, info) => {
  console.log(`${is ? '✓' : '✗'} ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
  if (!is) failed.push(m);
};

async function garage() {
  const src = (f) => import(`file:///${path.join(__dirname, '..', '..', 'server', 'src', f).replace(/\\/g, '/')}`);
  const [{ createApi, createPairing }, { loadConfig }, { createEvents }, { createRelay }, { openStore }, { createParts }] = await Promise.all(['api.mjs', 'config.mjs', 'events.mjs', 'relay.mjs', 'store.mjs', 'parts.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-v11433-'));
  const store = openStore(dir, { keepBackups: 1 });
  const pairing = createPairing();
  const events = createEvents();
  const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async () => new Response('{}') });
  const mechanics = createParts({ store, ai: undefined, push: { news: async () => {} }, events, clientPages: { code: () => 'ABC234' }, log: () => {}, lookMs: 50, aiMs: 50, tellMs: 50 });
  mechanics.start();
  const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: new URL(BASE).origin });
  const api = http.createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, relay, mechanics }));
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${api.address().port}`,
    code: () => pairing.issue().code,
    close: () => {
      mechanics.stop();
      relay.stop();
      events.closeAll();
      api.closeAllConnections();
      api.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}
const until = async (what, fn, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await new Promise((r2) => setTimeout(r2, 120));
  }
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const g = await garage();
  const errors = [];
  let page;
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${desk ? 'desk' : W}-${SCHEME}-${L}-${n}.png`) });
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: SCHEME, isMobile: !desk, hasTouch: !desk });
    await ctx.addInitScript(([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    }, [SCHEME, L]);
    page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
    const press = (loc) => (desk ? loc.click() : loc.tap());
    const wait = (ms) => page.waitForTimeout(ms);
    await page.goto(BASE + '#/settings');
    const id = await until('the app', () => page.evaluate(async () => {
      const { createCustomer } = await import('/src/services/customers.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { db, uid } = await import('/src/db/db.ts');
      const c = await createCustomer({ name: 'Test Client', phone: '050 000 0001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
      const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Oil leak', arrivedNow: true });
      const mech = uid();
      await db.employees.add({ id: mech, name: 'Руслан Тестов', role: 'Mechanic', phone: '+971500000002', active: true, salaryFils: 0, createdAt: new Date().toISOString() });
      await db.orders.update(o.id, { mechanicIds: [mech], mechanicId: mech });
      return o.id;
    }).catch(() => undefined), 40000);
    await page.evaluate(async ([url, code]) => {
      const e = await import('/src/services/sync/engine.ts');
      await e.finishPairing(await e.pairDevice(url, code, 'e2e'), 'send');
      await e.syncNow();
    }, [g.url, g.code()]);
    await until('since', () => page.evaluate(async () => (await import('/src/db/db.ts')).db.partChecks.get('setup')));
    // The garage's WhatsApp, linked — played here: what «goes» is only written down.
    await page.evaluate(async () => {
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const world = { out: [] };
      window.__wa = world;
      const face = (x) => ({ key: x.key, state: x.state, at: x.at, title: x.title });
      setWaTransport(async (p, init) => {
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 0, unread: 0, later: true };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'outbox' && init.method === 'POST') {
          for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: 'sent', at: Date.now() });
          return { items: world.out.map(face) };
        }
        return { items: world.out.map(face) };
      });
      await refreshWa();
    });
    const [seal, longer] = await page.evaluate(async ([oid, a, b]) => {
      const { addItem } = await import('/src/services/estimate.ts');
      const { db } = await import('/src/db/db.ts');
      const ids = [];
      for (const titleEn of [a, b]) ids.push((await addItem(oid, { kind: 'part', block: 'A', titleEn, qty: 1, unitPriceFils: 12000, unitCostFils: 9000 })).id);
      // (agreed by the customer: «Заказать» is there)
      for (const x of ids) await db.items.update(x, { approvalState: 'approved', procurementStatus: 'needed' });
      await (await import('/src/services/sync/engine.ts')).syncNow();
      return ids;
    }, [id, LONG, LONGER]);
    await until('the server saw them', () => page.evaluate(async (x) => (await (await import('/src/db/db.ts')).db.partChecks.bulkGet(x)).every(Boolean), [seal, longer]));
    await page.goto(BASE + '#/orders/' + id);
    await wait(1200);

    // 2 — a long name and the «×»
    /** The «×»: whole on the screen, and a finger 22 pt from its middle, on each side, is still on it. */
    const cross = () => page.evaluate(() => {
      const x = [...document.querySelectorAll('.mantine-Modal-content .mantine-Modal-close')].pop();
      const sheet = x.closest('.mantine-Modal-content').getBoundingClientRect();
      const r = x.getBoundingClientRect();
      const [cx, cy] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
      const hit = (dx, dy) => x.contains(document.elementFromPoint(cx + dx, cy + dy));
      const title = document.querySelector('.pc-title');
      const back = document.querySelector('[data-pc-back]')?.getBoundingClientRect();
      return { left: r.left, right: r.right, w: r.width, sheet: sheet.right, screen: innerWidth, touch: hit(-21.5, 0) && hit(21.5, 0) && hit(0, -21.5) && hit(0, 21.5), title: title && { right: title.getBoundingClientRect().right, cut: title.scrollWidth > title.clientWidth, h: title.getBoundingClientRect().height }, back: back && { left: back.left, w: back.width } };
    });
    for (const [n, x, name] of [['1-card-long', seal, LONG], ['2-card-longer', longer, LONGER]]) {
      await press(page.locator(`:is(button.add-extra[aria-label="${L === 'ru' ? 'Заказать' : 'Order'}"], [data-part-act="buy"]):visible`).first());
      await press(page.locator('[data-buy-step="mechanic"]'));
      await page.locator('[data-parts-check]').waitFor();
      await press(page.locator(`[data-pc-part="${x}"]`));
      await page.locator(`[data-part-card="${x}"]`).waitFor();
      await wait(700);
      await shot(n);
      const c = await cross();
      check(c.right <= c.sheet - 8 && c.right <= c.screen && c.left > 0 && c.w >= (desk ? 24 : 40), `«${name}»: the × is whole on the screen`, c);
      if (!desk) check(c.touch, `«${name}»: the ×'s touch is 44 pt at least`, c);
      check(c.title.right <= c.left && c.back.w >= 36 - 0.5, `«${name}»: the name ends before the ×, «back» is whole`, c);
      await press(page.locator('.mantine-Modal-content .mantine-Modal-close').last());
      await until('the sheet gone', async () => !(await page.locator('.mantine-Modal-content').count()));
      check(true, `«${name}»: a tap on the × closes the sheet`);
    }

    // 1 — «Заказать» → «Запросить подтверждение» → «Сообщение»
    await press(page.locator(`:is(button.add-extra[aria-label="${L === 'ru' ? 'Заказать' : 'Order'}"], [data-part-act="buy"]):visible`).first());
    await press(page.locator('[data-buy-step="mechanic"]'));
    await press(page.locator('[data-pc-ask]'));
    const make = page.locator('[data-pc-send]');
    await make.waitFor();
    await wait(700);
    await shot('3-ask');
    // 3 — the words
    const says = (await make.innerText()).trim();
    check(says === (L === 'ru' ? 'Сообщение: Руслан · 2' : 'Message for Руслан · 2'), 'the button says the name as it is', says);
    await press(make);
    const send = page.locator('[data-wa-ask^="mechparts:"] button.mantine-Button-root').first();
    await send.waitFor({ timeout: 12000 });
    await wait(700);
    await shot('4-review');
    const seen = await send.evaluate((x) => {
      const r = x.getBoundingClientRect();
      return { in: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, on: x.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)), word: x.innerText.trim() };
    });
    check(seen.in && seen.on, '«Проверить и отправить» is on top: its button is seen, nothing over it', seen);
    check((await page.locator('.mantine-Modal-content').count()) === 1, 'one sheet on the screen, not one under another');
    await (desk ? send.click({ timeout: 3000 }) : send.tap({ timeout: 3000 })).catch(() => undefined);
    const went = await until('it went', () => page.evaluate(() => (window.__wa.out.length ? window.__wa.out.map((x) => ({ phone: x.phone, text: x.parts[0].text })) : 0)), 5000).catch(() => []);
    check(went.length === 1 && went[0].phone === '971500000002' && /PARTS CONFIRMATION REQUIRED/.test(went[0].text) && !/120|90\.00/.test(went[0].text.replace(/#\S+/g, '')), 'the button is tapped at once: one message, to the mechanic, no price', went);
    await wait(700);
    await shot('5-sent');
    if (failed.length) throw new Error(`${failed.length} failed`);
    if (errors.length) throw new Error('console: ' + [...new Set(errors)].slice(0, 5).join(' | '));
    console.log('✓ no errors in the console');
  } catch (e) {
    await shot('fail').catch(() => undefined);
    throw e;
  } finally {
    await browser.close();
    g.close();
  }
})().then(() => console.log('OK'), (e) => {
  console.error('FAIL', e.message);
  process.exitCode = 1;
});
