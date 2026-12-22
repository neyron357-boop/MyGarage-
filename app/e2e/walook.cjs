const { chromium, webkit } = require('playwright');
const fs = require('fs');
const path = require('path');
/*
 * How the garage's WhatsApp looks (v1.83): its screens with a dense, believable day in them — a server played in the page
 * (nobody's chats, every name, number and word here is made up), a phone and a PC, light and dark. Only screenshots — the
 * behaviour is checked by whatsapp.cjs and v183.cjs.
 *
 *   node e2e/walook.cjs [outDir]      BASE_URL, SCHEMES=light,dark  WHERE=phone,desk  ONLY=<part of a shot's name>  ENGINE=webkit
 */
const OUT = process.argv[2] || path.join(__dirname, '..', 'test-results', 'walook');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const SCHEMES = (process.env.SCHEMES || 'light,dark').split(',');
const WHERE = (process.env.WHERE || 'phone,desk').split(',');
const ONLY = process.env.ONLY || '';
if (require.main === module) fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  if (process.env.ENGINE === 'webkit') return webkit.launch();
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** In the page: the server's part. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { waDigits } = await import('/src/domain/whatsapp.ts');
    const load = (src) =>
      new Promise((ok) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = () => ok(null);
        im.src = src;
      });
    /** A photo cut to a shape from a car's picture; its small copy as WhatsApp sends it. */
    const photo = async (car, w, h, zoom = 1, dx = 0.5, dy = 0.5) => {
      const im = await load(`/cars/${car}.jpg`);
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = c.getContext('2d');
      const k = Math.max(w / im.width, h / im.height) * zoom;
      g.drawImage(im, (w - im.width * k) * dx, (h - im.height * k) * dy, im.width * k, im.height * k);
      const s = Object.assign(document.createElement('canvas'), { width: Math.round((w / Math.max(w, h)) * 40), height: Math.round((h / Math.max(w, h)) * 40) });
      s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
      return { url: c.toDataURL('image/jpeg', 0.86), thumb: s.toDataURL('image/jpeg', 0.6).split(',')[1], w, h };
    };
    const face = async (car, dx, dy, zoom) => (await photo(car, 120, 120, zoom, dx, dy)).url;
    /** A sound with the shape of speech (the bars are read from it). */
    const speech = (sec) => {
      const rate = 8000;
      const n = rate * sec;
      const b = new DataView(new ArrayBuffer(44 + n * 2));
      const s = (o, x) => [...x].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
      s(0, 'RIFF');
      b.setUint32(4, 36 + n * 2, true);
      s(8, 'WAVEfmt ');
      b.setUint32(16, 16, true);
      b.setUint16(20, 1, true);
      b.setUint16(22, 1, true);
      b.setUint32(24, rate, true);
      b.setUint32(28, rate * 2, true);
      b.setUint16(32, 2, true);
      b.setUint16(34, 16, true);
      s(36, 'data');
      b.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        const word = Math.max(0, Math.sin(t * 5.1) * Math.sin(t * 1.7 + 1) + 0.25 * Math.sin(t * 13));
        b.setInt16(44 + i * 2, Math.sin(t * 900) * word * 22000, true);
      }
      return URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }));
    };
    const customers = (await db.customers.toArray()).filter((c) => waDigits(c.whatsapp || c.phone)).sort((a, b) => a.name.localeCompare(b.name));
    const suppliers = (await db.suppliers.toArray()).filter((s) => waDigits(s.phone)).sort((a, b) => a.name.localeCompare(b.name));
    const staff = (await db.employees.toArray()).filter((e) => waDigits(e.phone));
    const ME = '971500000001';
    // A fixed moment of the day: the same pictures at any hour (Dubai, 14:40 of the day the page stands at).
    const now = Date.now();
    const min = 60_000;
    const lid = (n) => `5551234567${String(n).padStart(4, '0')}@lid`;
    const files = {};
    const avatars = {};
    let n = 0;
    const msg = (chat, over) => {
      const m = { id: `${over.me ? 'true' : 'false'}_${chat}_M${++n}`, chat, t: now, me: false, type: 'chat', text: '', ack: 0, ...over };
      if (over.src) files[m.id] = over.src;
      delete m.src;
      return m;
    };
    const img = (p, size = 210_000) => ({ type: 'image', src: p.url, file: { mime: 'image/jpeg', size, w: p.w, h: p.h, thumb: p.thumb, here: true } });
    const C = lid(1);
    const S = lid(2);
    const G = '120363000000000001@g.us';
    const G2 = '120363000000000002@g.us';
    const P = lid(30);
    const front = await photo('toyota-camry', 1280, 960);
    const side = await photo('toyota-camry', 960, 1280, 1.5, 0.3, 0.6);
    const wheel = await photo('toyota-camry', 960, 960, 3.2, 0.22, 0.78);
    const rear = await photo('nissan-patrol', 1280, 720, 1.4, 0.7, 0.5);
    const part = await photo('ford-mustang', 960, 1280, 3, 0.2, 0.8);
    const part2 = await photo('honda-accord', 1200, 900, 2.6, 0.8, 0.75);
    const speechUrl = { 14: speech(14), 37: speech(37), 6: speech(6), 72: speech(72) };
    const voice = (sec, me, t, ack) => ({ me, t, ack, type: 'ptt', src: speechUrl[sec], file: { mime: 'audio/wav', sec, here: true } });
    const day = 24 * 60 * min;
    const messages = {
      [C]: [
        msg(C, { t: now - 2 * day - 190 * min, text: 'Good morning. My Camry makes a noise when I brake, can you check it today?' }),
        msg(C, { t: now - 2 * day - 188 * min, me: true, text: 'Good morning Ahmed. Yes, bring it before 11', ack: 3 }),
        msg(C, { t: now - 2 * day - 187 * min, text: '👍' }),
        msg(C, { t: now - day - 150 * min, me: true, text: '*Estimate 351 · Toyota Camry 2019*\n\n1. FRONT BRAKE PADS — 450.00\n2. FRONT DISCS — 620.00\n3. LABOUR CHARGE: FRONT BRAKE PADS, DISCS — 180.00\n\nTotal: *1,312.50 AED* (VAT included)\nShall we start?', ack: 3 }),
        msg(C, { t: now - day - 149 * min, me: true, type: 'document', ack: 3, file: { mime: 'application/pdf', name: 'QUO-2026-351.pdf', size: 84_200, here: true } }),
        msg(C, { t: now - day - 120 * min, text: 'Is the price with the discs? Last time I changed only the pads and it was cheaper. Please check if the old discs can be turned, I do not want to pay for new ones if it is not needed.', quote: { id: `M${n - 1}`, type: 'chat', text: '*Estimate 351 · Toyota Camry 2019* 1. FRONT BRAKE PADS — 450.00 2. FRONT DISCS — 620.00', me: true } }),
        msg(C, { t: now - day - 118 * min, ...voice(14, false, now - day - 118 * min) }),
        msg(C, { t: now - day - 100 * min, me: true, ...img(wheel), text: 'The disc is worn under the minimum, it cannot be turned', ack: 3 }),
        msg(C, { t: now - day - 96 * min, text: 'Ok, do it', reacts: [{ e: '👍', n: 1, mine: true }] }),
        msg(C, { t: now - 170 * min, ...img(front) }),
        msg(C, { t: now - 170 * min + 2000, ...img(side) }),
        msg(C, { t: now - 170 * min + 4000, ...img(rear) }),
        msg(C, { t: now - 170 * min + 6000, ...img(part) }),
        msg(C, { t: now - 170 * min + 8000, ...img(part2) }),
        msg(C, { t: now - 168 * min, text: 'This scratch was not there before' }),
        msg(C, { t: now - 160 * min, me: true, ...voice(37, true, now - 160 * min, 4) }),
        msg(C, { t: now - 95 * min, type: 'call_log' }),
        msg(C, { t: now - 60 * min, me: true, type: 'location', text: 'Rukn garage', place: { lat: 25.13, lng: 55.23 }, ack: 3 }),
        msg(C, { t: now - 58 * min, me: true, text: 'Page of your car: https://example.com/car/7Hk2', ack: 3, link: { title: 'Toyota Camry · Q 12345', desc: 'Photos, videos and the estimate of the repair', url: 'https://example.com/car/7Hk2', thumb: front.thumb } }),
        msg(C, { t: now - 22 * min, text: 'Thank you! What time can I collect it?' }),
        msg(C, { t: now - 21 * min, text: 'I finish work at 6' }),
      ],
      [S]: [
        msg(S, { t: now - 200 * min, me: true, text: '*Toyota Camry 2019*\nVIN: 4T1B11HK5KU000000\n\n1. FRONT BRAKE PADS\n2. FRONT DISCS\n3. WHEEL BEARING FRONT LEFT\n\nPrice and availability, please: original / aftermarket?\n\n_MY GARAGE LLC_', ack: 3 }),
        msg(S, { t: now - 196 * min, text: 'Ok checking' }),
        msg(S, { t: now - 171 * min, text: '1 org 380 / copy 210\n2 org 520 pair\n3 na', quote: { id: `M${n - 1}`, type: 'chat', text: 'Toyota Camry 2019 VIN: 4T1B11HK5KU000000 1. FRONT BRAKE PADS', me: true } }),
        msg(S, { t: now - 169 * min, me: true, text: 'Last price for pads original?', ack: 3 }),
        msg(S, { t: now - 164 * min, text: '350 last' }),
        msg(S, { t: now - 163 * min, ...img(part2) }),
        msg(S, { t: now - 160 * min, me: true, text: 'Send pads and discs please', ack: 2 }),
        msg(S, { t: now - 41 * min, type: 'document', file: { mime: 'application/pdf', name: 'Tax invoice 88213 Blue Falcon Auto Parts Trading.pdf', size: 1_240_000, here: true } }),
        msg(S, { t: now - 40 * min, ...voice(6, false, now - 40 * min) }),
      ],
      [G]: [
        msg(G, { t: now - 290 * min, text: 'Camry on the lift', from: { id: 'r@lid', name: 'Rashid', phone: '971559990000' } }),
        msg(G, { t: now - 289 * min, ...img(wheel), text: 'Pads are worn to metal, left side', from: { id: 'r@lid', name: 'Rashid', phone: '971559990000' } }),
        msg(G, { t: now - 280 * min, me: true, text: 'Ok, asking the customer', ack: 3 }),
        msg(G, { t: now - 275 * min, text: 'Patrol ready, tested 12 km', from: { id: 'i@lid', name: 'Imran', phone: '971551112233' }, reacts: [{ e: '👍', n: 2, mine: true }, { e: '🙏', n: 1, mine: false }] }),
        msg(G, { t: now - 30 * min, text: 'Yes boss, 20 minutes', from: { id: 'r@lid', name: 'Rashid', phone: '971559990000' }, quote: { id: `M${n - 1}`, type: 'chat', text: 'Ok, asking the customer', me: true } }),
        msg(G, { t: now - 28 * min, text: 'Who takes the Patrol keys?', from: { id: 'i@lid', name: 'Imran', phone: '971551112233' }, quote: { id: `M${n}`, type: 'chat', text: 'Yes boss, 20 minutes', me: false } }),
        msg(G, { t: now - 27 * min, me: true, text: '@Imran leave them in the office', ack: 2 }),
      ],
      [P]: [msg(P, { t: now - 15 * min, text: 'Купи хлеб по дороге домой' })],
    };
    const lastOf = (m) => ({ id: m.id, t: m.t, me: m.me, type: m.type, text: m.text, ack: m.ack, name: m.file?.name, sec: m.file?.sec, from: m.from?.name });
    const chat = (id, name, phone, over = {}) => ({ id, name, group: id.endsWith('@g.us'), phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const line = (t, text, over = {}) => ({ id: `x${t}`, t, me: false, type: 'chat', text, ack: 0, ...over });
    const chats = [
      chat(C, customers[0]?.name || 'Ahmed', waDigits(customers[0]?.whatsapp || customers[0]?.phone), { unread: 2 }),
      chat(S, 'Blue Falcon Auto Parts', waDigits(suppliers[0]?.phone), {}),
      chat(G, 'Garage team', '', { group: true, unread: 3 }),
      chat(G2, 'Falcon Rent a Car — cars', '', { group: true, t: now - 75 * min, last: line(now - 75 * min, 'INV-2026-344.pdf', { me: true, type: 'document', ack: 2, name: 'INV-2026-344.pdf', text: '' }) }),
      chat(P, 'Дом', '971509000001', {}),
      ...customers.slice(1, 9).map((c, i) => {
        const t = now - [34 * min, 130 * min, 5 * 60 * min, day, day + 200 * min, 3 * day, 6 * day, 12 * day][i];
        const last = [
          line(t, 'Is my car ready? I need it before the weekend, please tell me the final price too'),
          line(t, '', { type: 'ptt', sec: 24, me: true, ack: 4 }),
          line(t, '', { type: 'image' }),
          line(t, 'Your car is ready. Total 890.00 AED', { me: true, ack: 2 }),
          line(t, 'ok thanks'),
          line(t, 'Invoice 338', { type: 'document', me: true, ack: 3, name: 'INV-2026-338.pdf', text: '' }),
          line(t, '', { type: 'revoked' }),
          line(t, 'شكرا جزيلا'),
        ][i];
        return chat(lid(10 + i), c.name, waDigits(c.whatsapp || c.phone), { t, last, unread: [1, 0, 4, 0, 0, 0, 0, 0][i], muted: i === 5 });
      }),
      chat(lid(40), '+971 52 444 0000', '971524440000', { t: now - 12 * min, unread: 1, last: line(now - 12 * min, 'Hello, do you repair gearboxes? Nissan Altima 2018') }),
      ...suppliers.slice(1, 8).map((s, i) => chat(lid(50 + i), s.name, waDigits(s.phone), { t: now - (45 + i * 190) * min, unread: i === 1 ? 2 : 0, last: line(now - (45 + i * 190) * min, ['Available, 260', '', 'Price and availability, please', 'na', 'Tomorrow morning', 'ok', '145 each'][i], i === 1 ? { type: 'ptt', sec: 9 } : i === 2 ? { me: true, ack: 3 } : {}) })),
      ...['Мама', 'Фаррух', 'Школа 5 «Б»', 'Футбол по четвергам', 'Акмал сосед'].map((name, i) => chat(i === 2 || i === 3 ? `12036300000000010${i}@g.us` : lid(70 + i), name, i === 2 || i === 3 ? '' : `97150900010${i}`, { t: now - (80 + i * 260) * min, group: i === 2 || i === 3, unread: i === 2 ? 12 : 0, muted: i === 2, pinned: i === 0, last: line(now - (80 + i * 260) * min, ['Позвони, как освободишься', 'Видео', 'Завтра родительское собрание в 18:00', 'Кто идёт?', 'Спасибо!'][i], { from: i === 2 ? 'Гульнора' : i === 3 ? 'Тимур' : undefined }) })),
      chat(lid(90), 'Archived one', '971508080808', { archived: true, t: now - 30 * day }),
      chat(lid(99), 'You', ME, { self: true, t: now - 400 * min, last: line(now - 400 * min, 'Купить бумагу для принтера', { me: true, ack: 3 }) }),
    ].map((c) => (messages[c.id] ? { ...c, t: messages[c.id].at(-1).t, last: lastOf(messages[c.id].at(-1)) } : c));
    avatars[C] = await face('mercedes-benz-g-class', 0.5, 0.5, 1.4);
    avatars[G] = await face('toyota-land-cruiser', 0.4, 0.5, 1.2);
    avatars[lid(11)] = await face('bmw-x5', 0.5, 0.5, 1.5);
    avatars[lid(52)] = await face('lexus-lx', 0.3, 0.5, 1.6);
    avatars[lid(70)] = await face('mini-cooper', 0.5, 0.5, 1.6);
    await db.settings.update('main', { waAuto: { work: { on: false, to: { chat: G, name: 'Garage team' } } } }).catch(() => undefined);
    void staff;
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: chats.length, unread: 4 };
    const world = { state, chats, messages, C, S, G, P, files, presence: {}, hold: false, asked: [] };
    window.__wa = world;
    setWaTransport(
      async (p, init) => {
        world.asked.push({ path: p, method: init?.method });
        await new Promise((r) => setTimeout(r, 40));
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, ...state };
        if (p === 'chats') return { chats: world.chats, total: world.chats.length, unread: 4 };
        if (p === 'messages') return { messages: [...(world.messages[init.query.chat] ?? [])], more: false };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'search') {
          const q = String(init.query.q).toLowerCase();
          const pool = init.query.chat ? (world.messages[init.query.chat] ?? []) : Object.values(world.messages).flat();
          return { messages: pool.filter((m) => (m.text || '').toLowerCase().includes(q)).sort((a, b) => b.t - a.t) };
        }
        if (p === 'chat-media') return { messages: (world.messages[init.query.chat] ?? []).filter((m) => ['image', 'video', 'document'].includes(m.type) || /https?:/.test(m.text)).reverse() };
        if (p === 'presence') return world.presence[init.query.chat] ?? { online: false, typing: null };
        if (p === 'participants') return { people: [{ id: '971559990000@c.us', name: 'Rashid' }, { id: '971551112233@c.us', name: 'Imran' }] };
        if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
        if (p === 'send' || p === 'file') {
          if (world.hold) await new Promise((r) => setTimeout(r, 600_000));
          const id = p === 'send' ? init.body.chat : init.query.chat;
          const sent = msg(id, { me: true, t: Date.now(), type: p === 'send' ? 'chat' : /^image/.test(init.file.type) ? 'image' : 'document', text: p === 'send' ? init.body.text : (init.query.caption ?? ''), ack: 1, file: p === 'file' ? { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } : undefined });
          (world.messages[id] ??= []).push(sent);
          return { ok: true, msg: sent };
        }
        return { ok: true };
      },
      (kind, id) => (kind === 'media' ? (files[id] ?? '') : (avatars[id] ?? '')),
    );
  });
}

/** The app open with that day in it (v183.cjs drives the same one). */
async function setup(browser, where, scheme) {
  const phone = where === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, hasTouch: phone, isMobile: phone && process.env.ENGINE !== 'webkit', locale: 'ru-RU', colorScheme: scheme, ...(process.env.ENGINE === 'webkit' ? {} : { permissions: ['microphone'] }) });
  await ctx.addInitScript((s) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
  }, scheme);
  // (WebKit on Windows keeps no files in IndexedDB: the demo's photos are left out there — the look is what is checked.)
  if (process.env.ENGINE === 'webkit')
    await ctx.addInitScript(() => {
      const bare = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => !(x instanceof Blob))) : v);
      for (const k of ['put', 'add']) {
        const was = IDBObjectStore.prototype[k];
        IDBObjectStore.prototype[k] = function (v, ...rest) {
          return was.call(this, bare(v), ...rest);
        };
      }
    });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && console.log('console', m.text().slice(0, 240)));
  const wait = (ms) => page.waitForTimeout(ms);
  const top = () => (phone ? page.locator('.screen[data-role="top"]') : page.locator('body'));
  const shot = async (name, opt = {}) => {
    if (ONLY && !ONLY.split(',').some((x) => name.includes(x))) return;
    await page.screenshot({ path: `${OUT}/${where}-${scheme}-${name}.png`, ...opt });
    console.log('shot', where, scheme, name);
  };
  const go = async (hash, ms = 900) => {
    await page.evaluate((h) => (window.location.hash = h), hash);
    await wait(ms);
  };
  await page.goto(BASE);
  await wait(1500);
  await page.evaluate(async () => (await import('/src/services/demo.ts')).loadDemoData());
  await page.evaluate(async (s) => (await import('/src/ui/scheme.ts')).setSchemePref(s), scheme);
  await playServer(page);
  await page.addStyleTag({ content: '.mantine-Notifications-root{display:none!important} .zam-says,[data-zam-says]{display:none!important}' });
  await page.evaluate(async () => {
    const { setAiTransport } = await import('/src/services/ai.ts');
    setAiTransport?.(async (p) => (p === 'status' ? { ok: true, on: true } : { ok: false }));
    const w = await import('/src/services/whatsapp.ts');
    await w.refreshWa();
    await w.loadChats(true);
  });
  const { C, S, G } = await page.evaluate(() => ({ C: window.__wa.C, S: window.__wa.S, G: window.__wa.G }));
  const open = async (id, ms = 1600) => {
    await go(`#/whatsapp/chat/${encodeURIComponent(id)}`, 400);
    await top().locator('[data-wa-list]').first().waitFor({ timeout: 8000 });
    await wait(ms);
  };
  const scrollBy = (k) => page.evaluate((x) => {
    const el = document.querySelector('.wa-pane-scroll') ?? document.querySelector('.screen[data-role="top"] .screen-scroll');
    el.scrollTop = typeof x === 'number' ? el.scrollTop + x : x === 'top' ? 0 : el.scrollHeight;
  }, k);
  await go('#/whatsapp', 2600);
  return { ctx, page, phone, wait, top, shot, go, open, scrollBy, C, S, G };
}

async function scene(browser, where, scheme) {
  const { ctx, page, phone, wait, top, shot, go, open, scrollBy, C, S, G } = await setup(browser, where, scheme);
  await shot('01-list');
  if (phone) {
    await page.getByRole('tab', { name: /^Поставщики/ }).last().click();
    await wait(500);
    await shot('02-suppliers');
    await page.getByRole('tab', { name: /^Личные/ }).last().click();
    await wait(500);
    await shot('03-personal');
    await page.getByRole('tab', { name: /^Работа/ }).last().click();
    await wait(500);
    await shot('03-work');
    await page.getByRole('tab', { name: /^Клиенты/ }).last().click();
  } else {
    await page.locator('[data-wa-tab="suppliers"]').first().click();
    await wait(400);
    await shot('02-suppliers');
    await page.locator('[data-wa-tab="personal"]').first().click();
    await wait(400);
    await shot('03-personal');
    await page.locator('[data-wa-tab="customers"]').first().click();
  }
  const search = top().locator('.search-field input').last();
  await search.fill('brake');
  await wait(1200);
  await shot('04-search');
  await search.fill('');
  await wait(400);

  await open(C);
  await shot('10-chat-open');
  await scrollBy('end');
  await wait(1600);
  await shot('11-chat-end');
  await scrollBy(-620);
  await wait(250);
  await shot('12-chat-middle');
  await wait(1500);
  await scrollBy(-620);
  await wait(1600);
  await shot('13-chat-album');
  await scrollBy('top');
  await wait(1600);
  await shot('14-chat-top');
  await scrollBy('end');
  await wait(500);

  // A message's menu.
  if (phone) {
    const lift = (i) =>
      page.evaluate(async (k) => {
        const rows = [...document.querySelectorAll('.screen[data-role="top"] .note-row .note-swipe')];
        const el = rows.at(k);
        const r = el.getBoundingClientRect();
        const touch = (type) => {
          // (made by hand: WebKit has no Touch constructor)
          const t = { identifier: 1, target: el, clientX: r.left + 60, clientY: r.top + r.height / 2 };
          const e = new Event(type, { bubbles: true, cancelable: true });
          for (const [k, v] of [['touches', type === 'touchend' ? [] : [t]], ['targetTouches', type === 'touchend' ? [] : [t]], ['changedTouches', [t]]]) Object.defineProperty(e, k, { value: v });
          el.dispatchEvent(e);
        };
        touch('touchstart');
        await new Promise((res) => setTimeout(res, 650));
        touch('touchend');
      }, i);
    await lift(-2);
    await wait(700);
    await shot('20-menu-theirs');
    await page.keyboard.press('Escape');
    await wait(500);
    await lift(-3);
    await wait(700);
    await shot('21-menu-mine');
    await page.keyboard.press('Escape');
    await wait(500);
  } else {
    await page.locator('.note-row .wa-bubble').last().click({ button: 'right' });
    await wait(400);
    await shot('20-menu-theirs');
    await page.keyboard.press('Escape');
    await wait(300);
    await page.locator('.note-row .wa-bubble').last().hover();
    await wait(300);
    await shot('21-hover');
    await page.locator('[data-wa-emoji]').click();
    await wait(400);
    await shot('22-emoji');
    await page.keyboard.press('Escape');
    await wait(200);
    await page.locator('[data-wa-head]').click();
    await wait(900);
    await shot('23-info');
    await page.locator('[data-wa-head]').click();
    await wait(300);
  }
  // Answering, long words typed.
  await page.evaluate(async (id) => {
    const w = await import('/src/services/whatsapp.ts');
    w.setWaReply(id, window.__wa.messages[id].at(-2));
  }, C);
  await go('#/whatsapp', 500);
  await open(C, 900);
  await scrollBy('end');
  await top().locator('[data-wa-field]').last().fill('Hello Ahmed, you can come after 6 pm, the car is washed and ready. Please bring the parking card, the security asks for it at the gate');
  await wait(500);
  await shot('30-reply-typing');
  await top().locator('[data-wa-field]').last().fill('');
  await top().locator('[data-wa-reply-x]').last().click();
  await wait(300);
  // «＋».
  await top().locator('[data-wa-plus]').last().click();
  await wait(1000);
  await shot('31-plus');
  await page.keyboard.press('Escape');
  await wait(500);
  // On their way: queued, checking, a file going up, failed.
  await page.evaluate(async (id) => {
    const w = await import('/src/services/whatsapp.ts');
    const t = Date.now();
    const list = window.__wa.messages[id];
    list.push({ id: `true_${id}_F1`, chat: id, t: t - 3000, me: true, type: 'chat', text: 'Your car is ready, total 1,312.50 AED', ack: 1 }, { id: `true_${id}_F2`, chat: id, t: t - 2000, me: true, type: 'chat', text: '🚗✨', ack: 2 });
    await w.loadMessages(id, true);
  }, C);
  await wait(900);
  await scrollBy('end');
  await wait(600);
  await shot('32-sent');
  if (process.env.ENGINE !== 'webkit') {
    // The microphone locked; what is recorded, kept to be listened to.
    const mic = top().locator('[data-wa-mic]').last();
    if (phone) {
      const box = await mic.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await wait(1400);
      await shot('40-recording');
      await page.mouse.move(box.x + box.width / 2, box.y - 110, { steps: 6 });
      await wait(200);
      await page.mouse.up();
    } else await mic.click();
    await wait(1500);
    await shot('41-locked');
    await top().locator('[data-wa-rec-stop]').last().click();
    await wait(1500);
    await shot('42-review');
    await top().locator('[data-wa-voice-drop]').last().click();
    await wait(300);
  }
  // A file picked.
  await page.locator('[data-wa-file]').last().setInputFiles([path.join(__dirname, '..', 'public', 'cars', 'toyota-camry.jpg'), path.join(__dirname, '..', 'public', 'cars', 'toyota-corolla.jpg')].filter((f) => fs.existsSync(f)));
  await wait(1200);
  await shot('43-files');
  await page.locator('[data-wa-files-drop]').last().click();
  await wait(500);

  await go('#/whatsapp', 400);
  await open(S);
  await scrollBy('end');
  await wait(1500);
  await shot('50-supplier');
  await go('#/whatsapp', 400);
  await open(G);
  await scrollBy('end');
  await wait(1500);
  await shot('51-group');
  if (phone) {
    await scrollBy(-400);
    await wait(1600);
    await shot('52-group-top');
    await page.locator('.screen[data-role="top"] [data-wa-head], .screen[data-role="top"] .nav-bar [data-wa-head]').first().click();
    await wait(900);
    await shot('53-group-info');
    await page.keyboard.press('Escape');
    await wait(500);
    await go('#/whatsapp', 400);
    await open(S);
    await page.locator('[data-wa-head]').last().click();
    await wait(900);
    await shot('54-supplier-info');
    await page.keyboard.press('Escape');
    await wait(500);
    await go('#/whatsapp', 700);
    await page.locator('[data-wa-new-btn]').last().click();
    await wait(900);
    await shot('55-new');
    await page.keyboard.press('Escape');
    await wait(400);
    // v1.108: a chat held — it lifts with its menu (a right click stands for the hold), «Выбрать» in it; the archive — a row over the chats
    const rows = page.locator('.screen[data-role="top"] .wa-in-folder .list-row');
    await rows.nth(2).click({ button: 'right' });
    await wait(500);
    await shot('57-chat-menu');
    await page.locator('[data-wa-menu-item="pick"]').click();
    await wait(300);
    await rows.nth(1).click();
    await wait(400);
    await shot('56-picking');
    await page.locator('[data-wa-pick]').last().click();
    await wait(300);
    await page.locator('.screen[data-role="top"] [data-wa-archive="open"] .list-row').click();
    await wait(400);
    await shot('58-archive');
    await page.locator('.screen[data-role="top"] [data-wa-archive="back"]').click();
    await wait(300);
  }
  await go('#/whatsapp/setup', 1200);
  await shot('60-setup');
  await ctx.close();
}

module.exports = { launch, setup };
if (require.main !== module) return;
(async () => {
  const browser = await launch();
  for (const where of WHERE)
    for (const scheme of SCHEMES) {
      try {
        await scene(browser, where, scheme);
      } catch (e) {
        console.log('FAILED', where, scheme, e.message.split('\n').slice(0, 3).join(' '), (e.stack.match(/walook.cjs:\d+/g) || []).join(' '));
        process.exitCode = 1;
      }
    }
  await browser.close();
})();
