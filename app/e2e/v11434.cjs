const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { fromMore } = require('./boardlists.cjs');
/*
 * v1.143.4 — «Проверить и отправить» never under the sheet it was prepared from: its layer is in the app's root (App.tsx), older than the
 * screens' sheets. Each place below — a tap, then one sheet on the screen, its «Отправить» seen, nothing over it, and tapped at once:
 *   the board → «Очередь машин» → «Очередь — в рабочую группу» (the sheet goes; not prepared — it stays, the fault said);
 *   «Поставщики» and the search by a part number → a line bought before → ask again;
 *   a chat's «＋» (a PC — the car button of its head): a supplier's — a job's list and quote; a company's group — its visit's report.
 * WhatsApp is played in the page — nothing goes out; no server needed. Three screens side by side: 390, 320 dark EN, a PC 1440.
 *   node e2e/v11434.cjs [base]        ONLY=390|320|desk — one of them
 * Shots — test-results/v11434/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v11434');
const WORK = '120363000000000001@g.us';
const FIRM = '120363000000000002@g.us';
const SHOP = '971501110001@c.us';
const PN = '04465-26420';
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const failed = [];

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
const until = async (what, fn, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await new Promise((r2) => setTimeout(r2, 100));
  }
};

async function seed(page) {
  return page.evaluate(async ([WORK_, FIRM_, SHOP_, PN_]) => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { createCustomer } = await import('/src/services/customers.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    const world = { out: [] };
    window.__wa = world;
    const chats = [[SHOP_, 'Test Parts'], [WORK_, 'Test Work'], [FIRM_, 'Test Firm Cars']].map(([id, name], i) => ({ id, name, group: id.endsWith('@g.us'), phone: id.endsWith('@g.us') ? '' : id.split('@')[0], unread: 0, t: Date.now() - i * 1000, archived: false, pinned: false, muted: false, self: false, last: null }));
    const face = (x) => ({ key: x.key, state: x.state, at: x.at, title: x.title });
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 3, unread: 0, later: true };
      if (p === 'chats') return { chats, total: 3, unread: 0 };
      if (p === 'messages') return { messages: [{ id: `false_${init.query.chat}_K1`, chat: init.query.chat, t: Date.now() - 60000, me: false, type: 'chat', text: 'Hello', ack: 3 }], more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') {
        if (init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: 'sent', at: Date.now() });
        return { items: world.out.map(face) };
      }
      return {};
    });
    await refreshWa();
    await saveWaAuto('work', { to: { chat: WORK_, name: 'Test Work' }, on: false });
    await db.suppliers.put({ id: 'x-shop', name: 'Test Parts', phone: '+971501110001', whatsapp: '+971501110001', waBy: 'hand' });
    await db.priceBook.put({ id: 'paper:x-paper:0', part: 'FRONT BRAKE PADS', name: 'FRONT BRAKE PADS', partNumber: PN_, make: 'Toyota', model: 'Hiace', supplierId: 'x-shop', costFils: 17500, at: '2026-10-05', via: 'paper', kind: 'oem', invoiceNo: 'T-1' });
    const firm = await createCustomer({ name: 'Test Firm', phone: '050 000 0009', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    await db.customers.update(firm.id, { waGroup: { chat: FIRM_, name: 'Test Firm Cars' } });
    const a = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '14341' }, make: 'Hyundai', model: 'Sonata', year: 2016, name: 'Test Client', phone: '+971500000031', docLanguage: 'en', complaint: 'Oil leak', arrivedNow: true });
    const b = await checkIn({ customerId: firm.id, plate: { emirate: 'DXB', code: 'K', number: '14342' }, make: 'Toyota', model: 'Hiace', year: 2019, name: firm.name, phone: firm.phone, docLanguage: 'en', complaint: 'Brakes', arrivedNow: true });
    for (const o of [a, b]) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 30000 });
    await (await import('/src/services/workQueue.ts')).setQueue([a.id, b.id]);
    return true;
  }, [WORK, FIRM, SHOP, PN]);
}

async function screen(browser, S) {
  const errors = [];
  const say = [];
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
  page.setDefaultTimeout(12000);
  let quiet = false;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !quiet && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(700));
  const top = (sel) => page.locator(S.desk ? sel : `.screen[data-role="top"] ${sel}`);
  const sheets = page.locator('.mantine-Modal-content');

  /** After the tap that prepared it: one sheet, its «Отправить» free, tapped — `chat` gets it, once. */
  const review = async (what, prefix, chat, says, n) => {
    const send = page.locator(`[data-wa-ask^="${prefix}"] button.mantine-Button-root`).first();
    await send.waitFor();
    await wait(600);
    await shot(n);
    const seen = await send.evaluate((x) => {
      const r = x.getBoundingClientRect();
      return { in: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, on: x.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)), word: x.innerText.trim() };
    });
    const many = await sheets.count();
    check(seen.in && seen.on, `${what}: «${seen.word}» is seen, nothing over it`, seen);
    check(many === 1, `${what}: one sheet on the screen`, many);
    const was = await page.evaluate(() => window.__wa.out.length);
    await (S.desk ? send.click({ timeout: 3000 }) : send.tap({ timeout: 3000 })).catch(() => undefined);
    const went = await until('it went', () => page.evaluate((k) => (window.__wa.out.length > k ? window.__wa.out.slice(k).map((x) => ({ to: x.chat || `${x.phone}@c.us`, text: x.parts.map((p) => p.text || p.caption || '').join('\n'), files: x.parts.filter((p) => p.name).length })) : 0), was), 4000).catch(() => []);
    check(went.length === 1 && went[0].to === chat && says(went[0]), `${what}: tapped at once — one message, to its chat`, went);
    // (what the fault left behind must not spoil the next place)
    await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());
    for (let k = 0; k < 3 && (await sheets.count()); k++) await page.keyboard.press('Escape'), await wait(450);
    check((await sheets.count()) === 0, `${what}: nothing left open`);
  };

  try {
    await page.goto(BASE + '#/settings');
    await until('the app', () => seed(page).catch((e) => void (S.why = e.message)), 40000).catch((e) => {
      throw new Error(`${e.message}: ${S.why}`);
    });

    // 1 — the queue. First: the cars cannot be read — the sheet stays, nothing prepared.
    await go('#/');
    await (S.desk ? press(top('[data-board-queue]').first()) : fromMore(page, 'queue'));
    const toWork = page.locator('[data-queue-to-work]');
    await toWork.waitFor();
    await wait(500);
    await shot('1-queue');
    quiet = true;
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const was = db.orders.bulkGet;
      db.orders.bulkGet = () => Promise.reject(new Error('e2e: not read'));
      window.__back = () => (db.orders.bulkGet = was);
    });
    await press(toWork);
    await page.locator('.mantine-Notification-root').first().waitFor();
    check((await page.locator('[data-queue-sheet]').count()) === 1 && (await page.locator('[data-wa-confirm]').count()) === 0, 'the queue not prepared: its sheet stays, the fault is said');
    await page.evaluate(() => window.__back());
    quiet = false;
    await until('the button again', () => toWork.isEnabled());
    await page.locator('.mantine-Notification-root button').first().click().catch(() => undefined);
    await wait(400);
    await press(toWork);
    await review('the queue', 'work:queue:', WORK, (x) => /Sonata/.test(x.text) && /Hiace/.test(x.text) && !/300/.test(x.text), '2-queue-review');

    // 2 — a line bought before: «Поставщики», then the search by its number
    await go('#/parts?tab=suppliers&q=' + encodeURIComponent('front brake pads'));
    await press(top('[data-bought-ask]').first());
    await review('«Поставщики»: ask again', 'askpart:', SHOP, (x) => /FRONT BRAKE PADS/.test(x.text), '3-ask-review');
    // (the same question of the same day: the garage's server knows its key)
    await page.evaluate(() => (window.__wa.out = []));
    await go('#/search?q=' + PN);
    const field = top('input[type="search"], input[inputmode="search"]').first();
    if ((await field.count()) && !(await field.inputValue())) await field.fill(PN);
    await press(top('[data-search-by-number] [data-bought-ask]').first());
    await review('the search by a number: ask again', 'askpart:', SHOP, (x) => x.text.includes(PN), '4-search-review');

    // 3 — a supplier's chat, «＋»: a job's list, its quote
    const plus = async (chat) => {
      await go('#/whatsapp/chat/' + encodeURIComponent(chat));
      // (a PC: «＋» only attaches files — the job's actions are the head's car button, v1.58.2)
      await press(S.desk ? page.locator('[data-wa-head-quick]') : top('[data-wa-plus]').last());
    };
    for (const [doc, prefix, says] of [['list', 'list:', (x) => /BRAKE PADS/.test(x.text)], ['quote', 'doc:', (x) => x.files === 1]]) {
      await plus(SHOP);
      const chip = page.locator(`[data-wa-quick-any] [data-wa-quick-doc="${doc}"]`).first();
      await chip.waitFor();
      await wait(500);
      if (doc === 'list') await shot('5-plus');
      await press(chip);
      await review(`a supplier's chat, «＋» → ${doc}`, prefix, SHOP, says, `6-plus-${doc}`);
    }
    // … a company's own group: the visit's report (a PC — its menu)
    await plus(FIRM);
    const report = S.desk ? page.locator('[role="menuitem"]').filter({ hasText: 'Hiace' }).first() : page.locator('[data-wa-quick-doc="report"]').first();
    await report.waitFor();
    await wait(500);
    await press(report);
    await review("a company's group, «＋» → report", 'client:hand:', FIRM, (x) => /Hiace/.test(x.text), '7-plus-report');
    check(!errors.length, 'no errors in the console', [...new Set(errors)].slice(0, 5));
  } catch (e) {
    await shot('fail').catch(() => undefined);
    check(false, `stopped: ${e.message.slice(0, 400)}`, [...new Set(errors)].slice(0, 3));
  } finally {
    console.log(say.join('\n'));
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  try {
    await Promise.all(SCREENS.map((s) => screen(browser, s)));
  } finally {
    await browser.close();
  }
  if (failed.length) throw new Error(`${failed.length} failed`);
})().then(() => console.log('OK'), (e) => {
  console.error('FAIL', e.message);
  process.exitCode = 1;
});
