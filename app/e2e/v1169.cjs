const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.169 — the notes №11–№16: a thing to do in the device's language; the point of a recorded talk copied and sent as words; a message with no
 * answer asked by the other road (one key); every customer's next service; «Как машина?» of «Зам»; what the cash counts' difference is made of.
 *   node e2e/v1169.cjs [base]        ONLY=390|390en|320|desk|road — one of them
 * Shots — test-results/v1169/. Invented data only. No call leaves the page: the AI and WhatsApp are played, every other address is answered here
 * (never the live server of this computer, 127.0.0.1:8787).
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1169');
fs.mkdirSync(OUT, { recursive: true });
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light' },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'en', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const failed = [];

async function launch() {
  for (const how of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

async function context(browser, S) {
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route((u) => u.origin !== new URL(BASE).origin && u.protocol.startsWith('http'), (r) => r.abort());
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  return ctx;
}

const seed = (page) =>
  page.evaluate(async () => {
    const { ensureSeed } = await import('/src/services/seed.ts');
    await ensureSeed();
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { addNote, setHeardText } = await import('/src/services/notes.ts');
    const { addIncome, setOpeningBalances } = await import('/src/services/ledger.ts');
    const { closeCashDay } = await import('/src/services/money.ts');
    const ai = await import('/src/services/ai.ts');
    const wa = await import('/src/services/whatsapp.ts');
    window.__asked = [];
    window.__sent = [];
    const EN = { 'Отправить Omar инвойс за Camry до 18:00': 'Send Omar the invoice for the Camry by 18:00', 'Заменить передние колодки\nПроверить ремень': 'Replace the front pads\nCheck the belt' };
    ai.setAiTransport(async (p, body) => {
      if (p === 'translate') {
        window.__asked.push(body);
        return { text: EN[body.text] ?? 'Translated', from: 'ru' };
      }
      throw new Error('no ai');
    });
    const CHAT = '971500000066@c.us';
    wa.setWaTransport(async (p, init) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0, later: true, outbox: true };
      if (p === 'chats') return { chats: [{ id: CHAT, name: 'Test Mechanic', group: false, phone: '971500000066', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false }], total: 1, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'outbox' && init?.method === 'POST') {
        window.__sent.push(...(init.body.items ?? [init.body]));
        return { ok: true, items: (init.body.items ?? [init.body]).map((x) => ({ key: x.key, state: 'sent', chat: x.chat, at: Date.now() })) };
      }
      if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
      return {};
    });
    await wa.refreshWa();
    await wa.loadChats(true);
    const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
    let n = 0;
    const visit = async (days, name, make, model, title, open) => {
      n++;
      const o = await runAt(ago(days), () => checkIn({ plate: { emirate: 'DXB', code: 'Z', number: String(53000 + n * 7) }, make, model, name, phone: `+97150000${String(1000 + n)}`, docLanguage: 'en', complaint: '', arrivedNow: true }));
      await runAt(ago(days), () => addItem(o.id, { kind: 'labor', block: 'A', titleEn: title, qty: 1, unitPriceFils: 20000 }));
      await db.items.where('orderId').equals(o.id).modify({ approvalState: 'approved' });
      if (!open) await db.orders.update(o.id, { stage: 'closed', outcome: 'completed', closedAt: ago(days - 0.1) });
      return o.id;
    };
    const CARS = [['Toyota', 'Camry'], ['Nissan', 'Patrol'], ['Honda', 'Accord'], ['Kia', 'Sportage']];
    for (let i = 0; i < 4; i++) await visit(5 + i, `Test Client ${i + 1}`, ...CARS[i], 'Front brake pads replacement');
    for (let i = 0; i < 18; i++) await visit(60 + i * 7, `Regular Client ${i + 1}`, ...CARS[i % 4], i % 3 ? 'Engine oil and filter change' : 'AC repair');
    // a company of two cars, nothing due yet: one row of «Дальше», a tap — its cars
    for (const i of [1, 2]) {
      const id = await visit(40 + i, `Fleet ${i}`, 'Toyota', 'Hiace', 'Engine oil and filter change');
      const o = await db.orders.get(id);
      if (i === 1) window.__fleet = o.customerId;
      await db.customers.update(o.customerId, { type: 'company', companyName: 'Test Fleet LLC' });
      await db.orders.update(id, { customerId: window.__fleet });
      await db.vehicles.update(o.vehicleId, { customerId: window.__fleet });
    }
    await visit(190, 'Old Client', 'Mazda', '6', 'Suspension repair');
    const job = await visit(0, 'Client Now', 'Hyundai', 'Elantra', 'Brake pads', true);
    const iso = new Date().toISOString();
    await db.todos.add({ id: 't-ru', text: 'Отправить Omar инвойс за Camry до 18:00', kind: 'ask', prio: 'high', day: iso.slice(0, 10), from: { chat: CHAT, name: 'Omar', msg: 'false_1', t: Date.now() - 60_000, who: 'Omar' }, seenAt: iso, createdAt: iso });
    // the recorded talk, written down: its point and the whole of it
    const b = new Uint8Array(1644);
    const v = new DataView(b.buffer);
    const put = (at, t) => [...t].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
    put(0, 'RIFF'), v.setUint32(4, 1636, true), put(8, 'WAVEfmt '), v.setUint32(16, 16, true), v.setUint16(20, 1, true), v.setUint16(22, 1, true), v.setUint32(24, 8000, true), v.setUint32(28, 8000, true), v.setUint16(32, 1, true), v.setUint16(34, 8, true), put(36, 'data'), v.setUint32(40, 1600, true), b.fill(128, 44);
    const note = await addNote(job, { voice: new Blob([b], { type: 'audio/wav' }), seconds: 42, heard: true });
    await setHeardText(note.id, { at: iso, brief: 'Заменить передние колодки\nПроверить ремень', text: 'Ну короче колодки передние надо, и ремень глянь там, свистит.', from: 'ru' });
    // the cash: counted twice with a difference
    const on = (d) => new Date(Date.now() + 4 * 3600_000 - d * 86_400_000).toISOString().slice(0, 10);
    await runAt(ago(3), async () => (await setOpeningBalances(100000, 0), await addIncome({ date: on(3), category: 'sales', amountFils: 20000, method: 'cash' }), await closeCashDay(118500, 'Change given')));
    await runAt(ago(2), () => closeCashDay(118000, 'Coins'));
    return { job, from: on(4), to: on(0) };
  });

async function screen(browser, S) {
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await context(browser, S);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(1200));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wide = () => page.evaluate(() => [...document.querySelectorAll('.fin-card *, .note-heard *, [data-heard-gist] *, [data-service-next] *, [data-zam-story="after"] *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className).slice(0, 5));
  try {
    await page.goto(BASE + '#/');
    await page.waitForFunction(() => document.querySelector('.screen, .desk-side'), null, { timeout: 60000 });
    const ids = await seed(page);
    const en = S.lang === 'en';

    // №12 — the recorded talk: its point in the device's language, as words
    await go(`#/orders/${ids.job}?tab=notes`);
    const brief = top('[data-note-heard-brief]').first();
    await brief.waitFor();
    await wait(1200);
    check((await brief.innerText()).includes(en ? 'Replace the front pads' : 'Заменить передние колодки'), '№12 the point — in the device’s language', await brief.innerText());
    await shot('12-note');
    await press(top('[data-note-heard-gist]').first());
    const field = page.locator('[data-heard-gist-text]');
    await field.waitFor();
    await wait(700);
    check((await field.inputValue()).startsWith(en ? 'Replace' : 'Заменить'), '№12 the sheet has the point', await field.inputValue());
    await press(page.locator('[data-heard-gist]').getByText(en ? 'Русский' : 'English', { exact: true }));
    await wait(900);
    check((await field.inputValue()).startsWith(en ? 'Заменить' : 'Replace'), '№12 the other language a tap away', await field.inputValue());
    await field.fill('Replace the front pads only');
    await press(page.locator('[data-heard-gist]').getByText(en ? 'English' : 'Русский', { exact: true }));
    await wait(400);
    await press(page.locator('[data-heard-gist]').getByText(en ? 'Русский' : 'English', { exact: true }));
    await wait(400);
    check((await field.inputValue()) === 'Replace the front pads only', '№12 what was put right stays through the switch', await field.inputValue());
    await shot('12-sheet');
    check(!(await wide()).length, '№12 nothing spills', await wide());
    const small = await page.locator('[data-heard-gist] button').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 36));
    check(S.desk || !small.length, '№12 buttons fit a finger', small);
    await press(page.locator('[data-heard-gist-send]'));
    const who = page.getByText('Test Mechanic').last();
    await who.waitFor();
    await wait(500);
    await press(who);
    await wait(700);
    const ok = page.getByRole('button', { name: en ? /^Forward/ : /^Переслать/ }).last();
    if (await ok.isVisible().catch(() => false)) await press(ok);
    await page.waitForFunction(() => window.__sent.length, null, { timeout: 10000 }).catch(() => 0);
    const sent = await page.evaluate(() => window.__sent);
    check(sent.length === 1 && JSON.stringify(sent[0].parts) === JSON.stringify([{ text: 'Replace the front pads only' }]), '№12 sent: the words only, no recording', sent);
    await wait(900);
    await press(top('[data-note-heard-gist]').first());
    await field.waitFor();
    await wait(600);
    await press(page.locator('[data-heard-gist-copy]'));
    await wait(600);
    check((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '').startsWith(en ? 'Replace the front pads\nCheck' : 'Заменить передние колодки\nПроверить'), '№12 copied — the point');
    check((await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.notes.toArray())[0].heardText.brief)).startsWith('Заменить'), '№12 the note itself is not changed');

    // №11, №15 — «Зам»
    await go('#/todo/all');
    await wait(2500);
    const all = await page.locator('body').innerText();
    check(en ? all.includes('Send Omar the invoice for the Camry') && !all.includes('Отправить Omar') : all.includes('Отправить Omar инвойс'), '№11 the thing to do — in the device’s language');
    await shot('11-list');
    await go('#/todo');
    await wait(1500);
    const pages = page.locator('[data-zam-story="after"]');
    check((await pages.count()) > 0, '№15 «Зам» has «Как машина?»', await page.locator('[data-zam-story]').evaluateAll((l) => l.map((e) => e.dataset.zamStory)));
    if (await pages.count()) {
      await pages.first().scrollIntoViewIfNeeded();
      await wait(1200);
      const rows = await pages.first().locator('[data-zam-row="followUp"]').count();
      check(rows >= 3, '№15 the cars that left — each a row', rows);
      check(!(await wide()).length, '№15 nothing spills', await wide());
      await shot('15-after');
    }

    // №14 — every customer's next service
    await go('#/service');
    await top('[data-service-next]').waitFor();
    await wait(600);
    const next = await top('[data-service-next] .list-row').count();
    check(next >= 15, '№14 the next services of many customers', next);
    await shot('14-service');
    await top('[data-service-next]').scrollIntoViewIfNeeded();
    await wait(400);
    await shot('14-next');
    check(!(await wide()).length, '№14 nothing spills', await wide());

    const more = top('[data-service-next] .list-row').filter({ hasText: en ? /^\d+\smore/ : /^Ещё/ });
    if (await more.count()) await press(more);
    await wait(400);
    const fleet = top('[data-service-next] .list-row').filter({ hasText: 'Test Fleet LLC' });
    await fleet.scrollIntoViewIfNeeded();
    await press(fleet);
    await wait(1200);
    check((await top('[data-service-customer] .list-row').count()) === 2, '№14 a company’s row opens its two cars', await page.evaluate(() => location.hash));
    await shot('14-fleet');

    // №16 — the cash card (a PC's: on a phone the same sum is a line that opens the days)
    if (S.desk) {
      await go(`#/money/tracker?p=custom&from=${ids.from}&to=${ids.to}`);
      await top('[data-fin-cash-from]').waitFor();
      await wait(600);
      await top('[data-fin-cash-card]').scrollIntoViewIfNeeded();
      await shot('16-closed');
      await press(top('[data-fin-cash-from]'));
      await wait(700);
      const fixes = await top('[data-fin-cash-fix]').evaluateAll((l) => l.map((e) => +e.dataset.finCashFix));
      check(JSON.stringify(fixes) === '[-1500,-500]', '№16 each count with its difference', fixes);
      check(/Change given/.test(await top('[data-fin-cash-card]').innerText()), '№16 the reason is there');
      check(!(await wide()).length, '№16 nothing spills', await wide());
      await shot('16-open');
      await press(top('[data-fin-cash-fix]').last());
      await wait(900);
      await shot('16-op');
      check((await page.locator('.mantine-Modal-content:visible, .mantine-Drawer-content:visible').count()) > 0, '№16 a row opens the count');
    }
  } catch (e) {
    check(false, `stopped: ${e.message.split('\n')[0]}`);
    await shot('stopped').catch(() => 0);
  }
  check(!errors.length, 'no errors in the console', errors.slice(0, 4));
  await ctx.close();
  console.log(say.join('\n'));
}

/** №13: this computer's server holds the send without a word — the tunnel gives the answer, by the same key. */
async function road(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en' });
  const page = await ctx.newPage();
  const sends = [];
  const READY = { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us' }, platform: '', web: '', error: '', chats: 1, unread: 0 };
  const CHAT = '971500000066@c.us';
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
  await ctx.route((u) => u.origin !== new URL(BASE).origin && u.protocol.startsWith('http'), async (r) => {
    const q = r.request();
    const near = q.url().startsWith('http://127.0.0.1:8787');
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (q.url().includes('/api/wa/send')) {
      sends.push({ near, t: Date.now(), key: q.postDataJSON().key });
      if (near) return; // no word ever
      return r.fulfill({ status: 200, headers: cors, json: { ok: true, msg: { id: 'true_x_1', chat: CHAT, me: true, t: Date.now(), type: 'chat', text: 'On my way', ack: 1 } } });
    }
    if (q.url().includes('/api/wa/status')) return r.fulfill({ status: 200, headers: cors, json: READY });
    return r.fulfill({ status: 404, headers: cors, json: {} });
  });
  await page.goto(BASE + '#/');
  await page.waitForFunction(() => document.querySelector('.screen, .desk-side'), null, { timeout: 60000 });
  const took = await page.evaluate(async (chat) => {
    const { setSyncConfig } = await import('/src/services/sync/config.ts');
    const { setNear } = await import('/src/services/sync/route.ts');
    const wa = await import('/src/services/whatsapp.ts');
    setSyncConfig({ url: 'https://garage.example', token: 't', deviceId: 'd', deviceName: 'PC', pairedAt: '2027-01-01T00:00:00Z' });
    setNear({ token: 't', ok: true, at: Date.now(), again: 0 });
    await wa.refreshWa();
    const at = Date.now();
    const m = await wa.sendWaText(chat, 'On my way', undefined, { queue: true }).catch((e) => ({ id: String(e) }));
    return { ms: Date.now() - at, id: m.id };
  }, CHAT);
  const good = took.id === 'true_x_1' && took.ms > 5500 && took.ms < 12000 && sends.length === 2 && sends[0].near && !sends[1].near && sends[0].key === sends[1].key;
  console.log(`${good ? '✓' : '✗'} [road] №13 no word from this computer's server — the tunnel's answer, one key`, good ? `${took.ms} ms` : JSON.stringify({ took, sends }));
  if (!good) failed.push('road');
  await ctx.close();
}

(async () => {
  const browser = await launch();
  // two at a time
  const jobs = SCREENS.map((S) => () => screen(browser, S));
  if (!process.env.ONLY || process.env.ONLY === 'road') jobs.push(() => road(browser));
  await Promise.all([0, 1].map(async () => { while (jobs.length) await jobs.shift()(); }));
  await browser.close();
  console.log(failed.length ? `FAILED ${failed.length}` : 'OK');
  process.exit(failed.length ? 1 : 0);
})();
