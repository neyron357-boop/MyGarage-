/* «WhatsApp и Зам» — the garage's WhatsApp, its automation, the assistant, the day's things to do, the notifications.  node cap-wa.cjs <part>…   (ONLY=name,name — only these) */
const fs = require('fs');
const { open, req, RAW } = require('./lib.cjs');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const W = 'src/features/whatsapp/';
const X = (to) => [['.mantine-Modal-close', to]];
const APP = require('path').join(__dirname, '../..').replace(/\\/g, '/');
fs.mkdirSync(`${__dirname}/tmp-fix2`, { recursive: true });

const launchRu = async () => {
  const { chromium } = req('playwright');
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--lang=ru-RU', '--enable-unsafe-swiftshader'];
  for (const channel of [undefined, 'chrome', 'msedge']) try { return await chromium.launch({ ...(channel ? { channel } : {}), args }); } catch { /* next */ }
  throw new Error('no browser');
};

/** The played server with what the scene leaves out: who reacted, the older messages of the phone, the queue, the AI's words. */
const world = (page) => page.evaluate(async () => {
  const w = window.__wa;
  const wa = await import('/src/services/whatsapp.ts');
  // the chat of the scene is about a Camry of Ahmed: it is Ahmed's (the demo's order of names gave it to another customer)
  const a = w.chats.find((c) => c.id === w.C), b = w.chats.find((c) => c.phone === '971501234567');
  if (b && a !== b) { const n = [a.name, a.phone]; [a.name, a.phone] = [b.name, b.phone]; [b.name, b.phone] = n; }
  for (const m of w.messages[w.C]) { m.text = (m.text || '').replace(/\b351\b/g, '355'); if (m.file?.name) m.file.name = m.file.name.replace('351', '355'); if (m.quote) m.quote.text = (m.quote.text || '').replace(/\b351\b/g, '355'); }
  /* the photos of the talk: the Camry itself, its wheel, its lamp — not another car's door */
  const crop = async (car, cx, cy, size, W, H) => { const im = await fetch('/cars/' + car + '.jpg').then((r) => r.blob()).then(createImageBitmap); const k = Math.max(W, H) / size; const c = Object.assign(document.createElement('canvas'), { width: W, height: H }); const x = Math.min(im.width - W / k, Math.max(0, cx - W / k / 2)), y = Math.min(im.height - H / k, Math.max(0, cy - H / k / 2)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, x, y, W / k, H / k, 0, 0, W, H); const t = Object.assign(document.createElement('canvas'), { width: 40, height: Math.round((40 * H) / W) }); t.getContext('2d').drawImage(c, 0, 0, 40, t.height); return { url: c.toDataURL('image/jpeg', 0.88), thumb: t.toDataURL('image/jpeg', 0.6).split(',')[1], w: W, h: H }; };
  const put = async (m, a) => { const x = await crop(...a); w.files[m.id] = x.url; Object.assign(m.file, { thumb: x.thumb, w: x.w, h: x.h }); };
  { const im = w.messages[w.C].filter((m) => m.type === 'image'); const c = [['toyota-camry', 392, 214, 200, 960, 960], ['toyota-camry', 540, 170, 330, 1280, 960], ['toyota-camry', 170, 170, 330, 1280, 960], ['toyota-camry', 520, 165, 170, 1000, 1000], ['toyota-camry', 95, 210, 180, 1000, 1000], ['toyota-camry', 330, 160, 330, 1280, 960]]; for (let i = 0; i < im.length; i++) await put(im[i], c[i] ?? c[0]); for (const m of w.messages[w.G].filter((x) => x.type === 'image')) await put(m, c[0]); for (const m of w.messages[w.S].filter((x) => x.type === 'image')) await put(m, ['nissan-patrol', 330, 215, 240, 1200, 900]); }
  const pics = {};
  for (const c of w.chats) { const s = wa.waPictureNow(c.id); if (s) pics[c.id] = s; }
  w.pics = pics;
  w.sent = [];
  w.outbox = [];
  w.ai = {};
  w.history = { more: 212, noAccess: 0, chats: 340, came: 128, asks: 4, phone: 'gives', okAt: Date.now() - 3600e3, passAt: Date.now() - 1800e3, running: false, done: 128, total: 340 };
  Object.assign(w.state, { turns: true, later: true, until: true, placeAsk: true });
  let n = 0;
  const inner = async (p, init) => {
    await new Promise((r) => setTimeout(r, 25));
    const chat = init?.query?.chat ?? init?.body?.chat;
    if (w.down) { const { SyncError } = await import('/src/services/sync/api.ts'); throw new SyncError(w.down === true ? 0 : w.down, 'offline'); }
    if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, ...w.state };
    if (p === 'chats') return { chats: w.chats, total: w.chats.length, unread: 4 };
    if (p === 'messages') return { messages: [...(w.messages[chat] ?? [])], more: false };
    if (p === 'seen') return { ok: true, unread: 0 };
    if (p === 'chat-op') { const c = { ...w.chats.find((x) => x.id === chat) }; w.chats = w.chats.map((x) => (x.id === chat ? c : x)); const op = init.body.op; if (/archive/.test(op)) c.archived = op === 'archive'; if (/pin/.test(op)) c.pinned = op === 'pin'; if (/mute/.test(op)) c.muted = op === 'mute'; return { ok: true, pinned: !!c.pinned, archived: !!c.archived, muted: !!c.muted }; }
    if (p === 'search') { const q = String(init.query.q).toLowerCase(); const pool = chat ? (w.messages[chat] ?? []) : Object.values(w.messages).flat(); return { messages: pool.filter((m) => (m.text || '').toLowerCase().includes(q)).sort((x, y) => y.t - x.t) }; }
    if (p === 'chat-media') return { messages: (w.messages[chat] ?? []).filter((m) => ['image', 'video', 'document'].includes(m.type) || /https?:/.test(m.text)).reverse() };
    if (p === 'presence') return w.presence[chat] ?? { online: false, typing: null };
    if (p === 'participants') return { people: [{ id: '971559990000@c.us', name: 'Rashid' }, { id: '971551112233@c.us', name: 'Imran' }, { id: '971552223344@c.us', name: 'Salim' }] };
    if (p === 'reactors') return { people: [{ id: 'me@c.us', name: 'Garage', phone: '971500000001', e: '👍', t: Date.now() - 3600e3, me: true }, { id: 'r@lid', name: 'Rashid', phone: '971559990000', e: '👍', t: Date.now() - 3700e3, me: false }, { id: 's@lid', name: 'Salim', phone: '971552223344', e: '🙏', t: Date.now() - 3800e3, me: false }] };
    if (p === 'history-state' || p === 'history-run') return w.history;
    if (p === 'number') { const ph = String(init?.query?.phone ?? init?.body?.phone ?? '').replace(/\D/g, ''); return { ok: true, chat: w.chats.find((c) => c.phone === ph)?.id ?? ph + '@c.us' }; }
    if (p === 'outbox') { const items = init?.body?.items ?? []; if (init?.method === 'POST' && items.length) { w.sent.push(...items); return { ok: true, items: items.map((x) => ({ key: x.key, state: 'sent', at: Date.now() })), queued: 0, failed: 0, sent: items.length }; } return { ok: true, items: w.outbox, queued: w.outbox.length, failed: 0, sent: 0 }; }
    if (p === 'send' || p === 'file') {
      if (w.hold) await new Promise((r) => setTimeout(r, 600_000));
      if (w.fail) { const { SyncError } = await import('/src/services/sync/api.ts'); throw new SyncError(w.fail, 'no'); }
      const m = { id: `true_${chat}_S${++n}`, chat, t: Date.now(), me: true, type: p === 'send' ? 'chat' : /^image/.test(init.file.type) ? 'image' : 'document', text: p === 'send' ? init.body.text : (init.query.caption ?? ''), ack: 1, ...(p === 'file' ? { file: { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } } : {}) };
      (w.messages[chat] ??= []).push(m);
      return { ok: true, msg: m };
    }
    return { ok: true };
  };
  wa.setWaTransport(inner, (kind, id) => (kind === 'media' ? (w.files[id] ?? '') : (w.pics[id] ?? '')));
  const { setAiTransport } = await import('/src/services/ai.ts');
  setAiTransport(async (q, body) => { if (q === 'status') return { ok: true, on: true }; const f = w.ai[q]; return typeof f === 'function' ? f(body) : (f ?? { ok: false }); });
  /* more suppliers, as a garage has: in the base, in the chats, with what their answers taught */
  const { db } = await import('/src/db/db.ts');
  const study = await import('/src/services/chatStudy.ts');
  const V = (await import('/src/domain/chatStudy.ts')).STUDY_V ?? 99;
  const now = Date.now(), min = 60e3, day = 864e5;
  const had = await db.suppliers.toArray();
  const list = [
    ['Al Quoz Auto Parts', null, ['Toyota', 'Lexus', 'Nissan'], 24, 6, '', 0],
    ['Sharjah Spares Market', null, ['Toyota', 'Honda'], 11, 18, '', 0],
    ['Desert Rose Used Parts', '971551230011', ['Nissan', 'Infiniti'], 16, 9, 'Gearbox available, 1 year old, 2,400', 38],
    ['German Line Spare Parts', '971551230012', ['Mercedes-Benz', 'BMW', 'Audi'], 9, 35, 'Only original, 3 days from Germany', 150],
    ['Korea Gate Auto Parts', '971551230013', ['Kia', 'Hyundai'], 13, 12, 'Compressor 480 org, copy 260', 212],
    ['Bright Lights Auto', '971551230014', [], 4, 60, 'Send photo of the lamp please', 26 * 60],
    ['Gulf Radiators Workshop', '971551230015', [], 3, 90, 'Ready, you can send the driver', 29 * 60],
  ];
  for (const [name, phone, makes, n, reply, text, ago] of list) {
    const known = had.find((x) => x.name === name);
    const ph = phone ?? known.phone.replace(/\D/g, '');
    if (known) await db.suppliers.update(known.id, { makes });
    else await db.suppliers.add({ id: crypto.randomUUID(), name, phone: '+' + phone, makes, condition: /Used/.test(name) ? 'used' : 'new', ...(/Lights/.test(name) ? { parts: 'headlights' } : /Radiators/.test(name) ? { parts: 'radiators', service: true } : {}), createdAt: new Date(now - 300 * day).toISOString() });
    let c = w.chats.find((x) => x.phone === ph);
    if (!c) { c = { id: '55577' + ph.slice(-5) + '@lid', name, group: false, phone: ph, unread: 0, t: now - ago * min, archived: false, pinned: false, muted: false, self: false, last: { id: 'l' + ph, t: now - ago * min, me: /Ready/.test(text) ? false : false, type: 'chat', text, ack: 0 } }; w.chats.push(c); }
    const kinds = ['suspension', 'body', 'ac', 'lights', 'engine'];
    const turns = Array.from({ length: n }, (_, i) => ({ t: now - (i * 6 + 1) * day, ...(i % 7 === 5 ? {} : { r: reply * 60 * (1 + (i % 3) * 0.5), ...(i % 5 === 3 ? { na: 1 } : { p: 1, o: ['o', 'oa', 'a'][i % 3] }) }), ...(makes.length ? { mk: [makes[(i * i) % makes.length]] } : {}), k: [kinds[(i * 3) % 4]] })).reverse();
    await db.chatFacts.put({ id: c.id, phone: ph, name, turns, through: c.t + 1, studiedAt: new Date().toISOString(), deepAt: new Date().toISOString(), studyV: V, end: 1, signs: {}, updatedAt: new Date().toISOString() });
  }
  w.chats.push({ id: '120363000000000003@g.us', name: 'Spark Car Wash', group: true, phone: '', unread: 0, t: now - 95 * min, archived: false, pinned: false, muted: false, self: false, last: { id: 'cw', t: now - 95 * min, me: false, type: 'image', text: '', ack: 0, from: 'Bilal' } });
  w.chats.push({ id: '971501230000@c.us', name: 'Omar', group: false, phone: '971501230000', unread: 1, t: now - 48 * min, archived: false, pinned: false, muted: false, self: false, last: { id: 'bo', t: now - 48 * min, me: false, type: 'chat', text: 'How much today?', ack: 0 } });
  for (const [i, n, txt] of [[1, 'Mohammed · Pajero', 'Thanks, all good now'], [2, 'Tyre shop Al Quoz', 'Closed on Friday']]) w.chats.push({ id: `555999${i}@lid`, name: n, group: false, phone: `97150808080${i}`, unread: 0, t: now - (20 + i) * day, archived: true, pinned: false, muted: false, self: false, last: { id: 'z' + i, t: now - (20 + i) * day, me: false, type: 'chat', text: txt, ack: 0 } });
  { const c = w.chats.find((x) => x.name === 'Archived one'); if (c) { c.name = 'Саид · BMW X5'; c.last = { id: 'z9', t: c.t, me: true, type: 'chat', text: 'Спасибо, ждём вас снова', ack: 3 }; } }
  w.boss = { chat: '971501230000@c.us', name: 'Omar' };
  w.wash = { chat: '120363000000000003@g.us', name: 'Spark Car Wash' };
  w.messages[w.boss.chat] = [{ id: 'false_boss_1', chat: w.boss.chat, t: now - 48 * min, me: false, type: 'chat', text: 'How much today?', ack: 0 }];
  void study;
  /* other customers' chats, so that none is empty */
  const say = (id, rows) => { const c = w.chats.find((x) => x.id === id); w.messages[id] = rows.map((r, i) => ({ id: (r.me ? 'true' : 'false') + '_' + id + '_K' + i, chat: id, me: false, type: 'chat', text: '', ack: r.me ? 3 : 0, ...r })); const m = w.messages[id].at(-1); for (const x of w.messages[id]) if (x.src) { w.files[x.id] = x.src; delete x.src; } Object.assign(c, { t: m.t, last: { id: m.id, t: m.t, me: m.me, type: m.type, text: m.text, ack: m.ack, sec: m.file?.sec, name: m.file?.name } }); return c; };
  const byName = (n) => w.chats.find((x) => x.name === n).id;
  const pic = w.messages[w.C].filter((m) => m.type === 'image');
  const vo = w.messages[w.C].find((m) => m.type === 'ptt');
  const voice = (sec) => ({ type: 'ptt', src: w.files[vo.id], file: { mime: 'audio/wav', sec, here: true } });
  const image = (k) => ({ type: 'image', src: w.files[pic[k].id], file: { ...pic[k].file } });
  w.fatima = byName('Fatima Hassan'); w.anna = byName('Анна Смирнова'); w.ivan = byName('Иван Петров'); w.unknown = byName('+971 52 444 0000');
  const F = w.chats.find((x) => x.id === w.fatima).t, A = w.chats.find((x) => x.id === w.anna).t, I = w.chats.find((x) => x.id === w.ivan).t, U = w.chats.find((x) => x.id === w.unknown).t;
  say(w.fatima, [{ t: F - 200 * min, me: true, text: 'Good morning Fatima. Your Lexus is ready, the total is 1,155.00 AED' }, { t: F - 190 * min, text: 'شكرا. هل يمكن لأخي أن يستلم السيارة اليوم؟' }, { t: F - 186 * min, me: true, text: 'Yes, of course. We are open until 8 pm' }, { t: F - 12 * min, ...voice(46) }, { t: F - 8 * min, text: 'أنا في الاجتماع، أرسل لي الموقع من فضلك' }, { t: F, ...(await (async () => { const x = await crop('lexus-rx', 400, 180, 360, 1280, 960); return { type: 'image', src: x.url, file: { mime: 'image/jpeg', size: 240000, w: x.w, h: x.h, thumb: x.thumb, here: true } }; })()) }]);
  say(w.anna, [{ t: A - 300 * min, text: 'Здравствуйте, привезли фильтр и колодки?' }, { t: A - 290 * min, me: true, text: 'Здравствуйте, Анна. Колодки уже у нас, фильтр будет после обеда' }, { t: A - 285 * min, text: 'Хорошо, спасибо' }, { t: A, me: true, ...voice(24), ack: 4 }]);
  say(w.ivan, [{ t: I - 1500 * min, me: true, text: 'Иван, добрый день. Начали работу по Patrol, завтра напишу по срокам' }, { t: I - 1480 * min, text: 'Ок' }, { t: I, text: 'Is my car ready? I need it before the weekend, please tell me the final price too' }]);
  say(w.unknown, [{ t: U, text: 'Hello, do you repair gearboxes? Nissan Altima 2018' }]);
  { const id = w.S; const m = w.messages[id]; w.sup = id; void m; }
  const { saveWaAuto } = await import('/src/services/waAuto.ts');
  await saveWaAuto('boss', { to: w.boss, on: true });
  await saveWaAuto('wash', { to: w.wash, on: true });
  await saveWaAuto('work', { on: true });
  { const a = await import('/src/ui/zamAlive.ts'); a.setZamAlive(false); a.setZamVoiceOn(false); a.setZamSoundOn(false); }
  { const n = await import('/src/services/news.ts'); n.setNewsTransport?.(async () => {}); }
  await wa.refreshWa();
  await wa.loadChats(true);
});

/** The browser whose app is a phone joined to the garage's server, its notifications on (services/push.ts asks nobody). */
const joined = (br) => require('./fix2-clock.cjs')(br, async (c) => { await c.route('**/src/services/push.ts*', async (r) => { const res = await r.fetch(); const t = await res.text(); const n = t.replace(/let state = \{[^}]*\}/, "let state = { can: true, needsInstall: false, worker: true, permission: 'granted', server: true, serverReady: true, subscribed: true, busy: false }").replace(/export async function refreshPush\([^)]*\)\s*\{/, (m) => m + ' return state;'); if (n === t) console.log('push.ts not changed'); await r.fulfill({ response: res, body: n }); }); });
(async () => {
  const parts = process.argv.slice(2);
  const b = await launchRu();
  for (const part of parts) {
    if (!PARTS[part]) { console.log('no part', part); continue; }
    const t0 = Date.now();
    const p = await open(joined(b), 'phone');
    const { page } = p;
    page.setDefaultTimeout(7000);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    await world(page);
    await page.addStyleTag({ content: '.wa-study{display:none!important}' });
    await p.wait(300);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const boxOf = async (loc) => { await loc.evaluate((el) => { const r = el.getBoundingClientRect(); if (r.top < 150 || r.bottom > 720) el.scrollIntoView({ block: 'center' }); }); await p.wait(350); return loc.boundingBox(); };
    const hold = async (loc, ms = 750, fx = 0.5) => { const r = await boxOf(loc); const pt = { x: r.x + r.width * fx, y: r.y + Math.min(r.height / 2, 300) }; await touch('touchStart', [pt]); await p.wait(ms); await touch('touchEnd', []); await p.wait(700); };
    const swipe = async (loc, from, to) => {
      const r = await boxOf(loc); const y = r.y + r.height / 2;
      await touch('touchStart', [{ x: from, y }]);
      for (let i = 1; i <= 10; i++) { await touch('touchMove', [{ x: from + ((to - from) * i) / 10, y }]); await p.wait(16); }
      await p.wait(120); await touch('touchEnd', []); await p.wait(700);
    };
    const sh = (q) => page.locator('.mantine-Modal-content').last().locator(q);
    const shut = async () => {
      for (let i = 0; i < 8; i++) {
        const n = await page.locator('.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, .viewer, .draw-full, [data-wa-files], [data-wa-focus]').count();
        if (!n) return;
        if (await page.getByText('Закрыть без сохранения?').count()) await page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Закрыть', exact: true }).locator('visible=true').first().click().catch(() => 0);
        else await page.keyboard.press('Escape');
        await p.wait(450);
      }
    };
    const s = async (name, title, group, o, prep) => {
      if (ONLY.length && !ONLY.includes(name) && !(o.also || []).some((x) => ONLY.includes(x))) return;
      try {
        if (!o.keep) await shut();
        const more = await prep?.();
        if (ONLY.length && !ONLY.includes(name)) return;
        await ev(() => { const a = document.activeElement; if (a && !a.matches('[data-keep-focus]')) a.blur?.(); });
        await p.wait(250);
        if (o.h) { await page.setViewportSize({ width: 390, height: o.h }); await p.wait(900); }
        // the day's pill over a scrolled chat goes out by itself
        for (let i = 0; i < 14 && (await ev(() => { const x = document.querySelector('.screen[data-role="top"] .wa-float-day'); return !!x && +getComputedStyle(x).opacity > 0.01; })); i++) await p.wait(250);
        const { also, keep, fix, ...rest } = { ...o, ...(more && typeof more === 'object' ? more : {}) };
        void also; void keep;
        const nested = await ev((links) => { const all = new Set(links.flatMap(([q]) => [...document.querySelectorAll(q)])); return [...all].filter((e) => { for (let x = e.parentElement; x; x = x.parentElement) if (all.has(x)) return true; return false; }).map((e) => e.className.toString().slice(0, 40)); }, rest.links || []);
        if (nested.length) console.log(`WARN ${name}: a link in a link: ${nested.slice(0, 3)}`);
        const none = await ev((links) => links.filter(([q]) => !document.querySelector(q)).map(([q]) => q), rest.links || []);
        if (none.length) console.log(`note ${name}: no element for ${none.join(' ; ')}`);
        await p.snap(name, { title, group, ...rest, code: [].concat(o.code || 'WhatsAppPage.tsx').map((f) => (f.includes('/') ? f : W + f)).join(', ') });
        // what the serializer loses (told in the area's issues): no-break spaces, balanced lines, a time field's own width, flex-end as this browser names it
        {
          const live = await ev(() => { const out = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (w.currentNode.data.includes('\u00a0')) out.add(w.currentNode.data); const t = document.querySelector('.screen[data-role="top"] input.time-input'); return { nb: [...out], tw: t ? t.offsetWidth : 0 }; });
          const f = `${RAW}/${name}.json`; const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
          const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          for (const t of live.nb.sort((a, b) => b.length - a.length)) { const a = esc(t.replace(/\s+/g, ' ').trim()), z = esc(t.replace(/[ \t\n\r]+/g, ' ').trim()).replace(/\u00a0/g, '&nbsp;'); if (a.length > 2) raw.html = raw.html.split(a).join(z); }
          { const was = OLD[name]; if (was) raw.code = was.code; }
          raw.html = raw.html.replace(/\bflow-(start|end)\b/g, 'flex-$1').replace(/class="zam-head"( data-[^>]*?)? style="/g, (m) => m + 'text-wrap: balance; ').replace(/class="zam-text"( data-[^>]*?)? style="/g, (m) => m + 'text-wrap: pretty; ');
          if (live.tw) raw.html = raw.html.replace(/(<input class="time-input"[^>]*? style=")/g, `$1width: ${live.tw}px; `);
          fs.writeFileSync(f, JSON.stringify(raw));
        }
        if (o.h) await page.setViewportSize({ width: 390, height: 844 });
        if (fix) { const f = `${RAW}/${name}.json`; const raw = JSON.parse(fs.readFileSync(f, 'utf8')); for (const [a, z] of fix) { if (!raw.html.match(a)) console.log(`WARN ${name}: fix not found ${a}`); raw.html = raw.html.replace(a, z); } fs.writeFileSync(f, JSON.stringify(raw)); }
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        await page.screenshot({ path: `${__dirname}/tmp-fix2/fail-${name}.png` }).catch(() => 0);
        await shut().catch(() => 0);
      }
    };
    /** A chat opened afresh, at its end. */
    const chat = async (id, ms = 900) => { await p.go('#/whatsapp', 500); await p.open(id, ms); await p.scrollBy('end'); await p.wait(700); };
    const rows = () => p.sel('.note-row .note-swipe');
    try { await PARTS[part]({ p, page, ev, s, sh, shut, hold, swipe, chat, rows, touch, C: p.C, S: p.S, G: p.G }); } catch (e) { console.log('PART', part, e.message.slice(0, 300)); }
    await p.ctx.close().catch(() => 0);
    console.log(part, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

const PARTS = require('./fix-phone-2-wa-parts.cjs')({ X, W, APP });
const OLD = {}; for (const f of fs.readdirSync(`${__dirname}/tmp-fix2`).filter((f) => f.endsWith('.json'))) { const r = JSON.parse(fs.readFileSync(`${__dirname}/tmp-fix2/${f}`, 'utf8')); OLD[r.name] = { code: r.code, title: r.title, group: r.group }; }
