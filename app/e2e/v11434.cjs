const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.143.4 — one sheet, not a sheet under a sheet: «Проверить и отправить» comes in the place of the sheet the message was made in. The
 * queue's sheet stayed over it: two sheets on the screen, «Отправить» could not be pressed. An iPhone 12 (390×844, touch) and a PC
 * 1440×900, each, the garage's WhatsApp played in the page (setWaTransport), every name and number made up:
 * - the board → «Очередь» → to the work group: one sheet, «Отправить» under the finger, pressed at once — one message, no prices, gone
 *   to the group; «Не сейчас» — the board, no sheet left;
 * - the message could not be made — the queue's sheet stays, nothing waits;
 * - the same looked at in a supplier's chat («＋» → a job's list) and by a part bought before (Suppliers → «Спросить»).
 * Screenshots — test-results/v11434/.
 *
 * Usage: start the dev server, then: BASE_URL=http://localhost:5173/ node e2e/v11434.cjs
 */
const BASE = process.env.BASE_URL || process.argv[2] || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v11434');
fs.mkdirSync(OUT, { recursive: true });
const GROUP = '120363000001434@g.us';
const SHOP = '971501143401@c.us';

const seed = (page) =>
  page.evaluate(
    async ({ GROUP, SHOP }) => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const wa = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { setQueue } = await import('/src/services/workQueue.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      await ensureSeed();
      window.__sent = [];
      const chat = { id: SHOP, name: 'Test Desert Parts', group: false, unread: 0, at: Date.now(), last: { id: 'm1', body: 'Salam', at: Date.now(), fromMe: false, type: 'chat' } };
      wa.setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [chat], total: 1, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: SHOP };
        if (p === 'outbox') {
          const items = init?.body?.items ?? [];
          window.__sent.push(...items);
          return { items: items.map((x) => ({ key: x.key, state: 'sent' })) };
        }
        return {};
      });
      await wa.refreshWa();
      await wa.loadChats(true);
      await saveWaAuto('work', { to: { chat: GROUP, name: 'Test team' } });
      const ids = [];
      for (const [number, model] of [['14341', 'Patrol'], ['14342', 'Urvan']]) {
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'Q', number }, make: 'Nissan', model, name: 'Queue Test', phone: `050 11${number}`, docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
        await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 34567 });
        ids.push(o.id);
      }
      await setQueue(ids);
      await db.suppliers.put({ id: 'x-shop', name: 'Test Desert Parts', phone: '+971501143401', whatsapp: '+971501143401', waBy: 'hand' });
      await db.priceBook.put({ id: 'paper:x-paper:0', part: 'RADIATOR FAN MOTOR', name: 'PATROL FAN MOTOR', partNumber: '21481-1LA0A', make: 'Nissan', model: 'Patrol', supplierId: 'x-shop', costFils: 25000, kind: 'oem', via: 'paper', paper: 'x-paper', invoiceNo: '77', at: new Date().toISOString(), orderId: '', itemId: '' });
    },
    { GROUP, SHOP },
  );

/** The sheets on the screen, and whether «Отправить» of the review is what a finger at its middle touches. */
const look = (page) =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll('[data-wa-ask] button')].find((x) => /^Отправить$/.test(x.innerText.trim()));
    const r = b?.getBoundingClientRect();
    const at = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { sheets: document.querySelectorAll('.mantine-Modal-content').length, touch: !!b && !!at && b.contains(at) };
  });

(async () => {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const errors = [];
  const run = async (name, opts) => {
    const phone = !!opts.hasTouch;
    const check = (ok, what) => {
      console.log(`${ok ? 'ok' : 'FAIL'} ${name}: ${what}`);
      if (!ok) errors.push(`${name}: ${what}`);
    };
    const ctx = await browser.newContext({ locale: 'ru-RU', ...opts });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(`${name} page: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket|e2e: not made/.test(m.text()) && errors.push(`${name} console: ${m.text()}`));
    const top = (sel) => page.locator(phone ? `.screen[data-role="top"] ${sel}` : sel);
    const tap = (loc, o) => (phone ? loc.tap(o) : loc.click(o));
    const shot = (n) => page.screenshot({ path: path.join(OUT, `${name}-${n}.png`) });
    const go = (hash) => page.evaluate((h) => (location.hash = h), hash);
    const sent = () => page.evaluate(() => window.__sent.map((x) => ({ chat: x.chat, phone: x.phone, text: x.parts.map((p) => p.text ?? '').join('\n') })));
    const sendNow = page.locator('[data-wa-ask] button').filter({ hasText: /^Отправить$/ });
    /** Made in a sheet or on a page: the review alone, pressed at once, one more message gone. */
    const review = async (what, press) => {
      const was = (await sent()).length;
      await tap(press);
      // (at once: a finger that finds another sheet over the button does not wait for it)
      const went = await tap(sendNow, { timeout: 3000 }).then(() => true, () => false);
      check(went, `${what}: «Отправить» is pressed at once`);
      if (!went) {
        await shot(`fail-${was}`);
        return undefined;
      }
      await page.waitForFunction((n) => window.__sent.length > n, was, { timeout: 5000 }).catch(() => undefined);
      const all = await sent();
      check(all.length === was + 1, `${what}: one message gone`);
      await page.locator('.mantine-Modal-content').first().waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
      check((await look(page)).sheets === 0, `${what}: no sheet left`);
      return all.at(-1);
    };

    try {
      await page.goto(BASE);
      await page.waitForSelector('.tab-bar, [data-tabbar], .desk-side', { timeout: 60000 });
      await seed(page);
      const chip = top('[data-board-queue]').first();
      const toWork = page.locator('[data-queue-to-work]');

      // 1. Not made: the queue's sheet stays, nothing waits.
      await tap(chip);
      await toWork.waitFor();
      await page.waitForTimeout(600);
      await shot('1-queue');
      await page.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const own = db.orders.bulkGet;
        window.__mend = () => (db.orders.bulkGet = own);
        db.orders.bulkGet = () => Promise.reject(new Error('e2e: not made'));
      });
      await tap(toWork);
      await page.locator('.mantine-Notification-root').first().waitFor();
      await page.waitForTimeout(600);
      check((await toWork.isVisible()) && (await page.locator('[data-wa-confirm]').count()) === 0, 'not made — the queue’s sheet stays, nothing to send');
      await page.evaluate(() => window.__mend());

      // 2. Made: the review in the queue's place — it stays (the back step of the closed sheet does not take it), one sheet.
      await tap(toWork);
      await page.locator('[data-wa-confirm]').waitFor();
      await page.waitForTimeout(1200);
      const is = await look(page);
      check(is.sheets === 1 && is.touch, `the review alone, «Отправить» under the finger (${JSON.stringify(is)})`);
      await shot('2-review');
      if (is.sheets === 1) {
        await tap(page.getByRole('button', { name: 'Не сейчас' }));
        await page.waitForTimeout(700);
        check((await look(page)).sheets === 0, '«Не сейчас» — the board, no sheet left');
        await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());

        // 3. …and pressed at once.
        await tap(chip);
        await toWork.waitFor();
        const m = await review('the queue', toWork);
        check(m?.chat === GROUP && /Patrol/.test(m.text) && /Urvan/.test(m.text) && !/345|AED/.test(m.text), `to the work group, both cars, no prices (${JSON.stringify(m?.text)})`);
      } else {
        // (the old way: both sheets put away, the rest is looked at all the same)
        await page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());
        await page.waitForTimeout(600);
        await page.locator('.mantine-Modal-close').last().click();
        await page.waitForTimeout(600);
      }

      // 4. A supplier's chat: «＋» (a PC — the head's car) → a job's list of parts.
      await go(`#/whatsapp/chat/${encodeURIComponent(SHOP)}`);
      await tap(phone ? top('[data-wa-plus]').first() : top('[data-wa-head-quick]').first());
      const list = page.locator('[data-wa-quick-any] [data-wa-quick-doc="list"]').first();
      await list.waitFor();
      await page.waitForTimeout(600);
      const l = await review('a chat’s «＋»', list);
      check(l?.chat === SHOP, 'a chat’s «＋»: into that chat');

      // 5. A part bought before, asked again (a screen, not a sheet).
      await go(`#/parts?tab=suppliers&q=${encodeURIComponent('fan motor')}`);
      const ask = top('[data-bought-ask]').first();
      await ask.waitFor().catch(() => undefined);
      if (!(await ask.count())) {
        await top('input[type="search"], .search-field input').first().fill('fan motor');
        await ask.waitFor();
      }
      await page.waitForTimeout(600);
      await shot('3-bought');
      const p = await review('a part bought before', ask);
      check(/FAN MOTOR/.test(p?.text ?? ''), 'a part bought before: its question');
    } catch (e) {
      await shot('error').catch(() => undefined);
      errors.push(`${name}: ${e.stack ?? e}`);
    }
    await ctx.close();
  };
  await Promise.all([
    run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }),
    run('pc', { viewport: { width: 1440, height: 900 } }),
  ]);
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'ALL OK');
  process.exit(errors.length ? 1 : 0);
})();
