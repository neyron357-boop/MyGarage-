/* The garage's WhatsApp played in the page (as «WhatsApp и Зам» has it). */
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
module.exports = world;
module.exports.scene = async (opts) => {
  const { db } = await import('/src/db/db.ts'); const w = window.__wa; const wa = await import('/src/services/whatsapp.ts');
  { const c = w.chats.find((x) => x.id === w.S); if (c) c.name = 'Al Quoz Auto Parts'; }
  const now = Date.now(), H = 3600e3; const iso = (ms) => new Date(now + ms).toISOString();
  const name = (id) => w.chats.find((c) => c.id === id)?.name ?? '';
  const from = (chat, msg, at, who) => ({ chat, name: name(chat), msg, t: now + at, who: who ?? name(chat) });
  const todo = (id, text, chat, at, over = {}) => ({ id, text, kind: 'ask', ...(chat ? { from: from(chat, 'false_' + id, at, over.who) } : {}), seenAt: iso(0), createdAt: iso(at), ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'who')) });
  const G = '120363000000000001@g.us', S = w.S;
  const list = [
    todo('t1', 'Отправить Омару выручку за сегодня', w.boss.chat, -0.8 * H, { prio: 'high', at: iso(-0.2 * H) }),
    todo('t2', 'Показать Омару инвойс на Patrol', w.boss.chat, -0.8 * H),
    todo('t3', 'Прислать фото задних фар Camry', S, -1.5 * H, { prio: 'high' }),
    todo('t4', 'Подтвердить заказ колодок: OEM, 350 AED', S, -1.4 * H, { kind: 'promise' }),
    todo('t5', 'Отправить Анне время, когда забрать Sportage', w.anna, -2.3 * H, { kind: 'promise' }),
    todo('t6', 'Заказать воду и чай в офис', undefined, -5 * H, { kind: 'hand' }),
    todo('t7', 'Узнать цену стекла у German Line', undefined, -26 * H, { kind: 'hand', day: new Date(now + 28 * H).toISOString().slice(0, 10) }),
    todo('t8', 'Купить подарок на день рождения Саида', undefined, -20 * H, { kind: 'hand', prio: 'low', at: iso(26 * H) }),
    ...['Ответить про парковку', 'Скинуть адрес мойки', 'Спросить про старые диски', 'Передать ключи от подъёмника'].map((x, i) => todo('o' + i, x, w.chats.find((c) => c.name === 'Korea Gate Auto Parts')?.id ?? S, -(7 + i) * 24 * H, { prio: 'low' })),
    todo('d1', 'Отправить смету на Camry', w.C, -9 * H, { doneAt: iso(-3 * H) }),
    todo('d2', 'Позвонить на мойку', undefined, -8 * H, { kind: 'hand', doneAt: iso(-5 * H) }),
    todo('d3', 'Ответить Fatima про оплату картой', w.fatima, -7 * H, { doneAt: iso(-6 * H) }),
  ];
  if (!opts?.none) {
    await db.todos.bulkPut(list);
    await db.reminders.bulkPut([
      { id: 'r-rent', text: 'Оплатить аренду мастерской', at: iso(-0.4 * H), repeat: 'month', createdAt: iso(-90 * 24 * H) },
      { id: 'r-comp', text: 'Проверить давление компрессора', at: iso(36 * H), repeat: 'week', createdAt: iso(-24 * H) },
      { id: 'r-dewa', text: 'Счёт DEWA', at: iso(5 * 24 * H), createdAt: iso(-24 * H) },
    ]);
  }
  w.ai.zam = (body) => { (w.zamAsked ??= []).push(body); return { stories: body.stories.map((s, i) => { const first = s.split('\n')[0]; const t = Object.entries(w.zamWords ?? {}).find(([k]) => first.includes(k)); return t ? { key: `s${i + 1}`, head: t[1][0], say: t[1][1], weight: 5 } : undefined; }).filter(Boolean) }; };
  await wa.refreshWa(); await wa.loadChats(true);
  if (opts?.debts) {
    const { checkIn } = await import('/src/services/orders.ts'); const { createCustomer } = await import('/src/services/customers.ts'); const { addItem } = await import('/src/services/estimate.ts'); const { leaveOnDebt } = await import('/src/services/flow.ts'); const { quickInvoice } = await import('/src/services/money.ts');
    const auto = await import('/src/services/waAuto.ts'); await auto.saveWaAuto('boss', { on: false }); await auto.saveWaAuto('work', { on: false });
    const sig = new Blob(['sig'], { type: 'image/png' }); const day = new Date(now - 70 * 24 * H).toISOString().slice(0, 10);
    for (const [c, sum, plate, make, model] of [[{ name: 'Yousef', phone: '050 777 8201', type: 'company', companyName: 'Falcon Rent a Car LLC' }, 320000, '82001', 'Toyota', 'Hiace'], [{ name: 'Khalid Al Suwaidi', phone: '050 777 8202', type: 'individual' }, 85000, '82002', 'Ford', 'Explorer'], [{ name: 'Rahul Mehta', phone: '050 777 8203', type: 'individual' }, 42000, '82003', 'Honda', 'Civic']]) {
      const who = await createCustomer({ preferredChannel: 'whatsapp', docLanguage: 'en', ...c });
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number: plate }, make, model, customerId: who.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SERVICE', unitPriceFils: sum, vatRateBp: 0 });
      await quickInvoice(o.id, { day }); await leaveOnDebt(o.id, { amountFils: sum, dueDate: new Date(now - 30 * 24 * H).toISOString().slice(0, 10), signature: sig });
    }
    await auto.saveWaAuto('boss', { on: true }); await auto.saveWaAuto('work', { on: true });
  }
  w.zamWords = {
    'chat with Omar': ['Омар ждёт выручку за сегодня', 'Он спросил, сколько сегодня. Отправьте отчёт дня, потом покажите инвойс на Patrol.'],
    'Toyota Camry': ['Ahmed спрашивает, когда забрать Camry', 'Он свободен после шести. Назовите время в чате: смету он уже видел.'],
    'Nissan Patrol': ['Иван ждёт срок и цену по Patrol', 'Машина нужна ему до выходных. Напишите, когда будет готова и сколько всего.'],
    'Al Quoz': ['Al Quoz ждёт фото задних фар', 'Пришлите фото фар Camry и подтвердите колодки: OEM, 350 AED.'],
    'Kia Sportage': ['Анне обещали время по Sportage', 'Напишите, когда можно забрать машину.'],
  };
  await (await import('/src/services/customerWaiting.ts')).readWaiting();
  await (await import('/src/services/zam.ts')).refreshZam();
};
