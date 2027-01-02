/*
 * v1.80 — the owner's notes #57–#60:
 * - the work group's photo of the oil → the job's oil change with «4LTR 5W30», the AI's card, the sign on the line, «Отменить» (#57);
 * - the wash group's photo with its price → the job's CAR WASH with that price, the sign (#58);
 * - «Перевести на русский» on any message (his own too) and, on a PC, on any text selected and right-clicked (#59);
 * - «Ответ как я» that found nothing new to say — says so and why, «Всё равно предложить» asks for one (#60).
 * The garage's server, its WhatsApp and its AI are played in the page: no server, no WhatsApp and nobody's chats are touched — every
 * name, number and message is made up.
 *
 *   node e2e/v180.cjs [http://localhost:5173/]   — screenshots in test-results/v180/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v180');
fs.mkdirSync(OUT, { recursive: true });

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
  try {
    for (const size of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const phone = size.width < 768;
      const tag = phone ? 'phone' : 'pc';
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone });
      await ctx.addInitScript(() => {
        localStorage.setItem('mygarage.feedback', '0');
        localStorage.setItem('mygarage.lang', 'ru');
        window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 30000 });
      await page.goto(BASE + '#/');
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });
      await settle(800);

      // Two open demo jobs whose cars have a whole plate: the oil goes to one, the wash to the other; a customer with a number to chat with.
      const seed = await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const { waDigits } = await import(window.__url('domain/whatsapp.ts'));
        const orders = (await db.orders.toArray()).filter((o) => ['diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check'].includes(o.stage) && !o.archivedAt).sort((a, b) => a.number - b.number);
        const cars = [];
        let chat = null;
        for (const o of orders) {
          const v = await db.vehicles.get(o.vehicleId);
          const c = await db.customers.get(o.customerId);
          if (v?.plate?.number && v.plate.emirate && cars.length < 2 && !cars.some((x) => x.vehicleId === v.id)) cars.push({ orderId: o.id, number: o.number, vehicleId: v.id, plate: v.plate, make: v.make, model: v.model });
          const digits = waDigits(c?.whatsapp || c?.phone || '');
          if (digits && !chat) chat = { chat: `${digits}@c.us`, phone: digits, name: c.name };
        }
        return cars.length === 2 && chat ? { cars, ...chat } : null;
      });
      check(!!seed, `${tag}: two demo jobs with plates and a customer with a number`);
      if (!seed) continue;

      // The server played: WhatsApp ready, the work group and the wash group each with a photo; the AI reads them, translates, replies.
      await page.evaluate(async (s) => {
        const wa = await import(window.__url('services/whatsapp.ts'));
        const ai = await import(window.__url('services/ai.ts'));
        const claim = await import(window.__url('services/claim.ts'));
        const auto = await import(window.__url('services/waAuto.ts'));
        const WORK = '120363000000000001@g.us';
        const WASH = '120363000000000002@g.us';
        const t = Date.now() - 4 * 60_000;
        const from = { id: '971500000009@c.us', name: 'Mechanic' };
        const said = { id: 'false_c_2', chat: s.chat, t, me: false, type: 'chat', text: 'bro is my car ready?', ack: 0 };
        const mine = { id: 'true_c_1', chat: s.chat, t: t - 3600_000, me: true, type: 'chat', text: 'Ok. i will tell to mechanic', ack: 3 };
        const msgs = {
          [WORK]: [{ id: 'false_w_1', chat: WORK, t, me: false, type: 'image', text: '', ack: 0, from }],
          [WASH]: [
            { id: 'false_x_1', chat: WASH, t, me: false, type: 'image', text: '', ack: 0, from },
            { id: 'false_x_2', chat: WASH, t: t + 20_000, me: false, type: 'chat', text: '35', ack: 0, from },
          ],
          [s.chat]: [mine, said],
        };
        const chats = [
          { id: s.chat, name: s.name, group: false, phone: s.phone, unread: 1, t, archived: false, pinned: false, muted: false, self: false, last: said },
          { id: WORK, name: 'Garage team', group: true, phone: '', unread: 0, t, archived: false, pinned: false, muted: false, self: false, last: msgs[WORK][0] },
          { id: WASH, name: 'Car wash', group: true, phone: '', unread: 0, t, archived: false, pinned: false, muted: false, self: false, last: msgs[WASH][1] },
        ];
        window.__asked = [];
        window.__notices = [];
        ai.onAiNotice((n) => window.__notices.push({ kind: n.kind, orderId: n.orderId, line: n.line, detail: n.detail, fils: n.fils, cost: n.cost }));
        wa.setWaTransport(
          async (path, init) => {
            if (path === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: chats.length, unread: 1 };
            if (path === 'chats') return { chats, total: chats.length, unread: 1 };
            if (path === 'messages') return { messages: msgs[init.query?.chat] ?? [] };
            return {};
          },
          () => 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
        );
        const [oilCar, washCar] = s.cars;
        ai.setAiTransport(async (path, body) => {
          window.__asked.push({ path, body });
          if (path === 'group-photos') {
            return {
              photos: body.pieces.map((p) =>
                body.kind === 'oil'
                  ? { key: p.key, oil: 'engine', plate: oilCar.plate, make: oilCar.make, model: oilCar.model, grade: '5W-30', litres: 4, cans: 1, base: 'full', filter: true, brand: 'SAMPLELUBE', sure: 0.95 }
                  : { key: p.key, car: true, plate: washCar.plate, wash: 'FULL WASH', price: 35, tax: '', sure: 0.9 },
              ),
            };
          }
          if (path === 'translate') return { text: body.text.includes('ready') ? 'Брат, моя машина готова?' : 'Перевод выделенного', from: 'en' };
          if (path === 'my-reply') {
            await new Promise((r) => setTimeout(r, 300));
            if (body.force) return { variants: [{ messages: ['Parts came brother', 'Today evening ready'] }], lang: 'en', need: 'none' };
            return { variants: [], lang: 'en', need: 'none', why: 'Вы уже ответили: скажете механику' };
          }
          throw new Error(`no ai: ${path}`);
        });
        claim.setClaimTransport(async () => true);
        await auto.saveWaAuto('work', { to: { chat: WORK, name: 'Garage team' } });
        await auto.saveWaAuto('wash', { to: { chat: WASH, name: 'Car wash' } });
        await wa.refreshWa();
        await wa.loadChats(true);
      }, seed);

      // #57 · #58: the photos read — two cards of the garage's AI, the lines on the jobs.
      const got = await page.evaluate(async () => (await import(window.__url('services/groupPhotos.ts'))).readGroupPhotos());
      check(got === 2, `${tag}: the oil photo and the wash photo both taken (${got})`);
      // the cards come one after another (AiNotices): the first now, both said
      await page.locator('[data-ai-photo]').first().waitFor({ timeout: 10000 });
      const notes = await page.evaluate(() => window.__notices);
      check(notes.length === 2 && notes.some((n) => n.kind === 'oil' && n.detail === '4LTR 5W30') && notes.some((n) => n.kind === 'wash' && n.cost === 3500 && n.fils === 4500), `${tag}: two cards of the garage's AI — the oil with its description, the wash 35 → 45 (+10 AED)`);
      await settle(500);
      await shot('1-cards');
      const lines = await page.evaluate(async (s) => {
        const { db } = await import(window.__url('db/db.ts'));
        const of = async (id) => (await db.items.where('orderId').equals(id).toArray()).filter((i) => i.fromPhoto);
        return { oil: await of(s.cars[0].orderId), wash: await of(s.cars[1].orderId) };
      }, seed);
      check(lines.oil.length === 1 && /OIL/.test(lines.oil[0].titleEn) && lines.oil[0].detail === '4LTR 5W30', `${tag}: the job's oil line gets «4LTR 5W30» (an oil line there already — no second one) (${lines.oil[0]?.titleEn} · ${lines.oil[0]?.detail})`);
      check(lines.wash.length === 1 && lines.wash[0].costPriceFils === 3500 && lines.wash[0].unitPriceFils === 4500 && lines.wash[0].fromPhoto.kind === 'wash', `${tag}: the wash line on the other job — purchase 35, the customer 45 before VAT`);

      // No sign of it on the job's line.
      await page.locator('[data-ai-photo]').first().click();
      await page.waitForURL(/\/orders\//, { timeout: 10000 });
      await page.goto(BASE + `#/orders/${seed.cars[0].orderId}`);
      await page.locator('[data-line]:visible').first().waitFor({ timeout: 10000 });
      await settle(600);
      await shot('2-job-oil');
      check((await page.locator('[data-from-photo]').count()) === 0, `${tag}: the oil line says nothing of where it came from (v1.166, №9)`);

      // The same photos again — nothing new.
      const again = await page.evaluate(async () => (await import(window.__url('services/groupPhotos.ts'))).readGroupPhotos());
      check(again === 0, `${tag}: the same photos are not taken twice`);

      // #59: the chat — «Перевести на русский» on their message.
      await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(seed.chat)}`);
      const top = phone ? '.screen[data-role="top"] ' : '';
      await page.locator(`${top}.wa-bubble`, { hasText: 'bro is my car ready?' }).first().waitFor({ timeout: 20000 });
      await settle(800);
      if (phone) {
        await page.evaluate(async (q) => {
          const el = [...document.querySelectorAll(q)].find((x) => x.textContent.includes('bro is my car ready?'));
          const r = el.getBoundingClientRect();
          const touch = (type) => {
            const t = new Touch({ identifier: 1, target: el, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
            el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t], targetTouches: type === 'touchend' ? [] : [t] }));
          };
          touch('touchstart');
          await new Promise((res) => setTimeout(res, 650));
          touch('touchend');
        }, `${top}.note-row[data-in] .note-swipe`);
        await page.locator('[data-wa-focus] [data-wa-menu-item="translateRu"]').waitFor({ timeout: 5000 });
        await settle(400);
        await shot('3-menu');
        await page.locator('[data-wa-focus] [data-wa-menu-item="translateRu"]').click();
      } else {
        await page.locator('.wa-bubble', { hasText: 'bro is my car ready?' }).first().click({ button: 'right' });
        const item = page.getByRole('menuitem', { name: 'Перевести на русский' });
        await item.waitFor({ timeout: 5000 });
        await settle(300);
        await shot('3-menu');
        await item.click();
      }
      await page.locator(`${top}[data-wa-extra="done"]`, { hasText: 'Брат, моя машина готова?' }).first().waitFor({ timeout: 10000 });
      check(true, `${tag}: «Перевести на русский» — the Russian under the message`);
      await settle(300);
      await shot('4-translated');

      // #60: «Ответ как я» — nothing new to say: said so and why; «Всё равно предложить» — a reply asked even so.
      await page.locator('[data-wa-mine-btn]').first().click();
      await page.locator('[data-wa-mine-none]').first().waitFor({ timeout: 10000 });
      await settle(300);
      await shot('5-not-needed');
      check((await page.locator('.wa-mine-why').first().innerText()).includes('Вы уже ответили'), `${tag}: «Ответ сейчас не нужен» and why`);
      check((await page.locator('[data-wa-mine-send]').count()) === 0, `${tag}: nothing to send while no reply is needed`);
      await page.locator('[data-wa-mine-anyway]').click();
      await page.locator('[data-wa-mine-bubbles]').first().waitFor({ timeout: 10000 });
      const bubbles = await page.locator('.wa-mine-bubble').allInnerTexts();
      check(bubbles.join('|') === 'Parts came brother|Today evening ready', `${tag}: «Всё равно предложить» — his reply`);
      const asks = await page.evaluate(() => window.__asked.filter((a) => a.path === 'my-reply').map((a) => a.body.force));
      check(JSON.stringify(asks) === '[false,true]', `${tag}: asked first as usual, then even so`);
      await shot('6-anyway');
      await page.locator('[data-wa-mine-x]').click();

      // #59 on a PC: any text selected and right-clicked — «Перевести на русский», the translation in a card.
      if (!phone) {
        await page.goto(BASE + `#/orders/${seed.cars[0].orderId}`);
        const h = page.locator('.desk-bar h1, h1').first();
        await h.waitFor({ timeout: 10000 });
        await settle(600);
        await h.evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          const s = window.getSelection();
          s.removeAllRanges();
          s.addRange(r);
        });
        const box = await h.boundingBox();
        await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + box.height / 2, { button: 'right' });
        const item = page.getByRole('menuitem', { name: 'Перевести на русский' });
        await item.waitFor({ timeout: 5000 });
        await shot('7-selection-menu');
        await item.click();
        await page.locator('[data-sel-translate="done"]').waitFor({ timeout: 10000 });
        check((await page.locator('[data-sel-tr-out]').innerText()).includes('Перевод выделенного'), `${tag}: selected text — its Russian in a card`);
        await settle(300);
        await shot('8-selection-card');
        await page.keyboard.press('Escape');
        await settle(300);
        check((await page.locator('[data-sel-translate]').count()) === 0, `${tag}: Escape closes the card`);
      }

      // The settings: both switches are there.
      await page.goto(BASE + '#/whatsapp/auto?tab=read');
      await settle(1200);
      check((await page.locator('[data-wa-auto="work-photos"]').count()) === 1 && (await page.locator('[data-wa-auto="wash-read"]').count()) === 1, `${tag}: «WhatsApp сам» — the oil photos and the wash switches`);
      check((await page.locator('[data-wa-auto="wash-markup:10"][aria-pressed="true"]').count()) === 1, `${tag}: «Наценка на мойку» — +10 AED chosen by default`);
      await page.locator('[data-wa-auto="wash-markup:10"]').scrollIntoViewIfNeeded();
      await shot('9-auto');
      await ctx.close();
    }
  } catch (e) {
    errors.push(String(e?.stack ?? e));
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
