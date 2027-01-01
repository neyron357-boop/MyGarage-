const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
/*
 * The garage's WhatsApp in the app (v0.78), with the garage's server played in the page (services/whatsapp
 * `setWaTransport`): no server, no WhatsApp and nobody's chats are touched — every name, number and message here is made
 * up. A phone: what stands in the way → linking by a code → the chats (whose chat, tabs, a search) → a chat (a text
 * sent, a file sent, a message coming in, an answer) → a chat's card → a new chat → the customer's chat from a job →
 * an estimate sent from the app with its PDF. A PC: the chats and the chat side by side, a message's menu.
 * Screenshots (light and dark) go to test-results/whatsapp.
 *
 * Usage: start the dev server afresh (npm run dev -- --port 5173), then: node e2e/whatsapp.cjs [outDir]
 */
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'whatsapp');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
fs.mkdirSync(OUT, { recursive: true });

async function launchBrowser() {
  const forced = process.env.E2E_BROWSER;
  const channels = forced ? [forced] : ['chromium', 'chrome', 'msedge'];
  for (const channel of channels) {
    try {
      return await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), args: ['--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    } catch {
      // try the next one
    }
  }
  throw new Error('no browser: run "npx playwright install chromium" or install Google Chrome / Microsoft Edge');
}

/** In the page: the server's part. `phase` — where WhatsApp stands when the page first asks. */
async function playServer(page, phase) {
  await page.evaluate(async (phase) => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { waDigits } = await import('/src/domain/whatsapp.ts');
    // A picture drawn here: its bytes are «the file», a small copy of it «the preview WhatsApp sends».
    const draw = (w, h, label, hue) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, `hsl(${hue} 60% 46%)`);
      grad.addColorStop(1, `hsl(${hue + 40} 70% 28%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.92)';
      g.font = `bold ${Math.round(h / 7)}px system-ui`;
      g.fillText(label, w * 0.08, h * 0.56);
      return c;
    };
    const dataUrl = (c, q = 0.8) => c.toDataURL('image/jpeg', q);
    const photo = draw(960, 720, 'BRAKE PADS', 205);
    const small = draw(48, 36, '', 205);
    const files = { photo1: dataUrl(photo), };
    const avatars = {};

    // (The demo's people come in no order: the same ones each run — by name; a customer who is written to on WhatsApp.)
    const customers = (await db.customers.toArray()).filter((c) => waDigits(c.whatsapp || c.phone) && c.preferredChannel !== 'telegram').sort((a, b) => a.name.localeCompare(b.name));
    const suppliers = (await db.suppliers.toArray()).filter((s) => waDigits(s.phone)).sort((a, b) => a.name.localeCompare(b.name));
    const cust = customers[0];
    const cust2 = customers[1];
    const sup = suppliers[0];
    const ME = '971500000001';
    const now = Date.now();
    const min = 60_000;
    // WhatsApp keeps a person's chat under an id that hides the number (@lid): the server finds the number.
    const lid = (n) => `5551234567${String(n).padStart(4, '0')}@lid`;
    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const A = lid(1);
    const B = lid(2);
    const S = lid(3);
    const U = lid(4);
    const G = '120363000000000001@g.us';
    const SELF = lid(9);
    avatars[A] = dataUrl(draw(96, 96, 'A', 20));
    avatars[G] = dataUrl(draw(96, 96, 'MG', 150));
    let n = 0;
    const msg = (chatId, over) => ({ id: `${over.me ? 'true' : 'false'}_${chatId}_M${++n}`, chat: chatId, t: now - 30 * min, me: false, type: 'chat', text: '', ack: 0, ...over });
    const messages = {
      [A]: [
        msg(A, { t: now - 26 * 60 * min, me: true, text: '*Toyota Camry 2019*\nBrake pads front — 450 AED\nOil service — 280 AED\n\nTotal: 730 AED (VAT included)', ack: 3 }),
        msg(A, { t: now - 26 * 60 * min + 2 * min, me: true, type: 'document', text: '', ack: 3, file: { mime: 'application/pdf', name: 'QUO-2026-351.pdf', size: 84_200, here: true } }),
        msg(A, { t: now - 25 * 60 * min, text: 'Ok, how long will it take?' }),
        msg(A, { t: now - 25 * 60 * min + min, me: true, text: 'Ready tomorrow by 5 pm', ack: 3 }),
        msg(A, { t: now - 50 * min, type: 'image', text: 'This noise is from here, under the front left wheel when braking slowly', file: { mime: 'image/jpeg', size: 182_000, w: 960, h: 720, thumb: dataUrl(small, 0.5).split(',')[1], here: true }, fileKey: 'photo1' }),
        msg(A, { t: now - 48 * min, type: 'ptt', file: { mime: 'audio/ogg', sec: 14, here: true } }),
        msg(A, { t: now - 20 * min, text: 'Yes, do the brakes. Skip the oil for now', quote: { id: 'q1', type: 'chat', text: 'Brake pads front — 450 AED', me: true } }),
        msg(A, { t: now - 19 * min, me: true, text: 'Done. See https://maps.app.goo.gl/garage for the location.', ack: 2 }),
      ],
      [S]: [
        msg(S, { t: now - 3 * 60 * min, me: true, text: '*Toyota Camry 2019*\nVIN: 4T1B11HK5KU123456\n1. BRAKE PADS FRONT (04465-33471)\n\nPrice and availability, please: original / aftermarket?', ack: 3 }),
        msg(S, { t: now - 170 * min, text: 'Original 380, aftermarket 210. Available today' }),
      ],
      [G]: [
        msg(G, { t: now - 90 * min, text: 'Camry is on the lift', from: { id: '971559990000@c.us', name: 'Rashid', phone: '971559990000' } }),
        msg(G, { t: now - 85 * min, text: 'Pads are worn to metal', from: { id: '971559990000@c.us', name: 'Rashid', phone: '971559990000' } }),
        msg(G, { t: now - 80 * min, me: true, text: 'Ok, asking the customer', ack: 3 }),
        msg(G, { t: now - 70 * min, type: 'location', text: 'Al Quoz Industrial 3', place: { lat: 25.13, lng: 55.23 }, from: { id: '971551112233@c.us', name: 'Imran', phone: '971551112233' } }),
      ],
      [U]: [msg(U, { t: now - 5 * min, text: 'Hello, do you repair gearboxes?' }), msg(U, { t: now - 4 * min, type: 'vcard', card: { name: 'Gearbox shop', phone: '971507770000' } })],
      [B]: [msg(B, { t: now - 2 * 24 * 60 * min, me: true, text: 'Your car is ready', ack: 3 }), msg(B, { t: now - 2 * 24 * 60 * min + 5 * min, type: 'revoked' })],
      [SELF]: [msg(SELF, { t: now - 6 * 60 * min, me: true, text: 'Buy paper for the printer', ack: 3 })],
    };
    for (const list of Object.values(messages)) for (const m of list) if (m.fileKey) files[m.id] = files[m.fileKey];
    const lastOf = (id) => {
      const m = messages[id].at(-1);
      return { id: m.id, t: m.t, me: m.me, type: m.type, text: m.text, ack: m.ack, name: m.file?.name, sec: m.file?.sec, from: m.from?.name };
    };
    const chats = [
      chat(A, cust?.name || 'Customer', waDigits(cust?.whatsapp || cust?.phone), { unread: 2, pinned: true }),
      chat(U, '+971 52 444 0000', '971524440000', { unread: 1 }),
      chat(G, 'Garage team', '', { group: true }),
      chat(S, 'Parts seller', waDigits(sup?.phone)),
      chat(SELF, 'You', ME, { self: true }),
      chat(B, 'B wa', waDigits(cust2?.whatsapp || cust2?.phone)),
      chat(lid(7), 'Old muted chat', '971509090909', { muted: true, unread: 5, t: now - 9 * 24 * 60 * min }),
      chat(lid(8), 'Archived one', '971508080808', { archived: true, t: now - 30 * 24 * 60 * min }),
    ].map((c) => (messages[c.id] ? { ...c, t: messages[c.id].at(-1).t, last: lastOf(c.id) } : c));

    const state = { phase, linked: phase === 'ready', qr: '', qrAt: 0, code: '', loading: 0, me: phase === 'ready' ? { id: `${ME}@c.us`, phone: ME, name: 'Garage' } : null, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: chats.length, unread: 3 };
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: state.phase !== 'off', ...state });
    const world = { state, chats, messages, asked: [], files, fail: null };
    window.__wa = world;
    const { SyncError } = await import('/src/services/sync/api.ts');
    const err = (status, message) => new SyncError(status, message);
    setWaTransport(
      async (path, init) => {
        world.asked.push({ path, method: init.method ?? 'GET', body: init.body, query: init.query, file: init.file ? { type: init.file.type, size: init.file.size } : undefined });
        await new Promise((r) => setTimeout(r, 120));
        if (world.offline) throw err(0, 'offline');
        if (world.fail) throw err(world.fail, 'failed');
        if (path === 'status') return status();
        if (path === 'link') {
          Object.assign(state, { phase: 'qr', qr: dataUrl(draw(360, 360, 'QR', 0)), qrAt: Date.now() });
          return status();
        }
        if (path === 'code') {
          state.code = 'ABCD1234';
          return status();
        }
        if (path === 'logout') {
          Object.assign(state, { phase: 'off', linked: false, me: null, qr: '', code: '' });
          return status();
        }
        if (path === 'restart') return status();
        if (path === 'chats') return { chats: world.chats, total: world.chats.length, unread: 3 };
        // A copy, as the server's JSON is: the page's lists are never the same arrays as the played server's.
        if (path === 'messages') return { messages: [...(world.messages[init.query.chat] ?? [])], more: false };
        if (path === 'seen') {
          world.chats = world.chats.map((c) => (c.id === init.body.chat ? { ...c, unread: 0 } : c));
          return { ok: true, unread: 0 };
        }
        if (path === 'number') {
          const known = world.chats.find((c) => !c.group && c.phone === init.query.phone);
          return { ok: init.query.phone !== '971500009999', chat: known?.id ?? `${init.query.phone}@c.us` };
        }
        if (path === 'forward') return { ok: true };
        // v1.57.1: the messages' words searched; a chat's own menu (pin, mute, archive).
        if (path === 'search') {
          const q = String(init.query.q).toLowerCase();
          const pool = init.query.chat ? (world.messages[init.query.chat] ?? []) : Object.values(world.messages).flat();
          return { messages: pool.filter((m) => (m.text || '').toLowerCase().includes(q)).sort((a, b) => b.t - a.t).slice(0, 30) };
        }
        // v1.58.1: a chat's photos, documents and links; whether the other side types.
        if (path === 'chat-media') {
          const list = (world.messages[init.query.chat] ?? []).filter((m) => ['image', 'video', 'document'].includes(m.type) || (m.type === 'chat' && /https?:\/\//.test(m.text)));
          return { messages: [...list].sort((a, b) => b.t - a.t) };
        }
        if (path === 'presence') return world.presence?.[init.query.chat] ?? { online: false, typing: null };
        if (path === 'chat-op') {
          const { chat: id, op } = init.body;
          const c = world.chats.find((x) => x.id === id);
          if (!c) return { ok: false, why: 'chat' };
          if (op === 'pin') c.pinned = true;
          if (op === 'unpin') c.pinned = false;
          if (op === 'mute') c.muted = true;
          if (op === 'unmute') c.muted = false;
          if (op === 'archive') c.archived = true;
          if (op === 'unarchive') c.archived = false;
          return { ok: true, pinned: c.pinned, archived: c.archived, muted: c.muted };
        }
        if (path === 'outbox') return { ok: true, items: init.method === 'POST' ? init.body.items.map((x) => ({ key: x.key, state: 'sent', at: Date.now(), title: x.title })) : [], queued: 0, failed: 0, sent: 0 };
        if (path === 'delete') return { ok: true, msg: null };
        // v1.58.2: a reaction, an edit of ours, «удалить у себя»; a group's people.
        if (path === 'react' || path === 'delete-me') return { ok: true };
        if (path === 'edit') return { ok: true };
        // v1.93: the manager's frequent phrases (made up) — the same in every folder here.
        if (path === 'phrases') {
          const list = [{ text: 'Ok, will check and call you back', n: 9, chats: 5, t: Date.now(), after: ['ready'], score: 20 }, { text: 'Send me the car photo please', n: 4, chats: 3, t: Date.now(), after: ['price'], score: 10 }];
          return { folders: { customers: list, suppliers: list, personal: list, work: list }, at: Date.now() };
        }
        // v1.93: who reacted — ours and one more (made up).
        if (path === 'reactors') return { people: [{ id: 'me@c.us', name: '', phone: '', e: '👍', t: Date.now(), me: true }, { id: '971501112233@c.us', name: 'Rashid', phone: '971501112233', e: '👍', t: Date.now() - 60000, me: false }] };
        if (path === 'participants') return { people: [{ id: '971501112233@c.us', name: 'Rashid' }, { id: '971504445566@c.us', name: 'Omar' }] };
        if (path === 'send' || path === 'file') {
          const chatId = path === 'send' ? init.body.chat : init.query.chat;
          const type = path === 'send' ? 'chat' : init.query.voice ? 'ptt' : init.query.doc ? 'document' : /^image/.test(init.file.type) ? 'image' : 'document';
          const sent = msg(chatId, { me: true, t: Date.now(), type, text: path === 'send' ? init.body.text : (init.query.caption ?? ''), ack: 1, file: path === 'file' ? { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } : undefined });
          if (path === 'file' && type === 'image') files[sent.id] = URL.createObjectURL(init.file);
          (world.messages[chatId] ??= []).push(sent);
          return { ok: true, msg: sent };
        }
        throw err(404, 'not found');
      },
      (kind, id) => (kind === 'media' ? (files[id] ?? '') : (avatars[id] ?? '')),
    );
  }, phase);
}

/** What the server says on its stream. */
const say = (page, event) => page.evaluate(async (ev) => (await import('/src/services/whatsapp.ts')).waSaid(ev), event);

let current = null;
(async () => {
  const browser = await launchBrowser();
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push('console: ' + m.text().slice(0, 300)));
  };
  const check = (ok, what) => {
    if (!ok) throw new Error(`whatsapp e2e: ${what}`);
    console.log('ok', what);
  };

  /* ---------------- A phone ---------------- */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false, locale: 'ru-RU', permissions: ['microphone'] });
  await ctx.addInitScript(() => localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0'));
  const page = await ctx.newPage();
  current = page;
  watch(page);
  const settle = (ms = 700) => page.waitForTimeout(ms);
  const top = () => page.locator('.screen[data-role="top"]');
  // v0.90 (#71): the customer's chat from a job — only its «＋» → «Чат», and it opens in «WhatsApp».
  const jobChat = async (id) => {
    await go(`#/orders/${id}`, 1200);
    // (v1.108: a tap on it adds a line; held — a right click here — what goes to whom, and the chat)
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-job][data-quick="whatsapp"]').waitFor();
    await page.locator('.quick-item[data-job][data-quick="whatsapp"]').click();
    await page.waitForURL(/#\/whatsapp\/chat\//, { timeout: 15000 });
    await top().locator('[data-wa-list]').waitFor();
  };
  const shot = async (name) => {
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.finished.catch(() => undefined)))).catch(() => undefined);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log('shot', name);
  };
  const go = async (hash, ms) => {
    await page.goto(BASE + hash);
    await settle(ms);
  };

  await go('#/');
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await page.evaluate(async () => {
    // The garage's own number, as the settings have it: the code is asked for it.
    const { db } = await import('/src/db/db.ts');
    await db.settings.update('main', { phone: '+971500000001' });
  });
  await page.addStyleTag({ content: '.mantine-Notifications-root { animation: none !important; }' });

  // 1. No server connected: said in a line, with the way to connect one.
  await go('#/whatsapp');
  await top().getByText('Нужен сервер мастерской').waitFor();
  check(await top().locator('[data-wa-gate="server"]').isVisible(), 'without a server the screen says so');
  await shot('phone-01-no-server');

  // 2. A server, WhatsApp not linked: linked by a code typed on the phone (a phone cannot scan its own screen).
  await playServer(page, 'off');
  await go('#/customers');
  await go('#/whatsapp');
  await top().locator('[data-wa-gate="link"]').click();
  await top().locator('[data-wa-link]').waitFor();
  await shot('phone-02-setup-off');
  await top().locator('[data-wa-link]').click();
  await top().locator('[data-wa-linking]').waitFor();
  // (the number comes from the settings, a moment after the field)
  for (let i = 0; i < 30 && !(await top().locator('[data-wa-code-phone]').inputValue()).trim(); i++) await page.waitForTimeout(100);
  check((await top().locator('[data-wa-code-phone]').inputValue()).replace(/\D/g, '') === '971500000001', "the garage's own number is offered for the code");
  await top().locator('[data-wa-code-get]').click();
  await top().locator('[data-wa-code]').waitFor();
  check((await top().locator('[data-wa-code]').innerText()).includes('ABCD-1234'), 'the code to type on the phone is shown in two halves');
  await shot('phone-03-setup-code');
  await top().getByRole('tab', { name: 'QR-код' }).click();
  await top().locator('[data-wa-qr]').waitFor();
  await shot('phone-04-setup-qr');
  // The phone has taken the code: the server says so on its stream.
  await page.evaluate(() => Object.assign(window.__wa.state, { phase: 'ready', linked: true, qr: '', code: '', me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } }));
  await say(page, { t: 'state', state: await page.evaluate(() => ({ ok: true, available: true, installed: true, browser: true, on: true, ...window.__wa.state })) });
  await top().locator('[data-wa-state="ready"]').waitFor();
  check(await top().locator('[data-wa-unlink]').isVisible(), 'linked: the setup shows the device and how to unlink it');
  await shot('phone-05-setup-ready');

  // 3. The chats. v1.83: four tabs on a phone as on a PC — «Клиенты · Поставщики · Личные · Работа»; the garage's own chats are in
  // «Работа»; a stranger, a group the garage does not write to, an old muted chat — in «Личные»; a search goes through all of them.
  await go('#/whatsapp');
  await top().locator('[data-wa-chat]').first().waitFor();
  const demo = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { waDigits } = await import('/src/domain/whatsapp.ts');
    const c = (await db.customers.toArray()).filter((x) => waDigits(x.whatsapp || x.phone) && x.preferredChannel !== 'telegram').sort((a, b) => a.name.localeCompare(b.name));
    const s = (await db.suppliers.toArray()).filter((x) => waDigits(x.phone)).sort((a, b) => a.name.localeCompare(b.name));
    return { customer: (c[0].type === 'company' && c[0].companyName) || c[0].name, customerId: c[0].id, supplier: s[0].name, supplierPhone: s[0].phone };
  });
  const names = await top().locator('.wa-row-name').allInnerTexts();
  // v0.99 (audit W1): a new number that wrote and is unread is in «Клиенты» — not a muted old one.
  check(names.includes(demo.customer) && names.includes('+971 52 444 0000') && !names.includes(demo.supplier) && !names.includes('Old muted chat') && !names.includes('Garage team') && !names.includes('Вы (себе)'), `«Клиенты» — the customers and the new number only (${names.join(' | ')})`);
  check((await top().locator('.scroll-tabs[data-segmented] [role="tab"]').allInnerTexts()).map((x) => x.replace(/[\s\d]+$/, '')).join('|') === 'Клиенты|Поставщики|Личные|Работа', 'v1.83: the phone’s tabs are the PC’s — «Клиенты · Поставщики · Личные · Работа»');
  check((await top().locator('[data-wa-sides], .wa-folders, [data-wa-own]').count()) === 0, 'v1.83: no second row of «Гараж · Личные» and no chips over the list');
  await top().getByRole('tab', { name: /^Личные/ }).click();
  await settle(400);
  const personal = await top().locator('.wa-row-name').allInnerTexts();
  check(personal.join('|') === 'Garage team|Old muted chat', `«Личные» — the chats that are nothing to the garage, newest first (${personal.join(' | ')})`);
  await shot('phone-06d-personal');
  await top().getByRole('tab', { name: /^Работа/ }).click();
  await settle(400);
  check((await top().locator('.wa-row-name').allInnerTexts()).join('|') === 'Вы (себе)', '«Работа» — the garage’s own chats, the account’s own among them, named so');
  await top().getByRole('tab', { name: /^Клиенты/ }).click();
  await settle(400);
  check(names[0] === demo.customer, `the pinned chat is first, under the garage's own name for the customer («${names[0]}»)`);
  // (v1.108: over the chats — the row of the archive)
  const firstChat = top().locator('.list-row:has([data-wa-chat])').first();
  check(!(await firstChat.locator('.wa-who').isVisible()), 'in «Клиенты» a customer’s chat does not repeat «Клиент» (the folder says it)');
  check((await firstChat.locator('.wa-badge').innerText()) === '2', 'what waits to be read is counted on the chat');
  // v0.80: WhatsApp is a tab of its own in the bar, with how many wait.
  const waTabBtn = page.locator('.tab-bar button[data-href="/whatsapp"]');
  check(await waTabBtn.isVisible(), 'v0.80: WhatsApp has its own tab in the bar');
  check(/active/.test((await waTabBtn.getAttribute('class')) ?? ''), 'v0.80: its tab is lit on its screen');
  check(Number(await waTabBtn.locator('.tab-badge').innerText()) > 0, 'v0.80: the tab says how many messages wait');
  await shot('phone-06-chats');
  await top().getByRole('tab', { name: /^Поставщики/ }).click();
  await settle(400);
  check((await top().locator('.wa-row-name').allInnerTexts()).join('|') === demo.supplier, '«Поставщики» — the supplier’s chat only, under the name the garage keeps');
  await top().getByRole('tab', { name: /^Клиенты/ }).click();
  await settle(300);
  // A personal chat given a status: found by the search (it goes through every chat), picked, «Работа» — now in «Работа».
  // (v1.108: a chat held — a right click here — brings its menu: «Выбрать»)
  await top().locator('.search-field input').fill('old muted');
  await settle(400);
  await top().locator('.list-row').filter({ hasText: 'Old muted chat' }).click({ button: 'right' });
  await page.locator('[data-wa-menu-item="pick"]').click();
  check((await top().locator('[data-wa-picked]').count()) === 1, 'v0.81: a chat picked from a search');
  await shot('phone-06b-chats-picked');
  await page.locator('[data-wa-tag-picked]').click();
  await page.getByRole('dialog').locator('.list-row').filter({ hasText: /^Работа$/ }).click();
  await page.locator('[data-wa-tag-picked]').waitFor({ state: 'detached' });
  await top().locator('.search-field input').fill('');
  await settle(300);
  await top().getByRole('tab', { name: /^Работа/ }).click();
  // The list reads the statuses calmly (useCalmQuery: at most every 3 s) — waited for, not a fixed pause.
  await top().locator('.wa-row-name', { hasText: 'Old muted chat' }).waitFor({ timeout: 8000 }).catch(() => undefined);
  check((await top().locator('.wa-row-name').allInnerTexts()).includes('Old muted chat'), 'v0.81: the chat given «Работа» is one of the garage’s own now');
  await top().getByRole('tab', { name: /^Личные/ }).click();
  await settle(300);
  check((await top().locator('.wa-row-name').allInnerTexts()).join('|') === 'Garage team', '02/12: … and has left «Личные»');
  await top().getByRole('tab', { name: /^Клиенты/ }).click();
  await settle(300);
  await top().locator('.search-field input').fill('archived');
  await settle(400);
  // v0.99 (audit W7): a search goes through every chat, archived too.
  check((await top().locator('.wa-row-name').allInnerTexts()).join('|') === 'Archived one', 'v0.99: a search finds an archived chat at once');
  check((await top().locator('.scroll-tabs[data-segmented]').count()) === 0, 'while searching, the tabs step aside');
  await shot('phone-06c-search-garage');
  await top().locator('.search-field input').fill('052 444');
  await settle(400);
  check((await top().locator('.wa-row-name').count()) === 1, 'a search by the number as it is said');
  await top().locator('.search-field input').fill('+971 52-444');
  await settle(400);
  check((await top().locator('.wa-row-name').count()) === 1, 'v0.84: … with «+», spaces and dashes');
  await top().locator('.search-field input').fill('');
  await settle(300);

  // 4. A chat: both sides, a photo, a document, a voice message, an answer; read once opened.
  await top().locator('[data-wa-chat]').first().click();
  await top().locator('[data-wa-list]').waitFor();
  await settle(900);
  check((await top().locator('.note-row').count()) === 8, 'the chat shows its eight messages');
  check(/^2 непрочитанн/.test(await top().locator('[data-wa-unread-line]').innerText()), 'v0.84: «2 непрочитанных сообщения» where the unread begin');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.screen[data-role="top"] > .screen-scroll')).backgroundImage.includes('svg')), 'v0.84: the chat’s wallpaper');
  check((await top().locator('.note-row[data-in]').count()) === 4, 'four of them are the customer’s, on the left');
  check((await top().locator('.wa-pic-full[data-shown]').count()) === 1, 'the photo is shown over its preview');
  check(await top().locator('.wa-doc-name', { hasText: 'QUO-2026-351.pdf' }).isVisible(), 'a document shows its name');
  check(await top().locator('.wa-voice .voice-wave').isVisible() && (await top().locator('.wa-voice .voice-bars').first().locator('i').count()) > 20, 'a voice message has its player — as WhatsApp: ▶, the bars, the microphone (v0.83)');
  check(await top().locator('.wa-quote').isVisible(), 'an answer shows what it answers');
  check((await top().locator('.wa-bubble b').first().innerText()) === 'Toyota Camry 2019', 'WhatsApp’s bold is bold');
  check(await top().locator('.wa-bubble a[href="https://maps.app.goo.gl/garage"]').isVisible(), 'a link is a link');
  // v0.99 (audit W6): read on WhatsApp only once it stayed open 2 s (a chat glanced at stays unread).
  await page.waitForFunction(() => window.__wa.asked.some((a) => a.path === 'seen'), null, { timeout: 5000 }).catch(() => undefined);
  check(await page.evaluate(() => window.__wa.asked.some((a) => a.path === 'seen')), 'opened, the chat is marked read on WhatsApp');
  await shot('phone-07-chat');
  {
    const longPress = async (sel) =>
      page.evaluate(async (q) => {
        const el = document.querySelector(q);
        const r = el.getBoundingClientRect();
        const touch = (type) => {
          const t = new Touch({ identifier: 1, target: el, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
          el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t], targetTouches: type === 'touchend' ? [] : [t] }));
        };
        touch('touchstart');
        await new Promise((res) => setTimeout(res, 650));
        touch('touchend');
      }, sel);
    await longPress('.screen[data-role="top"] .note-row[data-in] .note-swipe');
    await page.locator('[data-wa-focus] [data-wa-menu-item="reply"]').waitFor();
    await settle(500);
    await shot('phone-07a-message-menu');
    check(await page.locator('[data-wa-menu-item="copy"]').isVisible(), 'v0.84: a long press lifts the message — «Ответить», «Скопировать»…');
    // #61 (25/11): the lowest message — its menu whole on the screen (it came in measured at 0.6 of its height).
    await page.keyboard.press('Escape');
    await page.locator('[data-wa-focus]').waitFor({ state: 'detached' });
    await page.evaluate(() => {
      const rows = document.querySelectorAll('.screen[data-role="top"] .note-row .note-swipe');
      rows[rows.length - 1].setAttribute('data-last-row', '');
      document.querySelector('.screen[data-role="top"] .screen-scroll').scrollTop = 1e6;
    });
    await settle(400);
    await longPress('[data-last-row]');
    await page.locator('[data-wa-focus] [data-wa-menu]').waitFor();
    await settle(600);
    const low = await page.evaluate(() => ({ bottom: document.querySelector('[data-wa-menu]').getBoundingClientRect().bottom, vh: window.innerHeight }));
    check(low.bottom <= low.vh, `the lowest message's menu is whole on the screen (${Math.round(low.bottom)} ≤ ${low.vh})`);
    await shot('phone-07a2-lowest-menu');
    await page.keyboard.press('Escape');
    await page.locator('[data-wa-focus]').waitFor({ state: 'detached' });
    await longPress('.screen[data-role="top"] .note-row[data-in] .note-swipe');
    await page.locator('[data-wa-focus] [data-wa-menu-item="reply"]').waitFor();
    await settle(400);
    await page.locator('[data-wa-menu-item="reply"]').click();
    await top().locator('[data-wa-replying]').waitFor();
    check(true, 'v0.84: «Ответить» puts the message over the field');
    await settle(400);
    await shot('phone-07b-replying');
    await top().locator('[data-wa-replying] button').click();
    await top().locator('[data-wa-replying]').waitFor({ state: 'detached' });
  }
  // v0.80: «＋» of a customer's chat — what can be done for them at once (a file, a new job, their card, their jobs).
  await top().locator('[data-wa-plus]').click();
  await page.locator('[data-wa-quick]').waitFor();
  await page.locator('[data-wa-quick-act="newJob"]').waitFor();
  await settle(500);
  check(await page.locator('[data-wa-quick-act="files"]').isVisible(), 'v0.80: «＋» of a customer’s chat keeps photos and files');
  check(await page.locator('[data-wa-quick-act="customer"]').isVisible(), 'v0.80: … and offers the customer’s card and a new job for them');
  await shot('phone-07b-chat-quick');
  await page.locator('[data-wa-quick-act="newJob"]').click();
  await settle(900);
  check(page.url().includes(`/orders/new?customerId=${demo.customerId}`), 'v0.80: «Новый заказ» from the chat opens a new job for this customer');
  await page.goBack();
  await top().locator('[data-wa-list]').waitFor();
  await settle(600);

  // A text: in the chat at once, then with its tick.
  await top().locator('[data-wa-field]').fill('Car is ready, you can come');
  await top().locator('[data-wa-send]').click();
  await top().locator('.note-row', { hasText: 'Car is ready, you can come' }).waitFor();
  await settle(500);
  check((await top().locator('.note-row').count()) === 9, 'the sent text is the ninth message — once');
  check((await top().locator('.note-row').last().locator('.wa-ticks').getAttribute('data-state')) === 'sent', 'it has one tick');
  check((await top().locator('[data-wa-field]').inputValue()) === '', 'the field is empty again');
  // Its ticks, as WhatsApp says them.
  const A = await page.evaluate(() => window.__wa.chats[0].id);
  const sentId = await page.evaluate((id) => window.__wa.messages[id].at(-1).id, A);
  await say(page, { t: 'ack', chat: A, id: sentId, ack: 3 });
  await settle(200);
  check((await top().locator('.note-row').last().locator('.wa-ticks').getAttribute('data-state')) === 'read', 'read: two blue ticks');

  // v0.81: the microphone — held, it records (the strip says so); let go, the voice message is in the chat at once and goes
  // as WhatsApp's own (voice=1); slid left — nothing goes.
  {
    const mic = top().locator('[data-wa-mic]');
    await mic.waitFor();
    const before = await top().locator('.note-row').count();
    const asked = await page.evaluate(() => window.__wa.asked.length);
    const box = await mic.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await top().locator('[data-wa-rec]').waitFor();
    await page.waitForTimeout(1500);
    // (Straight away: the recording's dot pulses for as long as it records — shot() would wait for it to stop.)
    await page.screenshot({ path: `${OUT}/phone-07c-recording.png` });
    await page.mouse.up();
    await top().locator('[data-wa-rec]').waitFor({ state: 'detached' });
    await top().locator('.note-row .wa-voice').last().waitFor();
    await settle(600);
    check((await top().locator('.note-row').count()) === before + 1, 'v0.81: the voice message is in the chat at once');
    const went = await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'file'), asked);
    check(went.length === 1 && went[0].query.voice === '1' && /^audio\//.test(went[0].file.type) && went[0].file.size > 500, 'v0.81: it went as a voice message: ' + JSON.stringify(went.map((a) => ({ q: a.query, t: a.file.type, n: a.file.size }))));
    // Slid left while held: thrown away.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await top().locator('[data-wa-rec]').waitFor();
    await page.waitForTimeout(900);
    await page.mouse.move(box.x - 150, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await top().locator('[data-wa-rec]').waitFor({ state: 'detached' });
    await settle(800);
    check((await top().locator('.note-row').count()) === before + 1, 'v0.81: a recording slid away is not sent');
    // Slid up: locked — it records on without the finger; ■ — to listen first; ➤ — sent.
    const asked2 = await page.evaluate(() => window.__wa.asked.length);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await top().locator('[data-wa-rec]').waitFor();
    await page.waitForTimeout(500);
    await page.mouse.move(box.x + box.width / 2, box.y - 110, { steps: 8 });
    await top().locator('[data-wa-rec-locked]').waitFor();
    await page.mouse.up();
    await page.waitForTimeout(1300);
    check(await top().locator('[data-wa-rec-locked]').isVisible(), 'v0.84: slid up — locked: it records on after the finger is lifted');
    await page.screenshot({ path: `${OUT}/phone-07d-recording-locked.png` });
    await top().locator('[data-wa-rec-stop]').click();
    await top().locator('[data-wa-voice-review]').waitFor();
    await settle(400);
    await shot('phone-07e-voice-review');
    check((await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'file').length, asked2)) === 0, 'v0.84: ■ stops it to be listened to — nothing sent');
    await top().locator('[data-wa-voice-send]').click();
    await top().locator('[data-wa-voice-review]').waitFor({ state: 'detached' });
    await settle(700);
    check((await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'file' && a.query.voice === '1').length, asked2)) === 1, 'v0.84: ➤ — the voice message goes');
    // Held, then the app put away (a call, the home screen): kept for the chat, not sent.
    const asked3 = await page.evaluate(() => window.__wa.asked.length);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await top().locator('[data-wa-rec]').waitFor();
    await page.waitForTimeout(1600);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await top().locator('[data-wa-voice-review]').waitFor();
    await page.mouse.up();
    await page.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle(500);
    check(/прервана/.test(await top().locator('[data-wa-voice-review]').innerText()), 'v0.84: interrupted — «Запись прервана», kept to listen, send or delete');
    check((await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'file').length, asked3)) === 0, 'v0.84: … nothing sent by itself');
    // v1.58.2 (the owner: «вместо голосового — его текст, переписанный качественно»): «Текстом» — the AI's clean words in the
    // field, the recording gone, nothing sent until «Отправить».
    await page.evaluate(async () => {
      const { setAiTransport } = await import('/src/services/ai.ts');
      setAiTransport(async (p) => {
        if (p === 'dictate') return { message: 'Добрый день! Машина будет готова завтра к 12:00.', text: 'ну короче машина завтра к двенадцати' };
        throw new Error('not played');
      });
    });
    await top().locator('[data-wa-voice-text]').click();
    await top().locator('[data-wa-voice-review]').waitFor({ state: 'detached' });
    check((await top().locator('[data-wa-field]').inputValue()) === 'Добрый день! Машина будет готова завтра к 12:00.', 'v1.58.2: «Текстом» — the recording rewritten clean, in the field');
    check((await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'file' || a.path === 'send').length, asked3)) === 0, 'v1.58.2: … nothing sent by itself');
    await top().locator('[data-wa-field]').fill('');
    await page.evaluate(async () => (await import('/src/services/ai.ts')).setAiTransport(undefined));
    // (the review is gone; the drop below is not needed)
    await page.evaluate(() => undefined);
  }

  // A file: shown before it goes, then sent with its caption.
  await top().locator('[data-wa-file]').setInputFiles({ name: 'INV-2026-351.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.locator('[data-wa-files]').waitFor();
  await page.locator('[data-wa-files] textarea').fill('Invoice');
  await settle(400);
  await shot('phone-08-files-sheet');
  await page.locator('[data-wa-files-send]').click();
  await top().locator('.wa-doc-name', { hasText: 'INV-2026-351.pdf' }).waitFor();
  check(await page.evaluate(() => window.__wa.asked.some((a) => a.path === 'file' && a.query.name === 'INV-2026-351.pdf' && a.query.caption === 'Invoice' && a.query.doc === '1')), 'the PDF went as a document with its caption');

  // A message comes in while the chat is open: it is there.
  const incoming = { id: `false_${A}_IN1`, chat: A, t: Date.now(), me: false, type: 'chat', text: 'Coming in an hour', ack: 0 };
  await say(page, { t: 'msg', msg: incoming, chat: null });
  await top().locator('.note-row[data-in]', { hasText: 'Coming in an hour' }).waitFor();
  check(true, 'a message from WhatsApp appears in the open chat');
  await settle(500);
  await shot('phone-09-chat-after');

  // v0.84: no network — «В очереди» (twice tapped words go once); back — it goes by itself, once.
  await page.evaluate(() => {
    window.__wa.offline = true;
  });
  await top().locator('[data-wa-field]').fill('on my way');
  await top().locator('[data-wa-send]').click();
  await top().locator('.wa-state-line', { hasText: 'В очереди' }).waitFor();
  await settle(300);
  // v1.73.1: the previous voice draft's hint must no longer cover the delivery state.
  await page.getByText('Текст из голосового — проверьте и отправьте', { exact: true }).waitFor({ state: 'hidden', timeout: 800 });
  await shot('phone-09a-queued');
  check((await top().locator('.note-row', { hasText: 'on my way' }).count()) === 1, 'v0.84: without the network the message waits in the chat — «В очереди»');
  await page.evaluate(() => {
    window.__wa.offline = false;
    window.dispatchEvent(new Event('online'));
  });
  await top().locator('.wa-state-line').waitFor({ state: 'detached', timeout: 15000 });
  await settle(400);
  const onMyWay = await page.evaluate(() => window.__wa.asked.filter((a) => a.path === 'send' && a.body.text === 'on my way'));
  check(onMyWay.length >= 2 && new Set(onMyWay.map((a) => a.body.key)).size === 1 && (await page.evaluate(() => Object.values(window.__wa.messages).flat().filter((m) => m.text === 'on my way').length)) === 1, 'v0.84: the network back — it went by itself, once (the same key each try)');
  // A message that cannot go: why, «Повторить», «Удалить».
  await page.evaluate(() => (window.__wa.fail = 401));
  await top().locator('[data-wa-field]').fill('one more');
  await top().locator('[data-wa-send]').click();
  await top().locator('.note-row[data-failed]').waitFor();
  check(await top().locator('.wa-failed', { hasText: 'Устройство отключено на сервере' }).isVisible(), 'why it did not go is said, in the chat');
  await shot('phone-09b-failed');
  await page.evaluate(() => (window.__wa.fail = null));
  await top().locator('[data-wa-retry]').click();
  await top().locator('.note-row[data-failed]').waitFor({ state: 'detached' });
  check((await top().locator('.note-row', { hasText: 'one more' }).count()) === 1, 'tapped «Повторить», it is sent again — once');
  // v0.84: a draft stays with its chat — in «WhatsApp» and on the job's tab alike.
  await top().locator('[data-wa-field]').fill('draft for the job');
  await settle(400);

  // 5. The chat's card: who it is.
  await top().locator('[data-wa-info-btn]').click();
  await page.locator('[data-wa-info="customer"]').waitFor();
  await settle(400);
  await shot('phone-10-chat-card');
  // v1.70 (PC audit W4): the tile that copies the number says so.
  check((await page.locator('[data-wa-info="copy"]').innerText()).trim() === 'Копировать номер', 'W4: «Копировать номер»');
  await page.locator('[data-wa-info="customer"]').click();
  await settle(900);
  check(page.url().includes(`/customers/${demo.customerId}`), 'the card opens the customer');
  await page.goBack();
  await settle(700);

  // An unknown number: into the customers, the number filled in.
  await go('#/whatsapp');
  await top().locator('[data-wa-chat]').first().waitFor();
  await top().locator('.wa-row-name', { hasText: '+971 52 444 0000' }).click();
  await top().locator('[data-wa-list]').waitFor();
  check((await top().locator('.wa-person').innerText()).includes('Gearbox shop'), 'a contact card shows its name');
  await top().locator('[data-wa-info-btn]').click();
  await page.locator('[data-wa-info="addCustomer"]').click();
  await settle(700);
  const phoneField = page.locator('.mantine-Modal-content').last().locator('input[type="tel"], input[inputmode="tel"]').first();
  check((await phoneField.inputValue()).replace(/\D/g, '') === '971524440000', 'a new customer’s card opens with the chat’s number');
  await page.keyboard.press('Escape');
  await settle(400);
  await page.keyboard.press('Escape');
  await settle(400);

  // v0.80.3: «＋» in a chat that is not a customer's (a supplier's) — any job found, its quote or invoice into this chat.
  await go('#/whatsapp');
  await top().getByRole('tab', { name: /^Поставщики/ }).click();
  await top().locator('.wa-row-name', { hasText: demo.supplier }).click();
  await top().locator('[data-wa-list]').waitFor();
  await top().locator('[data-wa-plus]').click();
  await page.locator('[data-wa-quick-any]').waitFor();
  await page.locator('[data-wa-quick-any] [data-wa-quick-job]').first().waitFor();
  await settle(400);
  await shot('phone-11b-quick-any');
  const S = await page.evaluate((name) => window.__wa.chats.find((c) => c.name === 'Parts seller')?.id, demo.supplier);
  const before5 = await page.evaluate(() => window.__wa.asked.length);
  await page.locator('[data-wa-quick-any] [data-wa-quick-doc="quote"]').first().click();
  // v0.99 (audit W21): a quote with prices to a supplier's chat is seen first in «Проверить и отправить» — its PDF there.
  const review5 = page.locator('[data-wa-confirm]');
  await review5.locator('[data-wa-ask-file]').first().waitFor({ timeout: 20000 });
  check(/^Quotation/.test((await review5.locator('[data-wa-ask-file]').first().innerText()).trim()), 'v0.99: a quote from a supplier’s chat waits in «Проверить и отправить» with its PDF');
  await review5.locator('.wa-ask').first().getByRole('button', { name: /^Отправить$/ }).click();
  await page.waitForFunction((n) => window.__wa.asked.slice(n).some((a) => a.path === 'outbox' && a.method === 'POST'), before5, { timeout: 20000 });
  const went5 = await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'outbox' && a.method === 'POST').flatMap((a) => a.body.items), before5);
  check(went5.length === 1 && went5[0].chat === S && /^Quotation/.test(went5[0].parts[0].name), 'v0.80.3: a job found from a supplier’s chat — its quote went there as a PDF, after «Отправить»');

  // 6. A new chat: someone the garage knows, or a number.
  await go('#/whatsapp');
  await top().locator('[data-wa-new-btn]').click();
  await page.locator('[data-wa-new]').waitFor();
  await page.locator('[data-wa-new] .search-field input').fill(demo.supplier.slice(0, 5));
  await settle(400);
  await shot('phone-11-new-chat');
  await page.locator('[data-wa-new] .search-field input').fill('+971 50 000 9999');
  await page.locator('[data-wa-new-number]').click();
  await page.getByText('У номера нет WhatsApp').first().waitFor();
  check(true, 'a number without WhatsApp is said to have none');
  await page.locator('[data-wa-new] .search-field input').fill('050 321 0000');
  // (a tap right after an action ended is taken for the same finger's second tap: a person types a number first)
  await settle(900);
  await page.locator('[data-wa-new-number]').click();
  await top().getByText('Сообщений нет').waitFor();
  check(page.url().includes(encodeURIComponent('971503210000@c.us')), 'a number with WhatsApp opens its (empty) chat');

  // 7. From a job: «…» → «Чат» is the customer's chat.
  const jobId = await page.evaluate(async (customerId) => {
    const { db } = await import('/src/db/db.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const c = await db.customers.get(customerId);
    const o = await checkIn({ customerId, plate: { emirate: 'DXB', code: 'W', number: '78078' }, make: 'Toyota', model: 'Camry', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 45_000, vatRateBp: 500 });
    return o.id;
  }, demo.customerId);
  await go(`#/orders/${jobId}`, 1200);
  // v0.80: the job has the whole screen — the tab bar goes, «＋» stays (over the job's own bar at the bottom edge).
  await settle(500);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.tab-bar')).opacity === '0'), 'v0.80: on a job the tab bar is away');
  check(await page.locator('.tab-plus').isVisible(), 'v0.80: … «＋» stays');
  const plusBox = await page.locator('.tab-plus').boundingBox();
  const barBox = await top().locator('.screen-bottom .sticky-bar').boundingBox();
  // v0.99 (audit О2): «＋» in the bar's own row, right of its buttons — over the bar it covered the lines above it.
  const barRight = await top().locator('.screen-bottom .sticky-bar .mantine-Button-root').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)));
  check(!!plusBox && !!barBox && plusBox.y >= barBox.y - 2 && plusBox.y + plusBox.height <= barBox.y + barBox.height + 2 && plusBox.x >= barRight && barBox.y + barBox.height >= 844 - 2, `v0.99: … in the job’s own bar, beside its buttons (${JSON.stringify({ plusBox, barBox, barRight })})`);
  await shot('phone-14-job-full');
  // v0.90 (#71, the owner: «убрать отсюда WhatsApp… открытие чата клиента только через быстрые действия»): the job — its
  // tabs (four since v1.108: «Заказ · Машина · История · Расходы»); no WhatsApp button by the customer, no «Чат» in «…»; «＋» → «Чат» opens the chat in «WhatsApp».
  const tabNames = await top().locator('.job-tabs [role="tab"]').allInnerTexts();
  check(tabNames.length === 4 && !tabNames.some((x) => /WhatsApp/.test(x)), 'v0.90: the job’s tabs — no WhatsApp: ' + tabNames.join(' | '));
  check(!(await top().locator('[data-job-chat-btn]').count()), 'v0.90: no WhatsApp button by the customer on the job');
  await top().getByRole('button', { name: /^(Ещё|More)$/ }).first().click();
  await settle(500);
  check(!(await page.locator('.action-tile', { hasText: 'Чат' }).count()), 'v0.90: no «Чат» among the job’s «…» on a phone');
  await page.keyboard.press('Escape');
  await settle(400);
  await jobChat(jobId);
  await settle(700);
  check(page.url().includes(`/whatsapp/chat/${encodeURIComponent(A)}`) || page.url().includes(`/whatsapp/chat/${A}`), 'v0.90: «＋» → «Чат» is the customer’s chat in «WhatsApp»');
  check((await top().locator('[data-wa-field]').inputValue()) === 'draft for the job', 'v0.84: the chat has the draft typed in «WhatsApp» — one chat, one draft');
  await top().locator('[data-wa-field]').fill('');
  check((await top().locator('.note-row').count()) >= 8, 'the customer’s chat shows the messages');
  await shot('phone-15-job-chat');
  // «＋» in the customer's chat: their jobs, this one's estimate a tap away.
  await top().locator('[data-wa-plus]').click();
  await page.locator(`[data-wa-quick-job="${jobId}"]`).waitFor();
  await settle(500);
  check(await page.locator('[data-wa-quick-doc="estimate"]').first().isVisible(), 'v0.80: in the job’s chat its estimate is a tap away');
  await shot('phone-16-job-chat-quick');
  await page.keyboard.press('Escape');
  await settle(400);

  // 8. An estimate sent from the app: the words and the PDF go by themselves.
  await go(`#/orders/${jobId}`, 1200);
  const before = await page.evaluate(() => window.__wa.asked.length);
  await top().getByRole('button', { name: /^Клиенту/ }).click();
  await page.locator('[data-send-direct]').waitFor();
  await settle(500);
  await shot('phone-12-send-direct');
  await page.locator('[data-send-direct]').click();
  await page.getByText('Отправлено').first().waitFor({ timeout: 20000 });
  const went = await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send' || a.path === 'file'), before);
  // v1.107 (the owner 22/12: «текст был подписью пдф сметы»): one message — the PDF, its words the caption.
  const pdf = went.find((a) => a.path === 'file');
  check(went.length === 1 && pdf?.query.chat === A && /Brake pads front/i.test(pdf.query.caption ?? ''), 'v1.107: the estimate — one message to the customer’s chat, its words the PDF’s caption');
  check(pdf && pdf.file.type === 'application/pdf' && pdf.query.doc === '1' && /\.pdf$/.test(pdf.query.name), 'its PDF went as a document');
  check(await page.locator('[data-send-direct]').waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false), 'the sheet closed: nobody is asked whether it was sent');

  // v0.80: the estimate again from the customer's chat («＋» → «Смета»): the version waiting for the answer, its PDF.
  await jobChat(jobId);
  await top().locator('[data-wa-plus]').click();
  await page.locator(`[data-wa-quick-job="${jobId}"]`).waitFor();
  const before2 = await page.evaluate(() => window.__wa.asked.length);
  await page.locator('[data-wa-quick-doc="estimate"]').first().click();
  await page.locator('[data-send-direct]').waitFor();
  await settle(400);
  await page.locator('[data-send-direct]').click();
  await page.locator('[data-send-direct]').waitFor({ state: 'hidden', timeout: 20000 });
  const went2 = await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send' || a.path === 'file'), before2);
  const pdf2 = went2.find((a) => a.path === 'file');
  check(went2.length === 1 && pdf2?.query.chat === A && /Brake pads front/i.test(pdf2.query.caption ?? '') && pdf2.file.type === 'application/pdf', 'v0.80: «Смета» from the chat’s «＋» sends the words and the PDF to the customer');

  // v0.80: «Владельцу на проверку» — one tap to the owner's WhatsApp (picked the first time, then at once); v0.82 — a PDF with its message.
  await go(`#/orders/${jobId}`, 1200);
  // v1.20.6 (design audit П1): «Владельцу» is under the lines while the job has parts; this job has only its work — so in «…».
  const ownerCheck = async () => {
    check(!(await top().locator('.add-extra', { hasText: 'Владельцу' }).count()), 'v1.20.6: a job without parts — no «Владельцу» under its lines');
    // (v1.108: on a phone — in «＋» held, beside the customer, the work group and the chat)
    await page.locator('.tab-plus').click({ button: 'right' });
    await page.locator('.quick-item[data-quick="owner"]').click();
    await page.locator('[data-owner-check]').waitFor({ timeout: 15000 });
  };
  await ownerCheck();
  await settle(500);
  await shot('phone-17-owner-check');
  await page.locator('[data-owner-wa]').click();
  await page.locator('[data-chat-picker] .list-row').first().waitFor();
  await settle(400);
  const before3 = await page.evaluate(() => window.__wa.asked.length);
  await page.locator('[data-chat-picker] .list-row').first().click();
  // v1.18.7 (stress audit Е): the chat picked is named first; «Выбрать» — the second tap — sends.
  await page.locator('[data-chat-confirm]').waitFor();
  await settle(400);
  check(!(await page.evaluate((n) => window.__wa.asked.slice(n).some((a) => a.path === 'send' || a.path === 'file'), before3)), 'v1.18.7: a chat picked for the owner — nothing sent before «Выбрать»');
  await page.locator('[data-chat-confirm]').click();
  // v1.153: through «Проверить и отправить» (its words are put right there).
  const ownerGo = async (from) => {
    const go1 = page.locator('[data-wa-ask^="ownercheck:"] button.mantine-Button-root').first();
    await go1.waitFor({ timeout: 20000 });
    await settle(500);
    check(!(await page.evaluate((n) => window.__wa.asked.slice(n).some((a) => a.path === 'outbox' && a.body?.items), from)), 'v1.153: the owner’s check waits for «Отправить»');
    await go1.click();
    await page.waitForFunction((n) => window.__wa.asked.slice(n).some((a) => a.path === 'outbox' && a.body?.items), from);
    return page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'outbox' && a.body?.items).flatMap((a) => a.body.items), from);
  };
  const went3 = await ownerGo(before3);
  check(went3.length === 1 && went3[0].parts[0].mime === 'application/pdf' && went3[0].parts[0].doc && /(Клиенту|Customer):/.test(went3[0].parts[0].caption ?? ''), 'v0.82: the owner’s check went to the chosen chat as a PDF with its message');
  const boss = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.settings.get('main')).waAuto?.boss);
  check(!!boss?.to?.chat && boss.on === false, 'v0.80: the chat picked is the owner’s from now on — its automatic reports not turned on by it');
  check(went3[0].chat === boss.to.chat, 'v0.80: … and the picture went to it');
  await settle(900);
  await ownerCheck();
  await settle(400);
  const before4 = await page.evaluate(() => window.__wa.asked.length);
  await page.locator('[data-owner-wa]').click();
  const went4 = await ownerGo(before4);
  check(went4.length === 1 && went4[0].chat === boss.to.chat, 'v0.80: the second time — his chat at once, no picking');

  // v0.80.3: «Сначала боссу» in the sheet to the customer — the boss gets the words (whose they are) and the PDF; the
  // customer is not sent anything, the sheet stays.
  await jobChat(jobId);
  await top().locator('[data-wa-plus]').click();
  await page.locator(`[data-wa-quick-job="${jobId}"]`).waitFor();
  await page.locator('[data-wa-quick-doc="estimate"]').first().click();
  await page.locator('[data-send-boss]').waitFor();
  await settle(400);
  await shot('phone-18-boss-first');
  const before6 = await page.evaluate(() => window.__wa.asked.length);
  await page.locator('[data-send-boss]').click();
  await page.locator('[data-send-boss]', { hasText: 'Отправлено владельцу' }).waitFor({ timeout: 20000 });
  const went6 = await page.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send' || a.path === 'file'), before6);
  check(went6.length === 1 && went6[0].query.chat === boss.to.chat && /^For customer/.test(went6[0].query.caption ?? '') && /Brake pads front/i.test(went6[0].query.caption), 'v0.80.3: «Сначала боссу» — the PDF to the boss, its caption the words and whose they are');
  check(await page.locator('[data-send-direct]').isVisible(), 'v0.80.3: … only that went; the sheet stays, the customer’s send still to come');
  await page.keyboard.press('Escape');
  await settle(500);

  // «Настройки» (v1.156; «Ещё» — v1.108): WhatsApp is in the bar — here only how it is set up.
  await go('#/settings');
  check((await top().locator('[data-wa-setup-btn]').isVisible()) && !(await top().locator('.list-row[data-route="/whatsapp"]').count()), 'v1.156: «Настройки» — «Настройка WhatsApp», not the chats a second time');
  await shot('phone-13-more');

  // Dark.
  await page.evaluate(() => localStorage.setItem('mygarage.scheme', 'dark'));
  await page.reload();
  await settle(900);
  await playServer(page, 'ready');
  await go('#/customers');
  await go('#/whatsapp');
  await top().locator('[data-wa-chat]').first().waitFor();
  await settle(500);
  await shot('phone-dark-01-chats');
  await top().locator('[data-wa-chat]').first().click();
  await top().locator('[data-wa-list]').waitFor();
  await settle(900);
  await shot('phone-dark-02-chat');
  await ctx.close();

  /* ---------------- A PC ---------------- */
  for (const scheme of ['light', 'dark']) {
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
    await desk.addInitScript((s) => {
      localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      // (v1.125: the board opens as «Список и машина» — this one looks at the cards)
      localStorage.getItem('mygarage.deskBoard') ?? localStorage.setItem('mygarage.deskBoard', '{"mode":"cards","looks":3}');
    }, scheme);
    const p = await desk.newPage();
    current = p;
    watch(p);
    const wait = (ms = 700) => p.waitForTimeout(ms);
    await p.goto(BASE + '#/');
    await wait();
    await p.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
    await playServer(p, 'ready');
    await p.goto(BASE + '#/settings');
    await p.goto(BASE + '#/whatsapp');
    await p.locator('[data-wa-chat]').first().waitFor();
    await wait(500);
    check((await p.locator('.wa-desk-none').count()) === 1, `PC ${scheme}: the chats, and a place for the chosen one`);
    await p.screenshot({ path: `${OUT}/pc-${scheme}-01-chats.png` });
    // v0.89: the list is one and the same as chats are chosen (the owner: «каждый раз, когда переключаю чат, эта панель
    // обновляется, как будто заново отрисовывается») — not made again from nothing at each address.
    await p.evaluate(() => {
      document.querySelector('.wa-desk-list').dataset.e2eSame = '1';
    });
    await p.locator('[data-wa-chat]').first().click();
    await p.locator('[data-wa-list]').waitFor();
    await wait(900);
    check(await p.locator('.wa-desk-list [data-wa-chat]').first().isVisible(), `PC ${scheme}: the list stays beside the open chat`);
    await p.locator('.wa-desk-list [data-wa-chat]').nth(1).click();
    await wait(700);
    await p.locator('.wa-desk-list [data-wa-chat]').first().click();
    await wait(700);
    check(await p.evaluate(() => document.querySelector('.wa-desk-list')?.dataset.e2eSame === '1'), `PC ${scheme} v0.89: the chats’ list stays the same as one chat and another are opened`);
    const box = await p.locator('.wa-pane-foot').boundingBox();
    check(box && box.y + box.height <= 900 && box.y > 600, `PC ${scheme}: the composer is at the foot of the window`);
    check(await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2), `PC ${scheme}: the window itself does not scroll`);
    await p.screenshot({ path: `${OUT}/pc-${scheme}-02-chat.png` });
    // v0.87: a photo's words wrap under it — the bubble is the picture's width (a long caption stretched it to a whole line,
    // the picture left in its corner); the chat never scrolls sideways (a scrollbar's strip under the messages).
    const media = await p.evaluate(() => {
      const b = document.querySelector('.wa-bubble[data-media]');
      const pic = b?.querySelector('.wa-pic');
      return b && pic ? { b: b.getBoundingClientRect().width, p: pic.getBoundingClientRect().width } : null;
    });
    check(!!media && media.b - media.p < 12, `PC ${scheme} v0.87: a photo’s bubble is its picture’s width, its words wrap under it`);
    check(await p.evaluate(() => [...document.querySelectorAll('.wa-pane-scroll')].every((el) => el.scrollWidth <= el.clientWidth + 1)), `PC ${scheme} v0.87: the chat never scrolls sideways`);
    if (scheme === 'light') {
      // v0.87: ⌄ in a message's corner while the pointer is over it — its menu, as WhatsApp's own window (the right click stays).
      const theirs = p.locator('.note-row[data-in] .wa-bubble').last();
      await theirs.hover();
      await theirs.locator('[data-wa-more]').click();
      await p.getByRole('menuitem', { name: 'Ответить' }).waitFor();
      check(true, 'PC v0.87: ⌄ in a message’s corner opens its menu');
      await p.keyboard.press('Escape');
      // v0.87: what WhatsApp said while this device did not hear it (the server told «gap») — the open chat reads it.
      await p.evaluate(() => {
        const id = Object.keys(window.__wa.messages)[0];
        const list = window.__wa.messages[id];
        list.push({ ...list.at(-1), id: `false_${id}_MISSED`, t: Date.now(), me: false, text: 'Sent while nobody heard', ack: 0, quote: undefined });
      });
      await say(p, { t: 'gap' });
      await p.locator('.note-row', { hasText: 'Sent while nobody heard' }).waitFor({ timeout: 10000 });
      check(true, 'PC v0.87: a message missed while the stream was down comes into the open chat by itself');
      // Enter sends; a right click on a message — its menu.
      await p.locator('[data-wa-field]').fill('Ok, see you at 5');
      await p.keyboard.press('Enter');
      await p.locator('.note-row', { hasText: 'Ok, see you at 5' }).waitFor();
      check(true, 'PC: Enter sends');
      await p.locator('.note-row[data-in] .wa-bubble').first().click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Ответить' }).click();
      await p.locator('[data-wa-replying]').waitFor();
      check(true, 'PC: a right click answers a message');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03-reply.png` });
      // v1.57 (WhatsApp audit, package 3): WhatsApp Web's keys. Esc by steps — the answer, then the chat.
      await p.keyboard.press('Escape');
      await wait(200);
      check((await p.locator('[data-wa-replying]').count()) === 0 && /\/chat\//.test(p.url()), 'PC v1.57: Esc — the answer goes, the chat stays');
      await p.keyboard.press('Escape');
      await p.locator('[data-wa-none]').waitFor();
      check(!/\/chat\//.test(p.url()), 'PC v1.57: Esc again — the chat closed');
      // Alt+↓ — the chats one after another, the cursor in the message field.
      const ids = await p.locator('.wa-desk-list [data-wa-chat]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wa-chat')));
      await p.keyboard.press('Alt+ArrowDown');
      await p.waitForURL(/\/chat\//);
      await wait(400);
      check(decodeURIComponent(p.url()).includes(ids[0]), 'PC v1.57: Alt+↓ with no chat — the first');
      check(await p.evaluate(() => document.activeElement?.hasAttribute('data-wa-field')), 'PC v1.57: a chat opened — the cursor in its field');
      await p.keyboard.press('Alt+ArrowDown');
      await wait(400);
      check(decodeURIComponent(p.url()).includes(ids[1]), 'PC v1.57: Alt+↓ — the next chat');
      await p.keyboard.press('Alt+ArrowUp');
      await wait(400);
      check(decodeURIComponent(p.url()).includes(ids[0]), 'PC v1.57: Alt+↑ — back up');
      // A letter typed with no field — into the message, not the app's «N» (a new job).
      await p.locator('.wa-list-title').click();
      await p.keyboard.type('no');
      await wait(200);
      check(!p.url().includes('/orders/new') && (await p.locator('[data-wa-field]').inputValue()) === 'no', 'PC v1.57: letters with no field go into the message (N is not a new job)');
      await p.locator('[data-wa-field]').fill('');
      // Ctrl+Alt+/ — the chats' search; Esc clears it.
      await p.keyboard.press('Control+Alt+Slash');
      check(await p.evaluate(() => !!document.activeElement?.closest('.wa-list-search')), 'PC v1.57: Ctrl+Alt+/ — the chats’ search');
      await p.keyboard.type('zzz');
      await p.keyboard.press('Escape');
      check((await p.locator('.wa-list-search input').inputValue()) === '', 'PC v1.57: Esc in the search clears it');
      // ← → outside a field do not leave the chats (they went to the tab beside, v1.43).
      await p.locator('.wa-list-title').click();
      await p.keyboard.press('ArrowLeft');
      await wait(200);
      check(/\/chat\//.test(p.url()), 'PC v1.57: ← outside a field stays in the chat');
      // The line between the list and the chat — pulled, remembered; a double click — as it was.
      const listW = async () => (await p.locator('.wa-desk-list').boundingBox()).width;
      const w0 = await listW();
      const line = await p.locator('[data-wa-list-line]').boundingBox();
      await p.mouse.move(line.x + 0.5, line.y + 300);
      await p.mouse.down();
      await p.mouse.move(line.x + 60, line.y + 300, { steps: 4 });
      await p.mouse.move(line.x + 120.5, line.y + 300, { steps: 4 });
      await p.mouse.up();
      await wait(200);
      const w1 = await listW();
      check(Math.abs(w1 - w0 - 120) < 4 && Number(await p.evaluate(() => localStorage.getItem('mygarage.waList'))) === Math.round(w1), 'PC v1.57: the list’s edge pulled 120 px, kept on this computer');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03b-wider.png` });
      await p.locator('[data-wa-list-line]').dblclick();
      await wait(200);
      check(Math.abs((await listW()) - w0) < 2 && (await p.evaluate(() => localStorage.getItem('mygarage.waList'))) === null, 'PC v1.57: a double click — the usual width');
      // «?» — the keys, WhatsApp's among them.
      await p.locator('.wa-list-title').click();
      await p.keyboard.press('Shift+Slash');
      await p.locator('.desk-keys-group', { hasText: 'WhatsApp' }).waitFor();
      check(true, 'PC v1.57: «?» lists WhatsApp’s keys');
      // v1.70 (PC audit М2): the search's two keys are «Ctrl + Alt + / или /», not «/ /».
      // (`.desk-keys-group` is only the «WhatsApp» heading: the rows are the window's.)
      const waKeysText = (await p.locator('.desk-keys').innerText()).replace(/\s+/g, ' ');
      check(/\/\s*или\s*\//.test(waKeysText), `PC М2: «Ctrl + Alt + / или /» («${waKeysText.slice(0, 240)}»)`);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03c-keys.png` });
      await p.keyboard.press('Escape');
      await wait(300);
      // Ctrl+Shift+U — the open chat marked unread, closed.
      const openNow = decodeURIComponent(p.url().split('/chat/')[1]);
      await p.locator('[data-wa-field]').click();
      await p.keyboard.press('Control+Shift+KeyU');
      await p.locator('[data-wa-none]').waitFor();
      check(await p.evaluate((id) => JSON.parse(localStorage.getItem('mygarage.wa.unreadMarks') || '[]').includes(id), openNow), 'PC v1.57: Ctrl+Shift+U — marked unread, the chat closed');
      // v1.60.1 (feedback #44): the tabs are «Клиенты · Поставщики · Личные · Работа» — no «Непрочитанные» (e2e/v1601.cjs).
      check((await p.locator('[data-wa-chips] [data-wa-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wa-tab')))).join() === 'customers,suppliers,personal,work', 'PC v1.60.1: four tabs, «Работа» last');
      await p.locator('[data-wa-tab="customers"]').click();
      await wait(300);
      // A draft: typed and not sent — said in the chat's row when another is open.
      const firstId = await p.locator('.wa-desk-list .wa-chats [data-wa-chat]').first().getAttribute('data-wa-chat');
      await p.locator(`.wa-desk-list [data-wa-chat="${firstId}"]`).click();
      await p.locator('[data-wa-field]').fill('Will call you back');
      await wait(500);
      await p.keyboard.press('Escape');
      await p.locator('[data-wa-none]').waitFor();
      await wait(300);
      check((await p.locator(`.wa-desk-list .list-row:has([data-wa-chat="${firstId}"]) [data-wa-draft]`).innerText()).includes('Will call you back'), 'PC v1.57.1: a draft is said in the chat’s row');
      await p.locator(`.wa-desk-list [data-wa-chat="${firstId}"]`).click();
      await p.locator('[data-wa-field]').fill('');
      await wait(400);
      await p.keyboard.press('Escape');
      // A right click on a chat — its own menu (WhatsApp Web's), not the tabs' one.
      await p.locator(`.wa-desk-list [data-wa-chat="${firstId}"]`).click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Без звука' }).waitFor();
      check((await p.getByRole('menuitem', { name: 'Открыть в новой вкладке' }).count()) === 1 && (await p.getByRole('menuitem', { name: 'В архив' }).count()) === 1, 'PC v1.57.1: a right click on a chat — its menu: mute, archive… and a new tab');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03d-chat-menu.png` });
      await p.getByRole('menuitem', { name: 'Без звука' }).click();
      await p.waitForFunction((id) => window.__wa.asked.some((a) => a.path === 'chat-op' && a.body.chat === id && a.body.op === 'mute'), firstId);
      check(true, 'PC v1.57.1: «Без звука» asks WhatsApp');
      await p.locator(`.wa-desk-list [data-wa-chat="${firstId}"]`).click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Со звуком' }).click();
      // The archive: a row while something is in it; in it, WhatsApp's archived chats.
      await p.locator('[data-wa-archive="open"] .list-row').click();
      await p.locator('.wa-row-name', { hasText: 'Archived one' }).waitFor();
      check(true, 'PC v1.57.1: «Архив» — WhatsApp’s archived chats');
      // (A second click on the same spot at once is the app's double tap — dropped: ui/tapGuard.ts.)
      await wait(700);
      await p.locator('[data-wa-archive="back"] .list-row').click();
      await p.locator('[data-wa-archive="open"]').waitFor();
      await wait(300);
      // The search — both sides at once (a group of «Личные» found too) and the messages' words under the chats.
      await p.keyboard.press('Control+Alt+Slash');
      await p.keyboard.type('brake');
      await p.locator('[data-wa-found] .list-row').first().waitFor({ timeout: 5000 });
      check((await p.locator('[data-wa-found] .wa-found-hit').first().innerText()).toLowerCase() === 'brake', 'PC v1.57.1: the search finds the messages’ words, the words marked');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03e-found.png` });
      await p.locator('[data-wa-found] .list-row').first().click();
      await p.waitForURL(/\/chat\//);
      check(true, 'PC v1.57.1: a found message — its chat');
      await p.locator('.search-field input').first().fill('Garage team');
      await wait(400);
      check((await p.locator('.wa-desk-list .wa-row-name', { hasText: 'Garage team' }).count()) === 1, 'PC v1.57.1: a search goes through «Личные» too, no extra click');
      await p.locator('.search-field input').first().fill('');
      // v1.58.1 (the WhatsApp audit, package 4): the chat's head and the panel beside it.
      const chatA = await p.evaluate(() => window.__wa.chats[0].id);
      const chatS = await p.evaluate(() => window.__wa.chats.find((c) => c.name === 'Parts seller').id);
      await p.locator(`.wa-desk-list [data-wa-chat="${chatA}"]`).click();
      await p.locator('[data-wa-head-tools] [data-wa-head-search]').waitFor();
      check((await p.locator('[data-wa-head-tools] [data-wa-head-more]').count()) === 1, 'PC v1.58.1: the chat’s head — search and «⋮» on its right');
      await p.evaluate((id) => (window.__wa.presence = { [id]: { online: true, typing: 'typing' } }), chatA);
      await p.waitForFunction(() => /печатает/.test(document.querySelector('.wa-chat-head .wa-head-line')?.textContent ?? ''), null, { timeout: 8000 });
      check(true, 'PC v1.58.1: «печатает…» under the name while WhatsApp says so');
      await p.evaluate((id) => (window.__wa.presence = { [id]: { online: true, typing: null } }), chatA);
      await p.waitForFunction(() => /в сети/.test(document.querySelector('.wa-chat-head .wa-head-line')?.textContent ?? ''), null, { timeout: 8000 });
      check(true, 'PC v1.58.1: «в сети» before the line, after it');
      await p.evaluate(() => (window.__wa.presence = {}));
      // М1: the contact's card — a panel beside the chat, the chat still there and working.
      await p.locator('.wa-chat-head [data-wa-head]').click();
      await p.locator('[data-wa-side] [data-wa-side-media] [data-wa-side-tile]').first().waitFor({ timeout: 8000 });
      const widths = await p.evaluate(() => ({ col: document.querySelector('.wa-chat-col').getBoundingClientRect().width, side: document.querySelector('[data-wa-side]').getBoundingClientRect().width, field: !!document.querySelector('.wa-chat-col [data-wa-field]') }));
      check(widths.col > 400 && widths.side >= 320 && widths.field, `PC v1.58.1: the card beside the chat (chat ${Math.round(widths.col)} px, panel ${Math.round(widths.side)} px), the field still there`);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03f-contact-panel.png` });
      // М4: a photo of the panel — the viewer; Esc closes it, not the panel.
      await p.locator('[data-wa-side-media] [data-wa-side-tile]').first().click();
      await p.locator('.viewer').waitFor();
      await p.keyboard.press('Escape');
      await p.locator('.viewer').waitFor({ state: 'detached' });
      check((await p.locator('[data-wa-side]').count()) === 1, 'PC v1.58.1: a photo of the panel opens in the viewer; Esc closes the viewer, the panel stays');
      // М3: documents and links of the chat.
      await p.locator('[data-wa-side-media] [role="radio"], [data-wa-side-media] [role="tab"]').nth(1).click();
      await p.locator('[data-wa-side-doc]', { hasText: 'QUO-2026-351.pdf' }).waitFor();
      await p.locator('[data-wa-side-media] [role="radio"], [data-wa-side-media] [role="tab"]').nth(2).click();
      check((await p.locator('[data-wa-side-media] .wa-side-link', { hasText: 'maps.app.goo.gl' }).count()) === 1, 'PC v1.58.1: the chat’s documents and links in the card');
      // The panel stays as another chat is chosen (as WhatsApp Web's).
      await p.locator('[data-wa-tab="suppliers"]').click();
      await p.locator(`.wa-desk-list [data-wa-chat="${chatS}"]`).click();
      await p.waitForFunction((id) => decodeURIComponent(location.hash).includes(id), chatS);
      check((await p.locator('[data-wa-side]').count()) === 1, 'PC v1.58.1: the panel stays open as another chat is chosen');
      // П1: Ctrl+Shift+F — the chat's own search; a match — the chat goes to it and lights it.
      await p.locator('[data-wa-field]').click();
      await p.keyboard.press('Control+Shift+KeyF');
      await p.locator('[data-wa-side] .search-field input').waitFor();
      await p.keyboard.type('original');
      await p.locator('[data-wa-side-hit]').first().waitFor({ timeout: 5000 });
      check(await p.evaluate((id) => window.__wa.asked.some((a) => a.path === 'search' && a.query.chat === id), chatS), 'PC v1.58.1: Ctrl+Shift+F — the search of this chat only');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-03g-chat-search.png` });
      await p.locator('[data-wa-side] .list-row').first().click();
      await p.locator('.wa-desk-chat [data-flash]').waitFor({ timeout: 5000 });
      check(true, 'PC v1.58.1: a match — the chat goes to the message and lights it');
      await p.locator('[data-wa-side] .search-field input').click();
      await p.keyboard.press('Escape');
      await p.locator('[data-wa-side]').waitFor({ state: 'detached' });
      check(/\/chat\//.test(p.url()), 'PC v1.58.1: Esc closes the panel first, the chat stays');
      await p.locator('[data-wa-head-more]').click();
      await p.getByRole('menuitem', { name: 'Закрыть чат' }).waitFor();
      check((await p.getByRole('menuitem', { name: 'Без звука' }).count()) === 1 && (await p.getByRole('menuitem', { name: 'Закрыть чат' }).count()) === 1, 'PC v1.58.1: «⋮» of the head — mute, close the chat…');
      await p.keyboard.press('Escape');
      await wait(400);
      await p.keyboard.press('Escape');
      await p.locator('[data-wa-none]').waitFor();
      // Another chat: the group, with who wrote — a group the garage does not write to: in the whole list (v0.81, «Только
      // гараж» off).
      await p.locator('.search-field input').first().fill('Garage team');
      // v1.57.1: on a PC the search goes through «Личные» too (it was «Ещё в личных · N» first, 02/12).
      await p.locator('.wa-row-name', { hasText: 'Garage team' }).click();
      await p.locator('.wa-author').first().waitFor();
      check((await p.locator('.wa-author').first().innerText()) === 'Rashid', 'PC: in a group a run of messages says who wrote it');
      await wait(500);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-04-group.png` });
      await p.goto(BASE + '#/whatsapp/setup');
      await p.locator('[data-wa-state="ready"]').waitFor();
      await wait(400);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-05-setup.png` });
      check((await p.locator('.desk-nav-item', { hasText: 'WhatsApp' }).count()) === 1, 'PC: WhatsApp is in the side menu');
      // v1.70 (PC audit W3): the state card as wide as the groups under it; the export's steps say the file comes over to the PC.
      const setupWidths = await p.evaluate(() => [document.querySelector('.wa-state'), document.querySelector('.ios-group, .row-group, [data-row-group]')].map((el) => (el ? Math.round(el.getBoundingClientRect().width) : 0)));
      check(setupWidths[0] > 0 && Math.abs(setupWidths[0] - setupWidths[1]) <= 2, `PC W3: «Связан» as wide as the groups (${setupWidths.join(' · ')})`);
      if (scheme === 'light') {
        check(await p.getByText(/затем перешлите файл на компьютер/).first().isVisible(), 'PC W3: the export says to send the file over to the PC');
        // W1: «Помнить „нет в наличии“» — whole words of days.
        await p.goto(BASE + '#/whatsapp/auto?tab=suppliers');
        await p.locator('[data-wa-auto="ask-no-days:3"]').waitFor();
        const noDays = [await p.locator('[data-wa-auto="ask-no-days:3"]').innerText(), await p.locator('[data-wa-auto="ask-no-days:14"]').innerText()];
        check(noDays[0] === '3 дня' && noDays[1] === '14 дней', `PC W1: «3 дня · 7 дней · 14 дней» (${noDays.join(' · ')})`);
      }

      // v0.80: on WhatsApp the side menu is put away by a button — the chats get the whole window — and brought back.
      await p.goto(BASE + '#/whatsapp');
      await p.locator('[data-wa-chat]').first().waitFor();
      await p.locator('.search-field input').first().fill('');
      await p.keyboard.press('Escape');
      await p.mouse.move(900, 450);
      await p.locator('[data-wa-tab="customers"]').click();
      await wait(300);
      // The customer's chat by its name: an unread new number comes first in «Клиенты» (audit W3).
      const custName = await p.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const { waDigits } = await import('/src/domain/whatsapp.ts');
        const c = (await db.customers.toArray()).filter((x) => waDigits(x.whatsapp || x.phone) && x.preferredChannel !== 'telegram').sort((a, b) => a.name.localeCompare(b.name));
        return (c[0].type === 'company' && c[0].companyName) || c[0].name;
      });
      // v1.57 (WhatsApp audit Р1–Р3): the menu a strip of icons, no screen bar — the chats are the window.
      check(((await p.locator('.desk-side').boundingBox())?.width ?? 999) < 70, 'PC v1.57: on WhatsApp the menu is a strip of icons');
      const frame = await p.locator('.wa-desk').boundingBox();
      check(!!frame && frame.x < 90 && frame.y < 20 && frame.width > 1300 && frame.y + frame.height > 880, 'PC v1.57: … the chats from the window’s top to its foot, edge to edge');
      check(!(await p.locator('.desk-bar').isVisible()), 'PC v1.57: no screen bar over the chats');
      // v1.60.1 (feedback #43): the mouse over the strip does not open it over the chats — the icon's name is said beside it.
      await p.locator('.desk-side .desk-nav-item').first().hover();
      await wait(900);
      check(((await p.locator('.desk-side').boundingBox())?.width ?? 999) < 70, 'PC v1.60.1: the mouse over the strip leaves it a strip');
      const railTip = await p.evaluate(() => { const t = document.querySelector('.desk-tip[data-on]'); return t ? { side: t.getAttribute('data-side'), text: t.textContent } : null; });
      check(!!railTip && railTip.side === 'right' && !!railTip.text, 'PC v1.60.1: … its name beside the icon');
      check(Math.abs(((await p.locator('.wa-desk').boundingBox())?.x ?? 0) - frame.x) < 1, 'PC v1.57: … the chats do not move');
      await p.mouse.move(900, 450);
      await wait(500);
      await p.locator('.wa-desk-list .wa-row-name', { hasText: custName }).first().click();
      await p.locator('[data-wa-list]').waitFor();
      await wait(700);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-06-menu-away.png` });
      // «＋» of a customer's chat: a menu where it is — files, the customer's jobs, a new job.
      // v1.58.2 (В2): «＋» — only what is attached; the job's actions — the car in the chat's head.
      await p.locator('[data-wa-plus]').click();
      await p.getByRole('menuitem', { name: 'Документ' }).waitFor();
      check((await p.getByRole('menuitem', { name: 'Фото и видео' }).count()) === 1 && (await p.getByRole('menuitem', { name: 'Новый заказ' }).count()) === 0, 'PC v1.58.2: «＋» — a document, photos and videos only');
      await p.keyboard.press('Escape');
      await wait(300);
      check((await p.locator('[data-wa-camera]').count()) === 0, 'PC v1.58.2: no camera beside the field');
      await p.locator('[data-wa-head-quick]').click();
      await p.getByRole('menuitem', { name: 'Новый заказ' }).waitFor();
      await wait(300);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-07-quick.png` });
      await p.keyboard.press('Escape');
      // v0.80.3: «Переслать» on a message — a customer's goes with a line saying whose it is.
      await p.locator('.note-row[data-in] .wa-bubble').first().click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Переслать' }).click();
      await p.locator('[data-chat-picker] .list-row').first().waitFor();
      const before7 = await p.evaluate(() => window.__wa.asked.length);
      await p.locator('[data-chat-picker] .list-row').first().click();
      // v1.18.7 (stress audit Е): the chat picked is named first; «Переслать» — the second tap — sends.
      await p.locator('[data-chat-confirm]').waitFor();
      await wait(300);
      check(!(await p.evaluate((n) => window.__wa.asked.slice(n).some((a) => a.path === 'send' || a.path === 'forward'), before7)), 'PC v1.18.7: a chat picked — nothing forwarded before «Переслать»');
      await p.locator('[data-chat-confirm]').click();
      await p.getByText(/^Переслано/).first().waitFor({ timeout: 20000 });
      const went7 = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send' || a.path === 'forward'), before7);
      check(went7.length === 2 && went7[0].path === 'send' && /^From customer .+ \(\+971/.test(went7[0].body.text) && went7[1].path === 'forward' && /^false_/.test(went7[1].body.id) && went7[1].body.to === went7[0].body.chat, 'PC v0.80.3: a customer’s message forwarded — the line whose it is, then the message itself');
      // v0.83: «Удалить у всех» on a message of ours — asked first, then the server is asked to take it back.
      await p.locator('.note-row:not([data-in]) .wa-bubble').last().click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Удалить у всех' }).click();
      const before8 = await p.evaluate(() => window.__wa.asked.length);
      await p.getByRole('dialog').getByRole('button', { name: 'Удалить у всех' }).click();
      await p.getByText('Удалено у всех').first().waitFor({ timeout: 10000 });
      const went8 = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'delete'), before8);
      check(went8.length === 1 && !!went8[0].body.id, 'PC v0.83: «Удалить у всех» — confirmed, then the server takes the message back');

      // v1.58.2 (the WhatsApp audit, packages 5–7).
      check(/^\(\d+\+?\) /.test(await p.title()), `PC v1.58.2: the window's title begins with the unread (${await p.title()})`);
      const before9 = await p.evaluate(() => window.__wa.asked.length);
      const theirs9 = p.locator('.note-row[data-in]').last();
      await theirs9.locator('.wa-bubble').hover();
      await theirs9.locator('[data-wa-react-btn]').click();
      await theirs9.locator('[data-wa-react="👍"]').click();
      await theirs9.locator('[data-wa-reacts]').waitFor();
      const r9 = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'react'), before9);
      check(r9.length === 1 && r9[0].body.emoji === '👍', 'PC v1.58.2: the smiley beside a bubble — a reaction by one click, under the bubble');
      // v1.93: a tap on the reaction — who put it (nothing put by that tap); ours taken back from there.
      await theirs9.locator('.wa-react-chip').first().click();
      await p.locator('[data-wa-reactor-me]').waitFor();
      const reacts9 = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'react').length, before9);
      check(reacts9 === 1 && (await p.locator('.wa-reactor').count()) === 2 && (await p.locator('.wa-reactor-name', { hasText: 'Rashid' }).count()) === 1, 'PC v1.93: a tap on a reaction — who reacted (nothing put by the tap)');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08r-reactors.png` });
      await p.locator('[data-wa-reactor-me]').click();
      await theirs9.locator('[data-wa-reacts]').waitFor({ state: 'detached' });
      check((await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'react').pop()?.body.emoji, before9)) === '', 'PC v1.93: … ours taken back from the list');
      // v1.93: his frequent phrases over the empty field — a click sends it as it is.
      const qr = p.locator('[data-wa-quick-replies]');
      await qr.waitFor({ timeout: 10_000 });
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08q-quick-replies.png` });
      const beforeQ = await p.evaluate(() => window.__wa.asked.length);
      await qr.locator('[data-wa-quick-reply]', { hasText: 'Ok, will check' }).click();
      await wait(400);
      const sentQ = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send').map((a) => a.body.text), beforeQ);
      check(sentQ.includes('Ok, will check and call you back'), 'PC v1.93: a quick reply — sent at one click, as he writes it');
      // v1.93: «/» — the garage's place: the command over the field, its window — nothing goes by itself.
      const beforeS = await p.evaluate(() => window.__wa.asked.length);
      await p.locator('[data-wa-field]').click();
      await p.locator('[data-wa-field]').type('/');
      await p.locator('[data-wa-slash-place]').waitFor();
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08s-slash.png` });
      await p.locator('[data-wa-slash-place]').click();
      await p.locator('.mantine-Modal-title', { hasText: /Локация|Location/ }).waitFor();
      await p.waitForFunction(() => !document.querySelector('[data-wa-place-send]')?.hasAttribute('disabled'), null, { timeout: 5000 });
      await wait(250);
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08p-place.png` });
      const sentS = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'send' || a.path === 'file' || a.path === 'place').length, beforeS);
      check(sentS === 0 && (await p.locator('[data-wa-field]').inputValue()) === '', 'PC v1.93: «/» — the garage’s place window, the field empty, nothing sent');
      await p.keyboard.press('Escape');
      await wait(300);
      // В1: emoji — the panel and «:слово».
      const fieldPc = p.locator('[data-wa-field]');
      await p.locator('[data-wa-emoji]').click();
      await p.locator('[data-wa-emoji-panel]').waitFor();
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08a-emoji.png` });
      await p.locator('[data-wa-emoji-q]').fill('машина');
      await p.locator('[data-wa-emoji-cell="🚗"]').click();
      await p.keyboard.press('Escape');
      await wait(200);
      await fieldPc.click();
      await fieldPc.press('End');
      await p.keyboard.type(' :огон');
      await p.locator('[data-wa-colon]').waitFor();
      await p.keyboard.press('Tab');
      check((await fieldPc.inputValue()) === '🚗 🔥', `PC v1.58.2: the emoji panel and «:огон» + Tab (${await fieldPc.inputValue()})`);
      // В7: Ctrl+B — the words marked bold.
      await fieldPc.fill('срочно');
      await fieldPc.press('Control+a');
      await fieldPc.press('Control+b');
      check((await fieldPc.inputValue()) === '*срочно*', 'PC v1.58.2: Ctrl+B marks the words bold, as WhatsApp');
      // В3: our message sent, ↑ in the empty field — edited.
      await fieldPc.fill('Будет готово в 5');
      await fieldPc.press('Enter');
      await wait(600);
      await fieldPc.press('ArrowUp');
      await p.locator('[data-wa-editing]').waitFor();
      await wait(150); // (the field takes the message's words a moment after)
      await fieldPc.fill('Будет готово в 6');
      const before10 = await p.evaluate(() => window.__wa.asked.length);
      await fieldPc.press('Enter');
      await p.locator('.wa-edited').first().waitFor();
      const e10 = await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'edit'), before10);
      check(e10.length === 1 && e10[0].body.text === 'Будет готово в 6', 'PC v1.58.2: ↑ in an empty field — our last message edited, «изменено» on it');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08-react-edit.png` });
      // В4: the microphone by a click — recording at once, locked.
      await p.locator('[data-wa-mic]').click();
      await p.locator('[data-wa-rec-locked]').waitFor();
      check(true, 'PC v1.58.2: a click on the microphone records at once — 🗑 · ■ · ➤');
      await p.locator('[data-wa-rec-drop]').click();
      await p.locator('[data-wa-rec-locked]').waitFor({ state: 'detached' });
      // П5: messages picked with ticks — «Удалить» for me, asked first.
      await p.locator('.note-row[data-in] .wa-bubble').first().click({ button: 'right' });
      await p.getByRole('menuitem', { name: 'Выбрать', exact: true }).click();
      await p.locator('[data-wa-select-bar]').waitFor();
      await p.locator('.note-row[data-in]').nth(1).click();
      check((await p.locator('.note-row[data-selected]').count()) === 2, 'PC v1.58.2: «Выбрать» — messages picked with ticks');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-09-select.png` });
      const before11 = await p.evaluate(() => window.__wa.asked.length);
      await p.locator('[data-wa-select-del]').click();
      await p.getByRole('dialog').getByRole('button', { name: 'Удалить у себя' }).click();
      await p.locator('[data-wa-select-bar]').waitFor({ state: 'detached' });
      await wait(400);
      check((await p.evaluate((n) => window.__wa.asked.slice(n).filter((a) => a.path === 'delete-me').length, before11)) === 2, 'PC v1.58.2: … «Удалить у себя» — asked first, then one by one');
      await p.goto(BASE + '#/');
      await p.locator('.desk-side').waitFor();
      check(await p.locator('.desk-side').isVisible(), 'PC v0.80: other screens keep their side menu');
      // v1.88 (note #68): the strip on every screen by default; its own button opens it to its words — there, not over the chats.
      check(((await p.locator('.desk-side').boundingBox())?.width ?? 999) < 70, 'PC v1.88: … a strip there too by default');
      await p.locator('[data-side-toggle]').click();
      check(((await p.locator('.desk-side').boundingBox())?.width ?? 0) > 200, 'PC v1.88: … opened by its button to its full width');
      await p.goto(BASE + '#/whatsapp');
      await p.locator('.desk-side').waitFor();
      check(((await p.locator('.desk-side').boundingBox())?.width ?? 999) < 70 && (await p.locator('[data-side-toggle]').count()) === 0, 'PC v1.88: … the chats keep the strip, no button there');
      await p.goto(BASE + '#/');
      await p.locator('[data-side-toggle]').click();

      // v0.80: a card's «WhatsApp» (right click on the board) opens the chat in the app.
      await p.goto(BASE + '#/');
      await p.locator('article.dcard').first().waitFor();
      await wait(600);
      const cards = p.locator('article.dcard');
      let opened = false;
      for (let i = 0; i < (await cards.count()) && !opened; i++) {
        await cards.nth(i).click({ button: 'right' });
        const item = p.getByRole('menuitem', { name: 'WhatsApp' });
        if (await item.isVisible().catch(() => false)) {
          await item.click();
          opened = true;
        } else await p.keyboard.press('Escape');
      }
      check(opened, 'PC v0.80: a card with a customer’s number has «WhatsApp» in its menu');
      await p.waitForURL(/#\/whatsapp\/chat\//, { timeout: 15000 });
      check(true, 'PC v0.80: the card’s «WhatsApp» opens the chat in the app, not WhatsApp outside');

      // v0.80.3: a second tab beside the screen — the whole app in it (the board, search, a new job…), its own «×».
      const pcJob = await p.evaluate(async () => {
        const { db } = await import('/src/db/db.ts');
        const o = (await db.orders.toArray()).find((x) => !['closed', 'cancelled'].includes(x.stage));
        return o.id;
      });
      await p.goto(BASE + `#/orders/${pcJob}`);
      await p.locator('[data-twin-btn]').click();
      const side = p.locator('.desk-twin-pane[data-pane="side"]');
      await side.locator('[data-pane-page="board"]').waitFor();
      check(await side.locator('[data-twin-place="/search"]').isVisible(), 'PC v0.80.3: the second tab opens on the board, its places at hand');
      await side.locator('[data-twin-place="/search"]').click();
      await side.locator('[data-pane-page="search"]').waitFor();
      await side.locator('[data-twin-place="/orders/new"]').click();
      await side.locator('[data-pane-page="new"]').waitFor();
      await side.getByLabel('Номер').fill('27183');
      await side.getByRole('button', { name: 'Принять' }).click();
      await side.locator('[data-pane-page="job"]').waitFor({ timeout: 15000 });
      await wait(900);
      check(p.url().includes(`/orders/${pcJob}`) && (await p.locator('.desk-twin-pane[data-pane="main"] .desk-title').isVisible()) && (await side.locator('.desk-title').innerText()).length > 0, 'PC v0.80.3: a new job taken in in the second tab, the first job stays — both on the screen');
      check(await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2), 'PC v0.80: the window does not scroll — each pane does');
      check(await p.evaluate(() => [...document.querySelectorAll('.desk-twin-pane')].every((el) => el.scrollWidth <= el.clientWidth + 1)), 'PC v0.80.3: no pane scrolls sideways');
      await p.screenshot({ path: `${OUT}/pc-${scheme}-08-twin.png` });
      // The keys act in the pane last clicked: «1» — work on that job only.
      await side.locator('.desk-title').click();
      await p.keyboard.press('1');
      await p.locator('.mantine-Modal-content').first().waitFor();
      await wait(400);
      check((await p.locator('.mantine-Modal-content').count()) === 1, 'PC v0.80: «1» opens one sheet — in the pane last clicked');
      await p.keyboard.press('Escape');
      await wait(500);
      // The window's own screen goes elsewhere — the second tab stays.
      await p.locator('.desk-nav-item', { hasText: 'Клиенты' }).click();
      await p.locator('.desk-twin-pane[data-pane="main"] [data-pane-page], .desk-twin-pane[data-pane="main"]').first().waitFor();
      await wait(600);
      check(await side.locator('[data-pane-page="job"]').isVisible(), 'PC v0.80.3: the window’s screen changed — the second tab stays as it was');
      await side.locator('[data-twin-close]').click();
      await p.locator('.desk-twin').waitFor({ state: 'detached' });
      check(p.url().includes('/customers'), 'PC v0.80.3: «×» closes the second tab, the window’s screen stays');
    }
    await desk.close();
  }

  await browser.close();
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error(`whatsapp e2e: ${errors.length} error(s) in the page`);
  }
  console.log('WHATSAPP E2E OK');
})().catch(async (e) => {
  console.error(e);
  // Where it stopped, as a picture.
  await current?.screenshot({ path: OUT + '/failed.png' }).catch(() => undefined);
  process.exit(1);
});
