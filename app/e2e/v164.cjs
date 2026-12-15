/*
 * v1.64 «Дела» — the day's things to do from WhatsApp: a personal chat and the chat with oneself talk; the garage's AI (played) says
 * what the manager has to do; the things on «Дела» (today, later, a time, who asked), in «Сегодня» and its tick, the sheet with the
 * message it came from (a tap — the chat), one's own typed, done and taken off with «Отменить», «Проверить чаты», the row in «Ещё»
 * and the PC's menu. The garage's server, its WhatsApp and its AI are played in the page: no server, no WhatsApp and nobody's chats
 * are touched — every name, number and message is made up.
 *
 *   node e2e/v164.cjs [http://localhost:5173/]   — screenshots in test-results/v164/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v164');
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

const RUSTAM = '992900111222@c.us';
const SELF = '971500000001@c.us';

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  try {
    for (const scheme of ['light', 'dark']) {
      for (const size of [
        { width: 390, height: 844 },
        { width: 1440, height: 900 },
      ]) {
        const phone = size.width < 768;
        // the whole path once on each size in light; the dark — only its look
        const full = scheme === 'light';
        const tag = `${phone ? 'phone' : 'pc'}${full ? '' : '-dark'}`;
        const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 2 : 1, locale: 'ru-RU', hasTouch: phone, isMobile: phone, colorScheme: scheme });
        await ctx.addInitScript((dark) => {
          localStorage.setItem('mygarage.feedback', '0');
          localStorage.setItem('mygarage.lang', 'ru');
          if (dark) localStorage.setItem('mygarage.scheme', 'dark');
          window.__url = (name) => performance.getEntriesByType('resource').map((x) => x.name).filter((n) => new RegExp(`/src/${name}(\\?|$)`).test(n)).pop() ?? `/src/${name}`;
        }, !full);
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
        await settle(600);

        // WhatsApp played: a friend asks (and the manager promises), the chat with oneself; the AI says the things.
        await page.evaluate(
          async ({ RUSTAM, SELF }) => {
            const wa = await import(window.__url('services/whatsapp.ts'));
            const ai = await import(window.__url('services/ai.ts'));
            const claim = await import(window.__url('services/claim.ts'));
            const ago = (min) => Date.now() - min * 60_000;
            const msgs = {
              [RUSTAM]: [
                { id: 'false_r_1', chat: RUSTAM, t: ago(30), me: false, type: 'chat', text: 'Ака, завтра в 10 забери меня из аэропорта, терминал 2', ack: 0 },
                { id: 'false_r_2', chat: RUSTAM, t: ago(29), me: false, type: 'chat', text: 'и хлеб купи по дороге', ack: 0 },
                { id: 'true_r_3', chat: RUSTAM, t: ago(25), me: true, type: 'chat', text: 'ок брат, и документы тебе скину вечером', ack: 3 },
              ],
              [SELF]: [{ id: 'true_s_1', chat: SELF, t: ago(40), me: true, type: 'chat', text: 'оплатить DEWA сегодня!!', ack: 3 }],
            };
            const chats = [
              { id: RUSTAM, name: 'Rustam', group: false, phone: '992900111222', unread: 0, t: ago(25), archived: false, pinned: false, muted: false, self: false, last: msgs[RUSTAM][2] },
              { id: SELF, name: 'Я', group: false, phone: '971500000001', unread: 0, t: ago(40), archived: false, pinned: false, muted: false, self: true, last: msgs[SELF][0] },
            ];
            window.__asked = [];
            wa.setWaTransport(
              async (path, init) => {
                if (path === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: SELF, phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 2, unread: 0 };
                if (path === 'chats') return { chats, total: 2, unread: 0 };
                if (path === 'messages') return { messages: msgs[init.query?.chat] ?? [] };
                return {};
              },
              () => '',
            );
            const tomorrow = new Date(Date.now() + 4 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
            ai.setAiTransport(async (path, body) => {
              if (path !== 'todo') throw new Error(`no ai: ${path}`);
              window.__asked.push(body);
              await new Promise((r) => setTimeout(r, 300));
              return {
                chats: body.chats.map((c, k) =>
                  c.kind === 'self'
                    ? { chat: `c${k + 1}`, todos: [{ text: 'Оплатить DEWA', kind: 'self', from: 'm1', who: '', day: new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10), time: '', sure: 0.9 }], done: [], gone: [], moved: [] }
                    : {
                        chat: `c${k + 1}`,
                        todos: [
                          { text: 'Забрать Rustam из аэропорта, терминал 2', kind: 'ask', from: 'm1', who: 'Rustam', day: tomorrow, time: '10:00', sure: 0.95 },
                          { text: 'Купить хлеб для Rustam', kind: 'ask', from: 'm2', who: 'Rustam', day: '', time: '', sure: 0.8 },
                          { text: 'Скинуть Rustam документы', kind: 'promise', from: 'm3', who: 'Me', day: '', time: '', sure: 0.85 },
                        ],
                        done: [],
                        gone: [],
                        moved: [],
                      },
                ),
              };
            });
            claim.setClaimTransport(async () => true);
            await wa.refreshWa();
            await wa.loadChats(true);
          },
          { RUSTAM, SELF },
        );
        const found = await page.evaluate(async ({ RUSTAM, SELF }) => (await import(window.__url('services/todoWatch.ts'))).readTodoChats([RUSTAM, SELF], { now: true }), { RUSTAM, SELF });
        check(found === 4, `${tag}: four things found in the two chats (${found})`);
        const asked = await page.evaluate(() => window.__asked);
        check(asked.length === 1 && asked[0].chats.length === 2, `${tag}: the two chats in one question`);
        check(asked[0]?.chats.some((c) => c.kind === 'self') && asked[0]?.chats.some((c) => c.lines.some((l) => /Me: ок брат/.test(l))), `${tag}: the chat with oneself said so; «Me» for the manager`);

        // «Дела»: today (the self one, the two without a day), later (tomorrow at 10:00)
        await page.goto(BASE + '#/todo/all');
        await page.locator('[data-todo-page]').waitFor({ timeout: 20000 });
        await page.getByText('Оплатить DEWA').first().waitFor({ timeout: 10000 });
        await settle(700);
        const sections = await page.locator('[data-todo-section]').evaluateAll((els) => els.map((e) => e.getAttribute('data-todo-section')));
        check(JSON.stringify(sections) === JSON.stringify(['today', 'later']), `${tag}: sections today and later (${sections})`);
        const later = page.locator('[data-todo-fold="later"] ~ *').first();
        check((await later.innerText()).includes('Забрать Rustam из аэропорта') && /завтра 10:00/i.test(await later.innerText()), `${tag}: the airport — later, «завтра 10:00»`);
        check((await page.locator('.todo-new').count()) >= 3, `${tag}: the new ones marked`);
        check(await page.getByText('Вы обещали · Rustam').first().isVisible(), `${tag}: a promise says so, and whose chat`);
        if (!full) {
          await shot('1-list');
          await ctx.close();
          continue;
        }
        await shot('1-list');
        await settle(2600);
        check((await page.locator('.todo-new').count()) === 0, `${tag}: looked at — no longer marked new`);

        // one's own: typed, Enter
        const field = page.locator('[data-todo-field]');
        await field.click();
        await field.fill('Купить бумагу для принтера');
        await field.press('Enter');
        await page.getByText('Купить бумагу для принтера').first().waitFor({ timeout: 5000 });
        check((await field.inputValue()) === '', `${tag}: typed one added, the field empty again`);

        // a tick — done, in «Сделано сегодня» (folded), «Отменить» brings it back
        const bread = page.locator('.list-row', { hasText: 'Купить хлеб для Rustam' }).first();
        await bread.locator('[data-todo-tick]').click();
        await page.getByText('Сделано', { exact: true }).first().waitFor({ timeout: 5000 });
        await settle(400);
        check((await page.locator('[data-todo-fold="done"]').count()) === 1, `${tag}: «Сделано сегодня» appears`);
        await shot('2-done');
        await page.getByRole('button', { name: 'Отменить' }).first().click();
        await settle(600);
        check((await page.locator('[data-todo-fold="done"]').count()) === 0, `${tag}: «Отменить» — back to do`);

        // the sheet: its words, its day, the message it came from; «Убрать» with «Отменить»
        await page.locator('.list-row', { hasText: 'Скинуть Rustam документы' }).first().click();
        const sheet = page.locator('[data-todo-sheet]');
        await sheet.waitFor({ timeout: 5000 });
        await settle(500);
        check((await sheet.locator('[data-todo-open-chat]').innerText()).includes('Rustam'), `${tag}: the sheet says where it came from`);
        await shot('3-sheet');
        await sheet.locator('[data-todo-when="tomorrow"]').click();
        await sheet.locator('[data-todo-save]').click();
        await settle(700);
        check((await page.locator('[data-todo-fold="later"] ~ *').first().innerText()).includes('Скинуть Rustam документы'), `${tag}: moved to tomorrow — under «Позже»`);
        await page.locator('.list-row', { hasText: 'Купить бумагу для принтера' }).first().click();
        await sheet.waitFor({ timeout: 5000 });
        await sheet.locator('[data-todo-remove]').click();
        await page.getByText('Дело убрано').first().waitFor({ timeout: 5000 });
        const off = await page
          .locator('.list-row', { hasText: 'Купить бумагу для принтера' })
          .first()
          .waitFor({ state: 'detached', timeout: 5000 })
          .then(() => true, () => false);
        check(off, `${tag}: taken off`);
        await page.getByRole('button', { name: 'Отменить' }).first().click();
        await page.locator('.list-row', { hasText: 'Купить бумагу для принтера' }).first().waitFor({ timeout: 5000 });
        check(true, `${tag}: «Отменить» — back`);

        // «Проверить чаты»: nothing new — said so
        await page.locator('[data-todo-check]').click();
        await page.getByText('Новых дел нет').first().waitFor({ timeout: 10000 });
        check(true, `${tag}: «Проверить чаты» — nothing new`);

        // v1.82: «Зам» — a story a person: what Rustam asked together, a tick there too; not tomorrow's; the list behind it
        await page.goto(BASE + '#/?today=1');
        await page.locator('[data-zam-story]').first().waitFor({ timeout: 10000 });
        await settle(900);
        const told = (await page.locator('[data-zam-story]').allInnerTexts()).join('\n');
        check(/Rustam/.test(told) && /Оплатить DEWA/.test(told), `${tag}: «Зам» — Rustam's things, one's own`);
        check(!/Забрать Rustam из аэропорта/.test(told), `${tag}: «Зам» — not tomorrow's`);
        await shot('4-zam');
        await page.evaluate(async () => {
          const { db } = await import(window.__url('db/db.ts'));
          const { doneTodo } = await import(window.__url('services/todos.ts'));
          await doneTodo((await db.todos.toArray()).find((x) => /DEWA/.test(x.text)).id);
        });
        await settle(1200);
        check(!/Оплатить DEWA/.test((await page.locator('[data-zam-story]').allInnerTexts()).join('\n')), `${tag}: done — off its stories`);
        await page.goto(BASE + '#/todo/all');
        await page.locator('[data-todo-page]').waitFor({ timeout: 10000 });

        // a thing from a chat opens the chat (in the app)
        await page.locator('.list-row', { hasText: 'Купить хлеб для Rustam' }).first().click();
        await page.locator('[data-todo-open-chat]').click();
        await page.waitForFunction((id) => decodeURIComponent(location.hash).includes(`/whatsapp/chat/${id}`), RUSTAM, { timeout: 10000 });
        check(true, `${tag}: the message it came from — its chat`);
        await settle(800);
        await shot('5-chat');

        // where «Дела» is: «Ещё» on the phone (with its count), the PC's menu
        if (phone) {
          await page.goto(BASE + '#/more');
          const row = page.locator('[data-route="/todo/all"], a[href="#/todo/all"]').first();
          const rowAny = (await row.count()) ? row : page.locator('.list-row', { hasText: 'Дела' }).first();
          await rowAny.waitFor({ timeout: 10000 });
          check(/\d/.test(await rowAny.innerText()), `${tag}: «Ещё» — «Дела» with how many today`);
          await shot('6-more');
        } else {
          check((await page.locator('.desk-side [data-route="/todo"]').count()) >= 1, `${tag}: the PC's menu — «Зам»`);
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} FAILED:\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
