/*
 * v1.82 — «Зам» (the owner 15/12: «полностью пересобрать экран to do list… объединить с ним и оповещения… только самые важные…
 * виртуальный ассистент, у которого в углу аватарка, объясняет мне коротко о самых важных вещах… расход токенов оптимизированный»):
 * the corner with its number, the bubble of its own, the stories turned by a swipe, put off · done · the main button, «Отменить»,
 * the end, the voice, what can wait, the old ones; the AI asked once for the stories of several things only; a PC.
 * v1.92: it speaks by itself when its screen opens (off here until the voice is looked at — it turns the pages itself).
 * WhatsApp, the garage's AI and the voices are played in the page: no server, nobody's chats, every name and number made up.
 *
 *   node e2e/v182.cjs [http://localhost:5173/]   — screenshots in test-results/v182/ (DARK=1 — the dark theme, LANG_UI=en)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v182');
const DARK = !!process.env.DARK;
const LANG = process.env.LANG_UI === 'en' ? 'en' : 'ru';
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
      const tag = `${phone ? 'phone' : 'pc'}${DARK ? '-dark' : ''}${LANG === 'en' ? '-en' : ''}`;
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone, colorScheme: DARK ? 'dark' : 'light' });
      await ctx.addInitScript(
        ({ dark }) => {
          localStorage.setItem('mygarage.feedback', '0');
          if (!localStorage.getItem('mygarage.lang')) localStorage.setItem('mygarage.lang', 'ru');
          localStorage.setItem('mygarage.linesRec', '0');
          localStorage.setItem('mygarage.zamVoice', '0');
          localStorage.setItem('mygarage.scheme', dark ? 'dark' : 'light');
          window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
          // the phone's own voice, played
          window.__said = [];
          const synth = {
            queue: [],
            timer: 0,
            paused: false,
            getVoices: () => [{ name: 'Milena', lang: 'ru-RU', localService: true, default: true }],
            speak(u) {
              this.queue.push(u);
              if (this.queue.length === 1) this.next();
            },
            next() {
              const u = this.queue[0];
              if (!u) return;
              if (u.text.trim()) window.__said.push(u.text);
              this.timer = setTimeout(() => {
                u.onstart?.();
                this.timer = setTimeout(() => {
                  this.queue.shift();
                  u.onend?.();
                  this.next();
                }, window.__sayMs ?? 250);
              }, 0);
            },
            cancel() {
              this.queue = [];
              clearTimeout(this.timer);
            },
            resume() {},
            pause() {},
          };
          Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
          window.SpeechSynthesisUtterance = function (text) {
            this.text = text;
            this.lang = '';
          };
        },
        { dark: DARK },
      );
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket/.test(m.text()) && errors.push(`${tag} console: ${m.text().slice(0, 300)}`));
      const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
      const settle = (ms) => page.waitForTimeout(ms);

      await page.goto(BASE + '#/settings?tab=data');
      await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
      await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
      if (LANG === 'en') await page.evaluate(() => localStorage.setItem('mygarage.lang', 'en'));
      await page.goto(BASE + '#/');
      if (LANG === 'en') await page.reload();
      await page.getByText('Camry').first().waitFor({ timeout: 30000 });

      // The day, made up: a customer of the garage waits in WhatsApp, Boss's and Damir's things to do, an old pile, a reminder, a debt.
      await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const ai = await import(window.__url('services/ai.ts'));
        const wa = await import(window.__url('services/whatsapp.ts'));
        const news = await import(window.__url('services/news.ts'));
        news.setNewsTransport(async () => {});
        const now = Date.now();
        const iso = (ms) => new Date(now + ms).toISOString();
        const H = 3600_000;
        // a customer's chat: the first customer with a phone
        const customer = (await db.customers.toArray()).find((c) => c.phone && c.type !== 'company');
        const chat = `${(customer.whatsapp || customer.phone).replace(/\D/g, '')}@c.us`;
        window.__customer = { id: customer.id, name: customer.name, chat };
        const row = (id, name, text, at) => ({ id, name, group: false, phone: id.split('@')[0], unread: 1, t: now + at, archived: false, pinned: false, muted: false, self: false, last: { id: `m_${id}`, chat: id, t: now + at, me: false, type: 'chat', text, ack: 0 } });
        const chats = [row(chat, customer.name, 'Hello, when will my car be ready?', -2.4 * H), row('971501112233@c.us', 'Дамир', 'Ok brother', -0.2 * H), row('971509998877@c.us', 'Rashid Parts', 'ok', -50 * H)];
        wa.setWaTransport(async (p) => (p === 'status' ? { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'G' }, platform: 'smbi', web: '', error: '', chats: chats.length, unread: 2 } : p.startsWith('chats') ? { chats, total: chats.length, unread: 2 } : p.startsWith('messages') ? { messages: [], more: false } : {}), () => '');
        // the AI: each story its words; what it was asked — kept
        window.__zam = [];
        ai.setAiTransport(async (path, body) => {
          if (path === 'zam') {
            window.__zam.push(body);
            return {
              stories: body.stories.map((s, i) => {
                const damir = /Дамир/.test(s.split('\n')[0]);
                return damir
                  ? { key: `s${i + 1}`, head: body.lang === 'en' ? 'Damir waits for the bumper photos' : 'Дамир ждёт фото бампера', say: body.lang === 'en' ? 'Send Damir the photos of the Patrol’s bumper, then ask the price of the headlight.' : 'Отправьте Дамиру фото бампера Patrol, потом узнайте цену фары.', weight: 5 }
                  : { key: `s${i + 1}`, head: body.lang === 'en' ? `${window.__customer.name} asks about the car` : `${window.__customer.name}: спрашивает о машине`, say: body.lang === 'en' ? 'They ask when the car will be ready. Name a time in the chat.' : 'Спрашивает, когда машина будет готова. Назовите время в чате.', weight: 5 };
              }),
            };
          }
          throw new Error(`no ai: ${path}`);
        });
        const from = (msg, at, over = {}) => ({ chat: '971501112233@c.us', name: 'Дамир', msg, t: now + at, who: 'Дамир', ...over });
        const todo = (id, text, at, over = {}) => ({ id, text, kind: 'ask', from: from(`false_${id}`, at), seenAt: iso(0), createdAt: iso(at), ...over });
        await db.todos.bulkAdd([
          todo('t-photo', 'Отправить Дамиру фото бампера Patrol', -1 * H, { prio: 'high', at: iso(-0.5 * H) }),
          todo('t-pump', 'Узнать цену фары для Patrol', -1 * H, { kind: 'promise' }),
          todo('t-loc', 'Скинуть адрес стоянки', -2 * H),
          todo('t-tyre', 'Спросить, какие свечи ставить: обычные или иридиевые, и сколько штук', -3 * H),
          todo('t-water', 'Напомнить про воду в радиаторе', -4 * H, { prio: 'low' }),
          ...Array.from({ length: 6 }, (_, i) => todo(`t-old${i}`, `Старое дело ${i + 1}`, -(6 + i) * 24 * H, { from: from(`false_old${i}`, -(6 + i) * 24 * H, { chat: '971509998877@c.us', name: 'Rashid Parts', who: 'Rashid' }) })),
        ]);
        await db.reminders.add({ id: 'r-rent', text: 'Оплатить аренду гаража', at: iso(-0.1 * H), repeat: 'none', createdAt: iso(-24 * H) });
        // two debts past their term: a company on account, a person
        const { checkIn } = await import(window.__url('services/orders.ts'));
        const { createCustomer } = await import(window.__url('services/customers.ts'));
        const { addItem } = await import(window.__url('services/estimate.ts'));
        const { leaveOnDebt } = await import(window.__url('services/flow.ts'));
        const { quickInvoice } = await import(window.__url('services/money.ts'));
        const sig = new Blob(['sig'], { type: 'image/png' });
        const day = new Date(now - 70 * 24 * H).toISOString().slice(0, 10);
        for (const [c, sum, plate] of [[{ name: 'Fleet Desk', phone: '050 777 8201', type: 'company', companyName: 'MADE UP FLEET LLC' }, 320000, '82001'], [{ name: 'Omar Made Up', phone: '050 777 8202', type: 'individual' }, 100000, '82002']]) {
          const who = await createCustomer({ preferredChannel: 'whatsapp', docLanguage: 'en', ...c });
          const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number: plate }, make: 'Toyota', model: 'Coaster', customerId: who.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
          await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: sum, vatRateBp: 0 });
          await quickInvoice(o.id, { day });
          await leaveOnDebt(o.id, { amountFils: sum, dueDate: new Date(now - 30 * 24 * H).toISOString().slice(0, 10), signature: sig });
        }
        await wa.refreshWa();
        await wa.loadChats(true);
        await (await import(window.__url('services/zam.ts'))).refreshZam();
      });
      const L = (ru, en) => (LANG === 'en' ? en : ru);
      const z = () =>
        page.evaluate(async () => {
          const n = (await import(window.__url('services/zam.ts'))).zamNow();
          return { ready: n.ready, fresh: n.fresh, deck: n.deck.map((x) => ({ key: x.key, lead: x.lead, score: Math.round(x.score), tasks: x.tasks.length, news: x.news.length })), all: n.stories.length, tasks: n.tasks.length };
        });
      const until = async (f, ms = 12000) => {
        const end = Date.now() + ms;
        for (;;) {
          const v = await z();
          if (f(v) || Date.now() > end) return v;
          await settle(200);
        }
      };
      const toast = page.locator('.undo-toast').first();
      const undo = async () => {
        await toast.getByRole('button', { name: L('Отменить', 'Undo') }).click();
        await settle(700);
      };
      const says = page.locator('[data-zam-says]');

      // (reopened in English: it has spoken already — put away)
      await settle(1500);
      if (await says.count()) await says.locator('.zam-says-x').click().catch(() => undefined);
      // — the stories of the day —
      const first = await until((v) => v.deck.some((x) => x.lead === 'reply') && v.deck.some((x) => x.key === 'debts'));
      check(first.deck.length === 5 && first.tasks > 12, `${tag}: ${first.tasks} things of the day — 5 stories (${first.deck.map((x) => `${x.lead} ${x.score}`).join(', ')})`);
      check(first.deck.some((x) => x.key === 'debts'), `${tag}: the debts past their term are among them`);
      await settle(400);
      check((await page.locator('.today-bell').count()) === 0, `${tag}: the bell is gone`);
      const corner = page.locator('[data-zam-corner]:visible').first();
      check(/^(Зам|Zam): [45] /.test((await corner.getAttribute('aria-label')) ?? ''), `${tag}: the corner says how many (${await corner.getAttribute('aria-label')})`);

      // — it speaks up: news at once, a tap opens its job —
      const job = await page.evaluate(async () => {
        const { db } = await import(window.__url('db/db.ts'));
        const o = (await db.orders.toArray()).filter((x) => !['closed', 'cancelled', 'delivered'].includes(x.stage)).sort((x, y) => x.number - y.number)[0];
        const { tellNews } = await import(window.__url('services/news.ts'));
        await tellNews('answer', { key: 'answer:e2e1', title: '✅ Ahmed согласен · Toyota Camry', body: '«ok go ahead» · 1 250 AED', kept: '1 250 AED', url: `#/orders/${o.id}` });
        return o.id;
      });
      await says.waitFor({ timeout: 5000 });
      await settle(450);
      check((await says.getAttribute('data-zam-says')) === 'news' && ((await says.getAttribute('data-tail')) === 'true' || (await says.getAttribute('data-low')) === 'true'), `${tag}: news — a bubble at the corner, on a phone under the tabs (v1.139)`);
      await shot('1-news');
      const withNews = await until((v) => v.deck.some((x) => x.news), 6000);
      check(withNews.deck.some((x) => x.news === 1), `${tag}: the news is in the stories too (not seen yet)`);
      const kept = await page.evaluate(async () => (await (await import(window.__url('db/db.ts'))).db.news.get('answer:e2e1'))?.body);
      check(kept === '1 250 AED', `${tag}: the customer's words are not kept (${kept})`);
      await says.locator('.zam-says-body').click();
      await page.waitForFunction((id) => location.hash.includes(id), job, { timeout: 8000 });
      await settle(900);
      check(!(await page.evaluate(async () => (await (await import(window.__url('services/news.ts'))).unseenNews()).length)), `${tag}: its job opened — the news is known`);
      await page.goto(BASE + '#/');
      await settle(600);

      // — its stories —
      await page.locator('[data-zam-corner]:visible').first().click();
      await page.locator('[data-zam-story]').first().waitFor({ timeout: 10000 });
      await settle(1500);
      const heads = () => page.locator('[data-zam-story]:visible .zam-head, [data-zam-story] .zam-head').allInnerTexts();
      const asked = await page.evaluate(() => window.__zam);
      check(asked.length === 1 && asked[0].stories.length >= 2 && asked[0].stories.length <= 4, `${tag}: the AI asked once, of ${asked[0]?.stories.length} stories of several things`);
      check(!/@c\.us|971\d{6}/.test(JSON.stringify(asked)) && /Отправить Дамиру фото/.test(JSON.stringify(asked)), `${tag}: facts only — no chats' ids, no numbers`);
      check((await heads()).some((h) => h === L('Дамир ждёт фото бампера', 'Damir waits for the bumper photos')), `${tag}: the AI's words on the story`);
      check((await page.locator('.zam-say').first().innerText()).length < 420, `${tag}: a story is short`);
      await shot('2-first');
      const page1 = () => page.evaluate(() => document.querySelector('.zam-page:not([aria-hidden]) [data-zam-story]')?.getAttribute('data-zam-story') ?? 'end');
      const go = async (key) => {
        if (!phone) return;
        await page.evaluate((k) => {
          const el = document.querySelector('[data-zam-pager]');
          const i = k === 'end' ? el.children.length - 1 : [...el.children].findIndex((x) => x.querySelector(`[data-zam-story="${k}"]`));
          el.scrollTo({ left: i * el.clientWidth, behavior: 'instant' });
        }, key);
        await settle(350);
      };
      const story = (key) => page.locator(`.zam-page:has([data-zam-story="${key}"])`);
      const acts = (key) => page.locator(`[data-zam-acts="${key}"]`);
      const n0 = await page.locator('[data-zam-story]').count();
      if (phone) {
        check((await page.locator('.zam-segs > span').count()) === n0, `${tag}: a segment a story (${n0})`);
        // a swipe turns the page
        const was = await page1();
        const cdp = await ctx.newCDPSession(page);
        const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 420 }] });
        await touch('touchStart', 330);
        for (let x = 310; x >= 70; x -= 30) {
          await touch('touchMove', x);
          await settle(16);
        }
        await touch('touchEnd');
        await settle(900);
        check((await page1()) !== was, `${tag}: a swipe — the next story (${was} → ${await page1()})`);
        check((await page.locator('[data-zam]').count()) === 1, `${tag}: the swipe did not close the screen`);
      }
      const damir = 'w:971501112233@c.us';
      // a thing ticked off, taken back
      await go(damir);
      const rows0 = await story(damir).locator('[data-zam-row]').count();
      await story(damir).locator('[data-zam-tick]').first().click();
      await toast.waitFor({ timeout: 5000 });
      await settle(700);
      check((await story(damir).locator('[data-zam-row]').count()) === rows0 - 1, `${tag}: a thing ticked off — off the story`);
      await undo();
      await settle(300);
      check((await story(damir).locator('[data-zam-row]').count()) === rows0, `${tag}: «Отменить» — back`);
      // put off, taken back
      await go(damir);
      await acts(damir).locator('[data-zam-later]').click();
      await settle(1100);
      check((await story(damir).count()) === 0 && (await page.locator('[data-zam-story]').count()) === n0 - 1, `${tag}: «Потом» — the story left, nothing came in its place`);
      await shot('3-later');
      await undo();
      check((await story(damir).count()) === 1, `${tag}: «Отменить» — the story back`);
      // done whole
      await go(damir);
      await acts(damir).locator('[data-zam-done]').click();
      await settle(1300);
      const left = await page.evaluate(async () => (await (await import(window.__url('db/db.ts'))).db.todos.toArray()).filter((x) => x.from?.chat === '971501112233@c.us' && !x.doneAt).length);
      check((await story(damir).count()) === 0 && left === 1, `${tag}: «Готово» — everything of the story done; what can wait stays on the list (${left} left)`);
      await undo();
      await settle(300);
      const back = await page.evaluate(async () => (await (await import(window.__url('db/db.ts'))).db.todos.toArray()).filter((x) => x.from?.chat === '971501112233@c.us' && !x.doneAt).length);
      check(back === 5, `${tag}: «Отменить» — all of it back (${back})`);
      // the debts: the reminders made ready, seen before they go
      await go('debts');
      await settle(200);
      check(/4,200/.test(await story('debts').locator('.zam-head').innerText()), `${tag}: the debts — their sum (${await story('debts').locator('.zam-head').innerText()})`);
      check((await story('debts').locator('[data-zam-row]').count()) === 2, `${tag}: …a row a customer`);
      await shot('4-debts');
      check(/2/.test(await acts('debts').locator('[data-zam-main]').innerText()), `${tag}: «Напомнить · 2»`);
      await acts('debts').locator('[data-zam-main]').click();
      const confirm = page.locator('.mantine-Modal-content', { hasText: 'MADE UP FLEET' }).first();
      await confirm.waitFor({ timeout: 30000 });
      await settle(500);
      check(/Omar Made Up/.test(await confirm.innerText()), `${tag}: both reminders in «Проверить и отправить» — nothing went by itself`);
      await shot('5-remind');
      await page.keyboard.press('Escape');
      await settle(600);

      // — said aloud (v1.92): by itself when its screen opens — no button, no AI; the device's voice, story after story; its face — quiet —
      check((await page.locator('[data-zam-tell]').count()) === 0, `${tag}: no «Рассказать»`);
      await page.evaluate(async () => {
        window.__said = [];
        window.__sayMs = 500;
        (await import(window.__url('ui/zamAlive.ts'))).setZamVoiceOn(true);
      });
      if (phone) await page.locator('.screen[data-role="top"] .nav-close, .screen[data-role="top"] .nav-back').first().click();
      else await page.evaluate(() => (location.hash = '#/'));
      await settle(900);
      await page.locator('[data-zam-corner]:visible').first().click();
      await page.locator('[data-zam-story]').first().waitFor({ timeout: 10000 });
      await page.waitForFunction(() => window.__said.length >= 2, null, { timeout: 15000 });
      const face = page.locator('[data-zam-face]').first();
      check((await face.getAttribute('aria-pressed')) === 'true', `${tag}: opened — it speaks by itself`);
      await shot('6-telling');
      const said = await page.evaluate(() => window.__said);
      check(new RegExp(L('^(Доброе|Добрый)', '^Good')).test(said[0]), `${tag}: it greets, then tells the first (${said.slice(0, 3).join(' | ').slice(0, 120)})`);
      await face.click();
      await settle(900);
      const n1 = await page.evaluate(() => window.__said.length);
      await settle(900);
      check((await page.evaluate(() => window.__said.length)) === n1 && (await face.getAttribute('aria-pressed')) === 'false', `${tag}: its face tapped — silent`);
      await page.evaluate(async () => (await import(window.__url('ui/zamAlive.ts'))).setZamVoiceOn(false));

      // — the end —
      if (phone) await go('end');
      await settle(300);
      await shot('7-end');
      check((await page.locator('[data-zam-after="rest"]').isVisible()) && (await page.locator('[data-zam-after="add"]').isVisible()), `${tag}: what can wait — one line, a thing of one's own`);
      const old = page.locator('[data-zam-after="old"]');
      check(/6/.test(await old.innerText()), `${tag}: the old ones — ${(await old.innerText()).split('\n')[0]}`);
      await old.click();
      await toast.waitFor({ timeout: 5000 });
      await settle(600);
      check((await old.count()) === 0, `${tag}: taken off in one tap`);
      await undo();
      await old.waitFor({ timeout: 5000 });
      check(/6/.test(await old.innerText()), `${tag}: «Отменить» — all six back`);
      await page.locator('[data-zam-after="rest"]').click();
      await page.locator('[data-todo-page]').waitFor({ timeout: 8000 });
      await settle(900);
      // (v1.108: a row a person or a car, in two groups)
      check((await page.locator('[data-day-group="now"]').count()) === 1 && (await page.locator('[data-day-group="wait"]').count()) === 1 && (await page.locator('[data-day-row]').count()) >= 5, `${tag}: «Все дела» — «Сейчас» and «Подождёт», a row a person or a car`);
      await shot('8-all');
      if (phone) {
        await page.locator('.screen[data-role="top"] .nav-back').click();
        await settle(800);
        await go('end');
        await page.locator('[data-zam-close]').click();
        await settle(900);
        check((await page.evaluate(() => location.hash.replace(/\?.*/, ''))) === '#/', `${tag}: «Понятно» — back on the board`);
      } else {
        await page.goto(BASE + '#/');
        await settle(900);
      }
      const after = await until((v) => v.fresh === 0, 4000);
      check(after.fresh === 0, `${tag}: looked at — no number in the corner (${after.fresh})`);
      await shot('9-corner-after');

      // — opened again: a short word of what was not said; the old address of a notification —
      await page.evaluate(() => localStorage.removeItem('mygarage.zam.told'));
      await page.reload();
      await says.waitFor({ timeout: 15000 });
      await settle(500);
      check((await says.getAttribute('data-zam-says')) === 'brief', `${tag}: opened again — it says the most important by itself`);
      await shot('10-brief');
      await says.locator('.zam-says-x').click();
      await settle(500);
      check((await says.count()) === 0, `${tag}: «×» — gone`);
      await page.goto(BASE + '#/?today=1');
      await page.locator('[data-zam]').waitFor({ timeout: 8000 });
      check(true, `${tag}: a notification of before opens it`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.error(`\n${errors.length} problem(s):\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nall good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
