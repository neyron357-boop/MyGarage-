const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.157 — №32 «Одна кнопка»: «Поставщики» opens low — «Спросить цену»: the part with no price, the best three not asked about it (faces, how fast each answers), when
 * the first answer is to be waited for, «По очереди · 3». A face tapped — without him; the words put right there; «Другие» — the whole window: parts
 * with a price not ticked and their price said, those asked — what each said. All asked, every part priced, no WhatsApp here — the whole window at once.
 * A line's swipe — about that line alone; many parts — the first three and «ещё N». The AI agent's prompt — in the job's «…».
 * WhatsApp is played in the page — nothing goes out; the clock stands at 11:20 in Dubai (the shops open).
 *   node e2e/v1157.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1157/. Invented data only.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1157');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { rest: /на остальные 2 цена уже есть/, first: /Первый ответ — около 11:2[67]/, next: /молчит 20 мин — спросим следующего/, send: (n) => `По очереди · ${n}`, none: /Нет в наличии/, silent: /молчит 2 ч/ },
  en: { rest: /the other 2 have prices/, first: /First answer — about 11:2[67]/, next: /silent 20 min — we ask the next one/, send: (n) => `In turn · ${n}`, none: /Not available/, silent: /silent 2 h/ },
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
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { db, uid } = await import('/src/db/db.ts');
    await ensureSeed();
    const world = { out: [], on: true };
    window.__wa = world;
    setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: world.on ? 'ready' : 'idle', linked: world.on, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 0, unread: 0, later: true, turns: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') {
        if (init.method === 'POST') for (const x of init.body.items) if (!world.out.some((o) => o.key === x.key)) world.out.push({ ...x, state: x.after ? 'queued' : 'sent', at: Date.now() });
        return { items: world.out.map((x) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title })) };
      }
      return {};
    });
    await refreshWa();
    // Six shops for the make; how fast each answers — from its chat.
    const shops = [['Al Noor Auto Parts', 6], ['Khan Brothers Spare Parts LLC', 12], ['Deira Spares', 9], ['Golden Falcon Automotive Genuine Spare Parts Trading', 0], ['Blue Gulf', 21], ['Sand Hill Trading', 45]];
    const sups = [];
    for (const [k, [name, min]] of shops.entries()) {
      const phone = `+97150112000${k + 1}`;
      const s = await saveSupplier({ name, phone, makes: ['Kia'] });
      await db.suppliers.update(s.id, { waChecks: { [phone]: { ok: true, at: new Date().toISOString() } } });
      if (min) await db.table('chatFacts').put({ id: `${phone.slice(1)}@c.us`, phone: phone.slice(1), name, turns: [1, 2, 3, 4, 5, 6 - (k % 3)].map((d) => ({ t: Date.now() - d * 86400000 * 3 - k * 60000, r: min * 60, p: 1, mk: ['Kia'] })) });
      sups.push({ id: s.id, name, phone });
    }
    const job = async (number, lines) => {
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number }, make: 'Kia', model: 'Sportage', year: 2017, name: 'Test Client', phone: '+971500000031', docLanguage: 'en', complaint: 'Service', arrivedNow: true });
      const ids = [];
      for (const x of lines) ids.push((await addItem(o.id, { kind: 'part', block: 'A', qty: 1, unitPriceFils: 0, ...x })).id);
      return { id: o.id, ids };
    };
    const one = await job('14341', [{ titleEn: 'FRONT CONTROL ARM BUSH SET', qty: 2 }, { titleEn: 'FRONT BRAKE PADS', costPriceFils: 18000, unitPriceFils: 26000 }, { titleEn: 'OIL FILTER' }]);
    await db.items.update(one.ids[2], { offers: [{ id: uid(), kind: 'oem', supplierId: sups[4].id, costFils: 3500 }] });
    const many = await job('14342', ['FRONT SHOCK ABSORBER LEFT', 'FRONT SHOCK ABSORBER RIGHT', 'STABILIZER LINK', 'UPPER MOUNTING', 'RUBBER BOOT'].map((titleEn) => ({ titleEn })));
    return { one, many, sups };
  });

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    // 11:20 in Dubai, whenever it is run
    const Real = Date;
    const day = Math.floor((Real.now() + 4 * 3600000) / 86400000) * 86400000 - 4 * 3600000;
    const shift = day + (11 * 60 + 20) * 60000 - Real.now();
    window.Date = class extends Real {
      constructor(...a) {
        super(...(a.length ? a : [Real.now() + shift]));
      }
      static now() {
        return Real.now() + shift;
      }
    };
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, process.env.LONG ? 3000 : 300)));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(1100));
  const sheet = page.locator('.mantine-Modal-content.ask-sheet');
  const low = sheet.locator('[data-ask-quick]');
  const order = (id) => page.evaluate(async (x) => (await import('/src/db/db.ts')).db.orders.get(x), id);
  const open = async () => {
    await press(page.locator(`${S.desk ? '' : '.screen[data-role="top"] '}.add-extra[aria-label="${S.lang === 'ru' ? 'Поставщики' : 'Suppliers'}"]:visible`).first());
    await sheet.waitFor();
    await wait(900);
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await wait(500);
  };
  /** Everything of the sheet inside it, buttons ≥ 44, nothing cut or broken in the middle of a word. */
  const fits = async (what) => {
    const bad = await sheet.evaluate((root, least) => {
      const out = [];
      const box = root.getBoundingClientRect();
      for (const b of root.querySelectorAll('button:not(.mantine-Modal-close)')) {
        const r = b.getBoundingClientRect();
        if (!r.width || b.closest('[inert]')) continue;
        if (r.height < least && !b.classList.contains('chip')) out.push(['small', b.innerText || b.getAttribute('aria-label'), r.height]);
        if (r.left < box.left - 1 || r.right > box.right + 1) out.push(['out', b.innerText]);
        const l = b.querySelector('.mantine-Button-label');
        if (l && l.scrollWidth > l.clientWidth + 1) out.push(['cut', b.innerText]);
      }
      const body = root.querySelector('.mantine-Modal-body');
      if (body.scrollWidth > body.clientWidth + 1) out.push(['wide', body.scrollWidth, body.clientWidth]);
      return out;
    }, S.desk ? 29.5 : 43.5);
    check(!bad.length, `${what}: nothing cut, every button can be hit`, bad);
  };
  const faces = () => low.locator('[data-ask-face]').evaluateAll((l) => l.map((x) => x.dataset.askFace));
  try {
    await page.goto(BASE + '#/');
    await wait(2500);
    const { one, many, sups } = await seed(page);

    /* ---------- opened: all chosen ---------- */
    await go(`#/orders/${one.id}`);
    await open();
    check(await low.isVisible(), 'it opens low');
    check((await low.locator('[data-ask-quick-part]').count()) === 1 && /FRONT CONTROL ARM BUSH SET/.test(await low.innerText()), 'the part with no price, and it alone', await low.innerText());
    check(w.rest.test(await low.innerText()), 'the others have their price — said', await low.innerText());
    const three = await faces();
    check(three.length === 3, 'the best three', three);
    check(/~6/.test((await low.innerText()).replace(/\u00a0/g, ' ')) || three.every((id) => id !== sups[0].id), 'how fast each answers', await low.innerText());
    const foot = async () => (await sheet.innerText()).replace(/\u00a0/g, ' ');
    check(w.next.test(await foot()), 'silent 20 minutes — the next one is asked', await foot());
    await shot('1-low');
    await fits('low');
    const height = (await sheet.boundingBox()).height;
    check(S.desk || height < S.h * (S.h < 700 ? 0.95 : 0.66), 'a low sheet', height);

    /* ---------- a face off and on, the words ---------- */
    const send = sheet.locator('[data-ask-send]');
    check((await send.innerText()).trim() === w.send(3), 'the button: in turn, three', await send.innerText());
    await press(low.locator('[data-ask-face]').nth(1));
    await wait(450);
    check((await send.innerText()).trim() === w.send(2), 'a face tapped — without him', await send.innerText());
    await shot('2-two');
    await press(low.locator('[data-ask-face]').nth(1));
    await wait(450);
    await press(low.locator('[data-ask-words-open]'));
    await wait(500);
    const words = low.locator('textarea').first();
    const own = await words.inputValue();
    check(/1\. FRONT CONTROL ARM BUSH SET/.test(own), 'the words that go, seen', own);
    await words.fill(own + '\nUrgent please');
    await wait(300);
    await shot('3-words');
    await fits('the words');
    await press(send);
    await sheet.waitFor({ state: 'detached' });
    await wait(600);
    const out = await page.evaluate(() => window.__wa.out.map((x) => ({ phone: x.phone, after: x.after, text: x.parts[0].text })));
    check(out.length === 3 && !out[0].after && !!out[1].after && out[2].after > out[1].after, 'sent in turn: one now, two at their time', out);
    check(out.every((x) => /Urgent please$/.test(x.text) && /BUSH SET/.test(x.text) && !/OIL FILTER|BRAKE PADS/.test(x.text)), 'his own words went, of that part alone', out);
    const phones = (ids) => ids.map((id) => sups.find((s) => s.id === id).phone.slice(1));
    check(out.map((x) => x.phone.replace(/\D/g, '')).join() === phones([three[0], three[2], three[1]]).join() || out.map((x) => x.phone.replace(/\D/g, '')).join() === phones(three).join(), 'to those three', [out.map((x) => x.phone), phones(three)]);
    const asks = (await order(one.id)).asks;
    check(asks.length === 3 && asks.every((a) => a.items.join() === one.ids[0]), 'kept on the job', asks);
    await shot('4-asked');

    /* ---------- again: the next ones; «Другие» ---------- */
    await page.evaluate(async ({ id, item, a, b, c }) => {
      const { db, uid } = await import('/src/db/db.ts');
      const at = new Date(Date.now() - 2 * 3600000).toISOString();
      const o = await db.orders.get(id);
      for (const x of window.__wa.out) Object.assign(x, { state: 'sent', after: undefined });
      await db.orders.update(id, { askTurns: undefined, asks: o.asks.map((x) => ({ ...x, at, ...(x.supplierId !== c ? { replies: [{ id: 'm' + x.supplierId, at, text: 'x', lines: 1 }] } : {}) })) });
      await db.items.update(item, { offers: [{ id: uid(), kind: 'oem', supplierId: a, na: true }] });
      void b;
    }, { id: one.id, item: one.ids[0], a: three[0], b: three[1], c: three[2] });
    await page.evaluate(async () => (await import('/src/services/whatsapp.ts')).refreshWa());
    await wait(900);
    await open();
    const next = await faces();
    check(next.length === 3 && next.every((id) => !three.includes(id)), 'again: the next three, nobody twice', next);
    await shot('5-next');
    await press(sheet.locator('[data-ask-more]'));
    await sheet.locator('[data-ask-all-window]').waitFor();
    await wait(600);
    check((await sheet.locator('[data-ask-part][aria-pressed="true"]').count()) === 1, 'the whole window: the part with no price alone is ticked');
    check((await sheet.locator('[data-ask-part] [data-ask-price]').allInnerTexts()).join('|') === '180.00|35.00', 'the others say their price', await sheet.locator('[data-ask-part]').allInnerTexts());
    check((await sheet.locator('[data-ask-free] [data-ask-supplier][aria-pressed="true"]').count()) === 3, 'the chosen three are seen at once, over the others');
    const said = (await sheet.locator('[data-ask-asked]').innerText()).replace(/\u00a0/g, ' ');
    check(w.none.test(said) && w.silent.test(said), 'those asked — what each said', said);
    const order_ = await sheet.evaluate((r) => r.querySelector('[data-ask-free]').getBoundingClientRect().top < r.querySelector('[data-ask-asked]').getBoundingClientRect().top);
    check(order_, 'first — who can still be asked');
    await shot('6-all');
    await fits('the whole window');
    await sheet.locator('[data-ask-asked]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(400);
    await shot('7-asked-words');
    await sheet.locator('.mantine-Modal-body').evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await wait(300);
    await close();

    /* ---------- one line alone, many parts, all priced, everybody asked ---------- */
    await go(`#/orders/${many.id}`);
    await open();
    check((await low.locator('[data-ask-quick-part]').count()) === 3 && (await low.locator('[data-ask-quick-rest]').count()) === 1, 'five parts: three by name, «ещё 2»', await low.innerText());
    await shot('8-many');
    await fits('many parts');
    await close();
    if (!S.desk) {
      const row = page.locator('.screen[data-role="top"] .list-row', { hasText: 'STABILIZER LINK' }).first();
      await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await wait(300);
      const box = await row.boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const x0 = box.x + box.width * 0.62;
      const send_ = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + box.height / 2 }] });
      await send_('touchStart', x0);
      for (let k = 1; k <= 10; k++) (await send_('touchMove', x0 - 15 * k), await wait(16));
      await wait(60);
      await send_('touchEnd');
      await wait(450);
      await row.locator('.swipe-action:not(.lead) .swipe-btn').first().tap();
      const came = await sheet.waitFor({ timeout: 2500 }).then(() => true, () => false);
      if (came) {
        await wait(900);
        check((await low.locator('[data-ask-quick-part]').count()) === 1 && /STABILIZER LINK/.test(await low.innerText()), 'a line’s swipe — about it alone', await low.innerText());
        await shot('9-line');
        await close();
      } else check(false, 'a line’s swipe opens it');
    }
    await page.evaluate(async ({ id, item, ids }) => {
      const { db } = await import('/src/db/db.ts');
      const o = await db.orders.get(id);
      const at = new Date(Date.now() - 3600000).toISOString();
      await db.orders.update(id, { asks: ids.map((s) => ({ ...o.asks[0], id: 'x' + s.id, key: undefined, replies: undefined, supplierId: s.id, phone: s.phone.slice(1), items: [item], at })) });
    }, { id: one.id, item: one.ids[0], ids: sups });
    await go(`#/orders/${one.id}`);
    await open();
    check((await sheet.locator('[data-ask-all-window]').count()) === 1 && (await sheet.locator('[data-ask-asked] [data-ask-supplier]').count()) === 6, 'everybody asked — the whole window at once, all in «Уже спрошены»');
    await shot('10-everybody');
    await close();
    await page.evaluate(async (id) => (await import('/src/db/db.ts')).db.items.update(id, { costPriceFils: 42000 }), one.ids[0]);
    await wait(600);
    await open();
    check((await sheet.locator('[data-ask-all-window]').count()) === 1 && (await sheet.locator('[data-ask-part][aria-pressed="true"]').count()) === 0, 'every part priced — the whole window, nothing ticked');
    await close();

    /* ---------- no WhatsApp of the garage here ---------- */
    await page.evaluate(async () => ((window.__wa.on = false), (await import('/src/services/whatsapp.ts')).refreshWa()));
    await go(`#/orders/${many.id}`);
    await open();
    check((await sheet.locator('[data-ask-all-window]').count()) === 1 && (await sheet.locator('a[href*="wa.me"], a[href*="whatsapp"]').count()) >= 3, 'no WhatsApp here — the whole window, each one’s chat by its link');
    await shot('11-no-wa');
    await close();

    /* ---------- the AI agent's prompt: the job's «…» ---------- */
    if (!S.desk) {
      await press(page.locator('.screen[data-role="top"]').getByRole('button', { name: /^(Ещё|More)$/ }).first());
      await wait(700);
      await press(page.getByText(S.lang === 'ru' ? 'Промпт для ИИ' : 'AI prompt', { exact: true }).first());
      await wait(600);
      const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
      check(/STABILIZER LINK/.test(clip) && /Sportage/i.test(clip), 'the prompt for the AI agent — from «…»', clip.slice(0, 200));
    }
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.message.split('\n').slice(0, 6).join(' | ')}`);
    await shot('error').catch(() => undefined);
  }
  check(!errors.length, 'the console is clean', errors);
  console.log(say.join('\n'));
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  for (const S of SCREENS) await screen(browser, S);
  await browser.close();
  console.log(failed.length ? `\nFAILED ${failed.length}:\n${failed.join('\n')}` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
