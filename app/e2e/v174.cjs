/*
 * v1.74 «Дела» smarter — the important apart, one thing once (the owner: «Сделать to do list более умным и качественным. Выделять
 * самые важные от неважных… убирать дубликаты, иногда в чате несколько раз пишем про одну вещь — в to do list сохраняется несколько
 * раз»). WhatsApp and the garage's AI (played in the page) say: the boss — an urgent transfer (important); Omar asks for the
 * invoice twice and for oil; the family group asks for the same oil; a note to self that can wait (not urgent); a thing for
 * tomorrow that matters. Two lines of one thing already on the list (written before v1.74) are made one. On «Дела»: «Важно» first,
 * «Сегодня», «Не срочно» folded, «Позже» with a flag; the invoice once, «2 раза»; the oil once; the sheet — «Важно · Обычно · Не
 * срочно», to «Не срочно» with «Отменить»; «Сегодня» — the important one with a flag first. No server, no WhatsApp and nobody's
 * chats are touched — every name, number and message is made up.
 *
 *   node e2e/v174.cjs [http://localhost:5173/]   — screenshots in test-results/v174/
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v174');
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

const BOSS = '971502223344@c.us';
const OMAR = '971501112233@c.us';
const FAMILY = '120363000000000077@g.us';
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

        // Two lines of one thing written before v1.74 — made one; then WhatsApp and the AI played.
        const merged = await page.evaluate(
          async ({ BOSS, OMAR, FAMILY, SELF }) => {
            const { db } = await import(window.__url('db/db.ts'));
            const todos = await import(window.__url('services/todos.ts'));
            const ago = (min) => Date.now() - min * 60_000;
            const now = new Date().toISOString();
            await db.todos.bulkAdd([
              { id: 'old-1', text: 'Позвонить Карим насчёт шин Prado', kind: 'ask', from: { chat: '971503334455@c.us', name: 'Karim', msg: 'false_k_1', t: ago(300), who: 'Karim' }, seenAt: now, createdAt: new Date(ago(299)).toISOString() },
              { id: 'old-2', text: 'Перезвонить Кариму по шинам Prado', kind: 'ask', from: { chat: '971503334455@c.us', name: 'Karim', msg: 'false_k_2', t: ago(200), who: 'Karim' }, seenAt: now, createdAt: new Date(ago(199)).toISOString() },
            ]);
            const n = await todos.mergeTodoTwins();

            const wa = await import(window.__url('services/whatsapp.ts'));
            const ai = await import(window.__url('services/ai.ts'));
            const claim = await import(window.__url('services/claim.ts'));
            const msgs = {
              [BOSS]: [{ id: 'false_b_1', chat: BOSS, t: ago(30), me: false, type: 'chat', text: 'срочно переведи Рустаму 500 за запчасти, он ждёт', ack: 0 }],
              [OMAR]: [
                { id: 'false_o_1', chat: OMAR, t: ago(60), me: false, type: 'chat', text: 'bro send me the invoice of the Patrol pls', ack: 0 },
                { id: 'true_o_2', chat: OMAR, t: ago(59), me: true, type: 'chat', text: 'ок, скину', ack: 3 },
                { id: 'false_o_3', chat: OMAR, t: ago(20), me: false, type: 'chat', text: 'bro the invoice?? and buy oil 5W-30 for the Patrol', ack: 0 },
              ],
              [FAMILY]: [{ id: 'false_f_1', chat: FAMILY, t: ago(25), me: false, type: 'chat', text: 'масло 5w30 для патрола не забудь', ack: 0, from: { id: 'x', name: 'Mum' } }],
              [SELF]: [
                { id: 'true_s_1', chat: SELF, t: ago(40), me: true, type: 'chat', text: 'как будет время — разобрать полку в офисе', ack: 3 },
                { id: 'true_s_2', chat: SELF, t: ago(39), me: true, type: 'chat', text: 'завтра продлить страховку машины — важно!', ack: 3 },
              ],
            };
            const chat = (id, name, last, over = {}) => ({ id, name, group: false, phone: id.split('@')[0], unread: 0, t: last.t, archived: false, pinned: false, muted: false, self: false, last, ...over });
            const chats = [
              chat(BOSS, 'Boss', msgs[BOSS][0]),
              chat(OMAR, 'Omar', msgs[OMAR][2]),
              chat(FAMILY, 'Family', msgs[FAMILY][0], { group: true, phone: '' }),
              chat(SELF, 'Я', msgs[SELF][1], { self: true }),
            ];
            window.__asked = [];
            wa.setWaTransport(
              async (path, init) => {
                if (path === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: SELF, phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 4, unread: 0 };
                if (path === 'chats') return { chats, total: 4, unread: 0 };
                if (path === 'messages') return { messages: msgs[init.query?.chat] ?? [] };
                return {};
              },
              () => '',
            );
            const dubai = (days) => new Date(Date.now() + 4 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
            const item = (over) => ({ kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 0.9, prio: 'normal', same: '', ...over });
            ai.setAiTransport(async (path, body) => {
              if (path !== 'todo') throw new Error(`no ai: ${path}`);
              window.__asked.push(body);
              return {
                chats: body.chats.map((c, k) => {
                  const todos =
                    c.name === 'Boss'
                      ? [item({ text: 'Перевести Рустаму 500 AED за запчасти', who: 'Boss', day: dubai(0), prio: 'high' })]
                      : c.name === 'Omar'
                        ? [
                            item({ text: 'Отправить Omar инвойс за Patrol', who: 'Omar' }),
                            // the AI writes the invoice again («bro the invoice??» — it matters now) — the app sees it is the same thing
                            item({ text: 'Скинуть инвойс за Patrol Omar', who: 'Omar', from: 'm3', prio: 'high' }),
                            item({ text: 'Купить масло 5W-30 для Patrol', who: 'Omar', from: 'm3' }),
                          ]
                        : c.kind === 'group'
                          ? [item({ text: 'Купить масло 5W-30 для Patrol', who: 'Mum' })]
                          : [item({ text: 'Разобрать полку в офисе', kind: 'self', prio: 'low' }), item({ text: 'Продлить страховку машины', kind: 'self', from: 'm2', day: dubai(1), prio: 'high' })];
                  return { chat: `c${k + 1}`, todos, done: [], gone: [], moved: [] };
                }),
              };
            });
            claim.setClaimTransport(async () => true);
            await wa.refreshWa();
            await wa.loadChats(true);
            return n;
          },
          { BOSS, OMAR, FAMILY, SELF },
        );
        check(merged === 1, `${tag}: two lines of one thing written before — made one (${merged})`);
        const found = await page.evaluate(async (ids) => (await import(window.__url('services/todoWatch.ts'))).readTodoChats(ids, { now: true }), [BOSS, OMAR, FAMILY, SELF]);
        check(found === 5, `${tag}: five things — the invoice once, the oil once (${found})`);
        const asked = await page.evaluate(() => window.__asked);
        check(asked.length === 1 && asked[0].chats.length === 4, `${tag}: the four chats in one question`);

        await page.goto(BASE + '#/todo/all');
        await page.locator('[data-todo-page]').waitFor({ timeout: 20000 });
        await page.getByText('Перевести Рустаму 500 AED').first().waitFor({ timeout: 10000 });
        await settle(700);
        // v1.108 (the owner's note №112): a row a person or a car in two groups — «Сейчас» by what weighs most, «Подождёт»; what each says —
        // its own words (every row of several unfolded in turn, the page read)
        const words = {};
        for (const g of ['now', 'wait']) {
          const rows = page.locator(`[data-day-group="${g}"] [data-day-row]`);
          words[g] = [];
          for (let i = 0; i < (await rows.count()); i++) {
            const row = rows.nth(i);
            if (await row.locator('[data-day-count]').count()) {
              await row.locator('.title').first().click();
              await settle(350);
              words[g].push(...(await row.locator('[data-day-thing]').allInnerTexts()));
            } else words[g].push(await row.innerText());
          }
        }
        const nowWords = words.now.join('\n');
        const all = [...words.now, ...words.wait].join('\n');
        const count = (re) => (all.match(re) ?? []).length;
        check(/Перевести Рустаму/.test(nowWords) && /инвойс/i.test(nowWords), `${tag}: «Сейчас» — the boss's transfer, the invoice asked twice`);
        check(count(/инвойс за Patrol/gi) === 1, `${tag}: the invoice — once`);
        check(count(/Купить масло 5W-30/g) === 1, `${tag}: the oil from two chats — once`);
        check(count(/Карим/g) === 1, `${tag}: the twins written before — once`);
        check(!/Разобрать полку/.test(nowWords) && /Разобрать полку/.test(words.wait.join('\n')), `${tag}: what is not urgent — under «Подождёт»`);
        check(!/Продлить страховку/.test(nowWords) && /Продлить страховку/.test(words.wait.join('\n')), `${tag}: tomorrow's — under «Подождёт»`);
        await shot('1-list');
        if (!full) {
          await ctx.close();
          continue;
        }

        // the sheet: said twice; how much it matters — to «Не срочно» with «Отменить»
        // (v1.108: a thing held, here a right click — «Изменить»; a tap goes to its message)
        const invoice = page.locator('[data-day-thing], [data-day-row]:not(:has([data-day-count]))').filter({ hasText: 'инвойс' }).first();
        const omar = page.locator('[data-day-row]', { has: page.locator('[data-day-thing]', { hasText: 'инвойс' }) }).first();
        if ((await omar.count()) && !(await omar.getAttribute('data-open'))) await omar.locator('.title').first().click();
        await settle(400);
        await invoice.click({ button: 'right' });
        await page.locator('[role="menuitem"]').filter({ hasText: 'Изменить' }).first().click();
        const sheet = page.locator('[data-todo-sheet]');
        await sheet.waitFor({ timeout: 5000 });
        await settle(500);
        check(/2\sраза/.test(await sheet.locator('[data-todo-open-chat]').innerText()), `${tag}: the sheet — «2 раза»`);
        check((await sheet.locator('[data-todo-prio="high"]').getAttribute('data-active')) === 'true', `${tag}: the sheet — «Важно» chosen`);
        await shot('3-sheet');
        await sheet.locator('[data-todo-prio="low"]').click();
        await sheet.locator('[data-todo-save]').click();
        await page.getByRole('button', { name: 'Отменить' }).first().waitFor({ timeout: 5000 });
        await settle(500);
        const prio = () => page.evaluate(async () => (await (await import(window.__url('db/db.ts'))).db.todos.toArray()).find((x) => /инвойс за Patrol/i.test(x.text) && !x.goneAt)?.prio);
        check((await prio()) === 'low', `${tag}: set «Не срочно»`);
        await page.getByRole('button', { name: 'Отменить' }).first().click();
        await settle(700);
        check((await prio()) === 'high', `${tag}: «Отменить» — important again`);

        // v1.82: «Зам» — the important first among its stories; what can wait is not said
        await page.goto(BASE + '#/todo');
        await page.locator('[data-zam-story]').first().waitFor({ timeout: 10000 });
        await settle(900);
        const order = await page.locator('[data-zam-story]').allInnerTexts();
        check(/инвойс|Перевести Рустаму/.test(order[0]) && order.some((x) => /Перевести Рустаму/.test(x)), `${tag}: «Зам» — an important one first, both said`);
        check(order.length <= 5 && !order.some((x) => /Разобрать полку/.test(x)), `${tag}: «Зам» — five at most, not what can wait (${order.length})`);
        await shot('4-zam');
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} FAILED:\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
