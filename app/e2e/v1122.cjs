const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.122 (the owner, 24/12: «добавить автоматическую отправку… хорошая детальная настройка, которую я сам могу отрегулировать»): each
 * operation goes to WhatsApp by itself, after a look, or not at all — as it is set in «Автоматизация». An expense set to «Авто» is on its
 * way by itself (its time, «Отправить сейчас» in its sheet, the queue); the pause brings it back for a look; «Отправить и дальше — авто» on a card of
 * «Проверить и отправить». Everything is made up; the garage's server is played in the page, nothing reaches WhatsApp.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ node e2e/v1122.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1122');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const T = L === 'ru' ? { self: 'Авто', ask: 'Проверяю', off: 'Выкл' } : { self: 'Auto', ask: 'I check', off: 'Off' };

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
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const top = () => (desk ? page.locator('body') : page.locator('.screen[data-role="top"]'));
  const shot = async (name) => {
    await wait(450);
    await page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  };
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(150);
    }
    return false;
  };
  const go = async (hash) => {
    await page.goto(BASE + hash);
    await wait(900);
  };
  const out = () => page.evaluate(() => window.__wa.out.map((x) => ({ key: x.key, state: x.state, after: x.after, title: x.title, text: x.parts.map((p) => p.text ?? p.caption ?? '').join('\n') })));
  const wide = () => page.evaluate(() => [...document.querySelectorAll('.wa-auto *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().left < innerWidth && e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.className}`.slice(0, 60)).slice(0, 5));
  const modal = () => page.locator('.mantine-Modal-content').last();
  const shut = async () => {
    await page.keyboard.press('Escape');
    await until(async () => !(await page.locator('.mantine-Modal-content').count()));
    await wait(200);
  };
  try {
    await go('#/');
    await page.evaluate(async () => {
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { SyncError } = await import('/src/services/sync/api.ts');
      await ensureSeed();
      const chat = (id, name, phone, group = false) => ({ id, name, group, phone, unread: 0, t: Date.now() - 3600_000, archived: false, pinned: false, muted: false, self: false, last: null });
      const chats = [chat('120363000000000001@g.us', 'Garage team', '', true), chat('120363000000000002@g.us', 'Car wash', '', true), chat('55500000000001@lid', 'Test Owner', '971500000009')];
      const world = { out: [] };
      window.__wa = world;
      const face = (x) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title });
      const find = (key) => world.out.find((o) => o.key === key);
      setWaTransport(async (p, init) => {
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: chats.length, unread: 0, later: true, turns: true, placeAsk: true };
        if (p === 'chats') return { chats, total: chats.length, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'outbox' && init.method === 'POST') {
          for (const x of init.body.items) if (!find(x.key)) world.out.push({ ...x, state: x.after ? 'queued' : 'sent', at: Date.now() });
          return { items: init.body.items.map((x) => face(find(x.key))) };
        }
        if (p === 'outbox') {
          const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
          return { items: keys.length ? keys.map((k) => (find(k) ? face(find(k)) : { key: k, state: 'none' })) : world.out.map(face) };
        }
        const x = find(init.body?.key);
        if (!x) throw new SyncError(404, 'no such item');
        if (p === 'outbox-drop') {
          world.out = world.out.filter((o) => o !== x);
          return { item: { key: x.key, state: 'dropped' } };
        }
        if (p === 'outbox-update') {
          Object.assign(x, { after: init.body.patch.after || undefined, state: init.body.patch.after ? 'queued' : 'sent' });
          return { item: face(x) };
        }
        throw new SyncError(404, 'not found');
      });
      await refreshWa();
    });

    // 1. The settings: nothing goes by itself, nobody is picked.
    await go('#/whatsapp/auto');
    await top().locator('[data-wa-op="boss.expense"]').waitFor();
    check((await page.locator('[data-wa-self-pause]').count()) === 0, 'nothing is on «Авто» — no switch for it');
    // v1.120's own switch — the garage's location to who asks — stands among what is sent
    check(await top().locator('[data-wa-auto="chats-place"]').isChecked(), 'the location when asked — with what is sent, on');
    check((await page.locator('[data-wa-op][data-mode="self"]').count()) === 0, 'every operation as before');
    check(!(await wide()).length, 'nothing wider than the screen', await wide());
    await shot('1-first');

    // 2. No chat yet: a tap on «Расходы» picks it, then its own sheet.
    await press(top().locator('[data-wa-op="boss.expense"]'));
    await press(page.locator('[data-chat-pick="55500000000001@lid"]'));
    await page.locator('[data-wa-op-sheet="boss.expense"]').waitFor();
    await shot('2-op-ask');
    await press(modal().getByText(T.self, { exact: true }));
    await page.locator('[data-wa-op-mode="self"]').waitFor();
    await press(modal().locator('[data-wa-auto="self-wait:5"]'));
    await press(modal().locator('[data-wa-auto="self-over:100000"]'));
    await until(async () => (await modal().locator('[data-wa-auto="self-over:100000"][aria-pressed="true"]').count()) === 1);
    check((await modal().locator('[data-wa-sample]').innerText()).includes('480.00'), 'what he gets — shown');
    check(!(await wide()).length, 'the operation’s sheet fits', await wide());
    await shot('3-op-self');
    await shut();
    const row = await top().locator('.list-row, .mantine-UnstyledButton-root, [role="button"]').filter({ has: page.locator('[data-wa-op="boss.expense"]') }).first().innerText();
    check(row.includes(T.self) && row.includes('5') && row.includes('1,000'), 'the row says how it goes', row);
    check((await page.locator('[data-wa-op][data-mode="self"]').count()) === 1, 'that operation alone');
    check((await top().locator('[data-wa-self-pause]').count()) === 1, 'the switch that stops it — there now');
    await shot('4-send');

    // 3. What is in the message; the other pages.
    await press(top().locator('[data-wa-content="boss"]'));
    await page.locator('[data-wa-content-sheet="boss"]').waitFor();
    check((await modal().locator('[data-wa-auto="boss-pdf"]').count()) === 1, 'the PDF, the receipt, the language — in one sheet');
    await shot('5-content');
    await shut();
    for (const tab of ['read', 'suppliers']) {
      await press(top().locator(`[data-tab="${tab}"]`));
      await wait(300);
      check(!(await wide()).length, `«${tab}» fits`, await wide());
      await shot(`6-${tab}`);
    }
    await press(top().locator('[data-tab="send"]'));

    // 3a. The quiet hours, typed by digits: kept as typed (each digit was written at once, and 23:30 became 15:00).
    const from = top().locator('[data-wa-self-time="from"]');
    if (desk) {
      await from.click({ position: { x: 14, y: 18 } });
      await page.keyboard.type('1130PM', { delay: 90 });
      await page.keyboard.press('Enter');
    } else {
      await from.fill('23:30');
      await from.blur();
    }
    const quiet = () => page.evaluate(async () => (await (await import('/src/services/settings.ts')).getSettings()).waAuto?.self?.from);
    check(await until(async () => (await quiet()) === 23 * 60 + 30), 'the quiet hours as typed', await quiet());
    check((await from.inputValue()) === '23:30', 'and shown so', await from.inputValue());

    // 3b. The wash: its chat, then its own sheet — with the words that make it (not in «Что в сообщении»).
    await press(top().locator('[data-wa-op="wash.on"]'));
    await press(page.locator('[data-chat-pick="120363000000000002@g.us"]'));
    await page.locator('[data-wa-op-sheet="wash.on"]').waitFor();
    check((await modal().locator('[data-wa-auto="wash-words"]').count()) === 1, 'when the wash is written to — in its own sheet');
    check(!(await wide()).length, 'the wash’s sheet fits', await wide());
    await shot('6-wash');
    await shut();

    // 4. An expense: on its way by itself; the queue and its own sheet say when.
    const id = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      await saveWaAuto('self', { from: 0, to: 0 });
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      return (await addExpense({ date: dubaiDate(), categoryId: parts, amountFils: 48000, vatFils: 0, vendor: 'Test Spares Shop', method: 'cash', overLimitComment: 'ok' })).id;
    });
    check(await until(async () => (await out()).length === 1), 'it is on its way without a tap');
    const first = (await out())[0];
    check(first.state === 'queued' && first.after - Date.now() > 4 * 60_000 && first.after - Date.now() < 6 * 60_000, 'in five minutes, as set', first);
    check((await page.locator('[data-wa-pending]').count()) === 0, 'nothing asks to be looked at');
    await go('#/whatsapp/auto');
    await top().locator('[data-wa-queue="queued"]').scrollIntoViewIfNeeded();
    check(/480/.test(await top().locator('[data-wa-queue="queued"]').innerText()), 'the queue names it');
    await shot('7-queue');

    // 5. Its own sheet in the money: when it goes; «Отправить сейчас» — that same message.
    await go('#/money?tab=book');
    const line = page.getByText('Test Spares Shop').locator('visible=true').first(); // (a screen under it has the same words)
    await until(async () => (await line.count()) > 0);
    if (await line.count()) {
      await press(line);
      const btn = page.locator('[data-boss-send]');
      if (await until(async () => (await btn.count()) > 0)) {
        await btn.scrollIntoViewIfNeeded();
        check((await btn.getAttribute('data-boss-send')) === 'goes', 'its sheet: on its way');
        await shot('8-expense');
        await press(btn);
        check(await until(async () => (await out()).every((x) => x.state === 'sent')), 'sent now');
        check((await out()).length === 1, 'one message, not two');
        await page.evaluate(async () => {
          const { settleMarks } = await import('/src/services/waSentMarks.ts');
          await settleMarks(window.__wa.out.map((x) => ({ key: x.key, state: 'sent' })));
        });
        check(await until(async () => (await btn.getAttribute('data-boss-send')) === 'told'), 'and it says it went');
        await shot('9-told');
      } else check(false, 'the expense’s sheet has «Отправить владельцу»');
      await shut();
    } else check(false, 'the expense is on the list');

    // 6. The pause: what waits comes back for a look; on again.
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const parts = (await db.expenseCategories.where('code').equals('parts').first()).id;
      await addExpense({ date: dubaiDate(), categoryId: parts, amountFils: 9900, vatFils: 0, vendor: 'Second Test Shop', method: 'cash', overLimitComment: 'ok' });
    });
    await until(async () => (await out()).length === 2);
    await go('#/whatsapp/auto');
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] [data-wa-self-pause], [data-wa-self-pause]').click());
    check(await until(async () => (await out()).length === 1 && (await page.locator('[data-wa-pending]').count()) === 1), 'paused — it waits for a look');
    await shot('10-paused');
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] [data-wa-self-pause], [data-wa-self-pause]').click());
    await wait(400);

    // 7. «Отправить и дальше — авто» on a card of a payment that waits for a look.
    await page.evaluate(async (expense) => {
      const { resetWaAsks } = await import('/src/services/waConfirm.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addPayment } = await import('/src/services/money.ts');
      resetWaAsks();
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '90417' }, make: 'Toyota', model: 'Camry', year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name: 'Test Customer', phone: '050 1191120' });
      await addPayment(o.id, { kind: 'deposit', method: 'cash', amountFils: 30000 });
      return expense;
    }, id);
    check(await until(async () => (await page.locator('[data-wa-pending]').count()) === 1), 'a payment (not on «Авто») — for a look');
    await press(page.locator('[data-wa-pending]'));
    await page.locator('[data-wa-ask-self]').waitFor();
    await shot('11-review');
    await press(page.locator('[data-wa-ask-self]'));
    check(await until(async () => (await out()).some((x) => x.key.startsWith('boss:payment') && x.state === 'sent')), 'this one went');
    check(await until(async () => (await page.locator('[data-wa-op="boss.payment"][data-mode="self"]').count()) === 1), 'the next ones — by themselves');
    await shot('12-made-self');
  } catch (e) {
    errors.push(String(e?.stack ?? e).slice(0, 700));
    await page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-failed.png` }).catch(() => undefined);
  }
  await browser.close();
  if (errors.length) {
    console.log(`\nERRORS ${errors.length}\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('\nALL OK');
})();
