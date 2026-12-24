const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.124 (the owner, 24/12: «напоминания на WhatsApp клиентам… в некоторых операциях, чтобы мог добавить автоматическую отправку»): the
 * customers' reminders in «Автоматизация» — tomorrow's booking, a service, the Mulkiya, «Как машина?» — each «Проверяю» («Зам», as before)
 * or «Авто»; when customers are written to and how many a day. One put on «Авто» is written once, told on the job; what lay there before
 * waits for the person; the pause gives it back to «Зам». Everything is made up; the garage's server is played in the page, nothing
 * reaches WhatsApp.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5181/ node e2e/v1124.cjs
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1124');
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

    // 0. The day: a car gone three days ago and one gone five days ago; a Mulkiya in ten days (made-up people).
    const ids = await page.evaluate(async () => {
      const { db, uid } = await import('/src/db/db.ts');
      const { setClaimTransport } = await import('/src/services/claim.ts');
      const { shiftDay, dubaiDate } = await import('/src/domain/dates.ts');
      setClaimTransport(async () => true);
      const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
      const out = {};
      const one = async (key, name, phone, number, days, vehicle = {}) => {
        const c = uid();
        const v = uid();
        const o = uid();
        await db.customers.add({ id: c, name, phone, docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: ago(400) });
        await db.vehicles.add({ id: v, customerId: c, plate: { emirate: 'DXB', code: 'W', number }, plateSearch: 'W' + number, make: 'Kia', model: 'Sportage', createdAt: ago(400), ...vehicle });
        await db.orders.add({ id: o, number: 7000 + Object.keys(out).length, customerId: c, vehicleId: v, stage: 'closed', outcome: 'completed', complaint: '', docLanguage: 'en', arrivedAt: ago(days + 1), createdAt: ago(days + 1), closedAt: ago(days), updatedAt: ago(days) });
        out[key] = o;
      };
      await one('old', 'Test Old', '+971500000021', '70021', 5.2);
      await one('soon', 'Test Mulkiya', '+971500000022', '70022', 60, { regExpires: shiftDay(dubaiDate(), 10) });
      return out;
    });

    // 1. The settings: the customers' group, nothing of it by itself.
    await go('#/whatsapp/auto');
    const group = () => top().locator('[data-wa-group="remind"]');
    await group().waitFor();
    check((await group().locator('[data-wa-op]').count()) === 4, 'four reminders, a row each');
    check((await group().locator('[data-wa-op][data-mode="ask"]').count()) === 4, 'each — after a look, as before');
    check(await group().locator('[data-wa-auto="chats-place"]').isChecked(), 'the location when asked — with them');
    check((await group().locator('[data-wa-content="remind"]').count()) === 0, 'nothing on «Авто» — no hours to set');
    check(!(await wide()).length, 'nothing wider than the screen', await wide());
    await group().scrollIntoViewIfNeeded();
    await shot('1-first');

    // 2. «Как машина?»: two ways, not three; how many wait; put on «Авто».
    await press(group().locator('[data-wa-op="remind.follow"]'));
    await page.locator('[data-wa-op-sheet="remind.follow"]').waitFor();
    check((await modal().getByText(T.off, { exact: true }).count()) === 0, 'no «Выкл»: it waits in «Зам»');
    check(await until(async () => /: 1/.test(await modal().innerText())), 'how many wait in «Зам» — said', await modal().innerText());
    await shot('2-op-ask');
    await press(modal().getByText(T.self, { exact: true }));
    await page.locator('[data-wa-op-mode="self"]').waitFor();
    const company = modal().locator('[data-wa-auto="self-company"]');
    check((await company.count()) === 1 && !(await company.isChecked()), '«Как машина?» — not to companies, unless switched on');
    check((await modal().locator('[data-wa-sample]').innerText()).includes('Camry'), 'what the customer gets — shown');
    check(!(await wide()).length, 'its sheet fits', await wide());
    await shot('3-op-self');
    await shut();
    const row = await group().locator('.list-row, .mantine-UnstyledButton-root, [role="button"]').filter({ has: page.locator('[data-wa-op="remind.follow"]') }).first().innerText();
    check(row.includes(T.self) && row.includes('10:00') && row.includes('20:00'), 'the row says when customers are written to', row);
    check((await top().locator('[data-wa-self-pause]').count()) === 1, 'the switch that stops it all');
    check((await top().locator('[data-wa-self-time="from"]').count()) === 0, 'no night hours: they are not of customers');
    await shot('4-send');

    // 3. When customers are written to, and how many a day.
    await press(group().locator('[data-wa-content="remind"]'));
    await page.locator('[data-wa-content-sheet="remind"]').waitFor();
    check(!(await wide()).length, 'the hours fit', await wide());
    await shot('5-hours');
    await press(modal().locator('[data-wa-auto="clients-max:5"]'));
    const clients = () => page.evaluate(async () => (await (await import('/src/services/settings.ts')).getSettings()).waAuto?.self?.clients);
    check(await until(async () => (await clients())?.max === 5), 'no more than five a day — kept', await clients());
    await shut();

    // 3a. A booking's eve needs a server that never says «tomorrow» late: this one does not — said so.
    await press(group().locator('[data-wa-op="remind.booking"]'));
    await page.locator('[data-wa-op-sheet="remind.booking"]').waitFor();
    await press(modal().getByText(T.self, { exact: true }));
    check(await until(async () => (await modal().innerText()).includes(L === 'ru' ? 'после обновления сервера' : 'server is updated')), 'a booking on an old server — said it does not work yet');
    await shot('5a-booking');
    await press(modal().getByText(T.ask, { exact: true }));
    await wait(300);
    await shut();

    // 4. One more car, three days after: written by the app; the old one — not.
    const look = () => page.evaluate(async () => (await import('/src/services/remindSelf.ts')).remindNow());
    /** A car gone so many days ago. */
    const fresh = (x) => page.evaluate(async ({ name, phone, number, days }) => {
      const { db, uid } = await import('/src/db/db.ts');
      const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
      const [c, v, o] = [uid(), uid(), uid()];
      await db.customers.add({ id: c, name, phone, docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: ago(400) });
      await db.vehicles.add({ id: v, customerId: c, plate: { emirate: 'DXB', code: 'W', number }, plateSearch: 'W' + number, make: 'Nissan', model: 'Patrol', createdAt: ago(400) });
      await db.orders.add({ id: o, number: Number(number.slice(-3)) + 7000, customerId: c, vehicleId: v, stage: 'closed', outcome: 'completed', complaint: '', docLanguage: 'en', arrivedAt: ago(days + 1), createdAt: ago(days + 1), closedAt: ago(days), updatedAt: ago(days) });
      return o;
    }, x);
    const first = await page.evaluate(async () => {
      const { db, uid } = await import('/src/db/db.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { getSettings } = await import('/src/services/settings.ts');
      const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
      // (any hour: the check runs at night too; on since four days ago)
      const ops = (await getSettings()).waAuto.self.ops;
      await saveWaAuto('self', { clients: { from: 0, to: 0, max: 5 }, ops: { ...ops, 'remind.follow': { ...ops['remind.follow'], since: ago(1.5) } } });
      const [c, v, o] = [uid(), uid(), uid()];
      await db.customers.add({ id: c, name: 'Test Fresh', phone: '+971500000023', docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: ago(400) });
      await db.vehicles.add({ id: v, customerId: c, plate: { emirate: 'DXB', code: 'W', number: '70023' }, plateSearch: 'W70023', make: 'Nissan', model: 'Patrol', createdAt: ago(400) });
      await db.orders.add({ id: o, number: 7010, customerId: c, vehicleId: v, stage: 'closed', outcome: 'completed', complaint: '', docLanguage: 'en', arrivedAt: ago(4), createdAt: ago(4), closedAt: ago(3.05), updatedAt: ago(3.05) });
      return o;
    });
    check((await look()) === 1, 'one goes');
    const all = await out();
    check(all.length === 1 && all[0].title.includes('Test Fresh') && all[0].state === 'queued', 'the fresh one only', all);
    check(all[0] && all[0].after - Date.now() > 13 * 60_000 && all[0].after - Date.now() < 16 * 60_000, 'in a quarter of an hour — time to take it off');
    check((await look()) === 0, 'once');
    check((await page.locator('[data-wa-pending]').count()) === 0, 'nothing asks to be looked at');
    await go('#/whatsapp/auto');
    await top().locator('[data-wa-queue="queued"]').scrollIntoViewIfNeeded();
    check(/Test Fresh/.test(await top().locator('[data-wa-queue="queued"]').innerText()), 'the queue names whom');
    await shot('6-queue');

    await go('#/todo/all');
    await press(page.locator('[data-day-row] [data-day-count]').locator('visible=true').first());
    await wait(500);
    check(await until(async () => (await page.locator('.day-when', { hasText: T.self }).locator('visible=true').count()) === 1), '«Все дела»: this one goes by itself');
    await shot('6-all');
    await go('#/whatsapp/auto');

    // 5. The pause: off the queue, back in «Зам» — not for a look in «Проверить и отправить»; on again — those stay the person's.
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] [data-wa-self-pause], [data-wa-self-pause]').click());
    check(await until(async () => (await out()).length === 0), 'paused — taken off the queue');
    await wait(500);
    check((await page.locator('[data-wa-pending]').count()) === 0, 'and waits in «Зам», not here');
    const zam = () => page.evaluate(async () => {
      const { loadDay } = await import('/src/services/day.ts');
      const { peopleOf, storiesOf } = await import('/src/services/zam.ts');
      const now = new Date().toISOString();
      const day = await loadDay(now);
      return storiesOf(day, await peopleOf(day), now).tasks.filter((x) => x.kind === 'followUp').length;
    });
    check((await zam()) === 2, '«Зам» has them both', await zam());
    await shot('7-paused');
    await page.evaluate(() => document.querySelector('.screen[data-role="top"] [data-wa-self-pause], [data-wa-self-pause]').click());
    await wait(500);
    // (what came due before is the person's — not sent out all at once; what comes due from now on goes)
    check((await look()) === 0 && (await zam()) === 2, 'on again — what lay there stays the person’s', await zam());
    const id = await fresh({ name: 'Test Newer', phone: '+971500000024', number: '70024', days: 3 - 4 / 86_400 });
    await wait(4500);
    check((await look()) === 1, '…and what comes due after goes');
    check((await out())[0]?.title.includes('Test Newer') && (await zam()) === 2, '«Зам» — the two from before', await zam());

    // 5a. «Отложить» on the row of one that is to go: off the queue at once; «Отменить» — it goes after all.
    await go('#/todo/all');
    check(await until(async () => (await out()).length === 1), 'it waits');
    await page.evaluate(async () => {
      const { loadDay } = await import('/src/services/day.ts');
      const { tasksFor } = await import('/src/services/today.ts');
      const { writtenByHand } = await import('/src/services/remindSelf.ts');
      const now = new Date().toISOString();
      const day = await loadDay(now);
      window.__back = writtenByHand(day, tasksFor(day.bundles, day.past, now, [], undefined, [], []).filter((x) => x.kind === 'followUp'));
    });
    check(await until(async () => (await out()).length === 0), 'put off by hand — off the queue');
    await page.evaluate(() => window.__back());
    check((await look()) === 1, '«Отменить» — it goes after all');

    // 6. Gone: told on the job.
    await page.evaluate(async () => {
      const { settleMarks } = await import('/src/services/waSentMarks.ts');
      for (const x of window.__wa.out) x.state = 'sent';
      await settleMarks(window.__wa.out.map((x) => ({ key: x.key, state: 'sent' })));
    });
    const told = () => page.evaluate(async (o) => !!(await (await import('/src/db/db.ts')).db.orders.get(o))?.followedUpAt, id);
    check(await until(told), 'gone — the job knows');
    check((await page.evaluate(async (o) => !!(await (await import('/src/db/db.ts')).db.orders.get(o))?.followedUpAt, ids.old)) === false, 'the old one — still the person’s');
    check((await page.evaluate(async (o) => !!(await (await import('/src/db/db.ts')).db.orders.get(o))?.followedUpAt, first)) === false, 'the one from before the pause — the person’s too');
    await go('#/todo');
    await shot('8-todo');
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
