/*
 * Придуманный день для части 4: 14:10, Prado Тимура почти готов, он спрашивает, когда забрать; два просроченных долга, аренда,
 * дела из чатов. WhatsApp и ИИ сыграны на странице (../../reel-2/capture/world.cjs) — здесь только ответы «Зама» и «Ответ как я».
 * Что говорит «Зам», порядок и вес дел, напоминания о долге — собственный код приложения (domain/zam.ts, services/debtRemind.ts).
 */
const T = '971500000011@c.us', R = '971500000031@c.us';

/** Голос телефона, сыгранный: сколько длится фраза — window.__sayMs(текст). */
const voice = () => {
  const synth = {
    q: [], timers: [], speaking: false, pending: false, paused: false, onvoiceschanged: null, addEventListener() {}, removeEventListener() {},
    getVoices: () => [{ name: 'Milena', lang: 'ru-RU', localService: true, default: true }],
    speak(u) { this.q.push(u); if (this.q.length === 1) this.next(); },
    next() {
      const u = this.q[0]; if (!u) return;
      const words = u.text.trim().split(/\s+/).filter(Boolean), ms = u.text.trim() ? 160 + u.text.length * 58 : 10;
      this.timers.push(setTimeout(() => {
        u.onstart?.({}); this.speaking = true;
        words.forEach((w, i) => this.timers.push(setTimeout(() => u.onboundary?.({ name: 'word' }), (ms * i) / words.length)));
        this.timers.push(setTimeout(() => { this.q.shift(); this.speaking = false; u.onend?.({}); this.next(); }, ms));
      }, 20));
    },
    cancel() { this.q = []; this.speaking = false; this.timers.forEach(clearTimeout); this.timers = []; },
    resume() {}, pause() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = ''; };
};

/** Prado в работе, долги, аренда, чаты — до того, как открыт «Зам». */
const day = (page) => page.evaluate(async ([T, R]) => {
  const { db } = await import('/src/db/db.ts');
  const wa = await import('/src/services/whatsapp.ts');
  const ai = await import('/src/services/ai.ts');
  const { createOrder, checkIn, changeStage } = await import('/src/services/orders.ts');
  const { createVehicle, createCustomer } = await import('/src/services/customers.ts');
  const { addItem, setDone } = await import('/src/services/estimate.ts');
  const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
  const { quickInvoice } = await import('/src/services/money.ts');
  const now = Date.now(), min = 60e3, H = 60 * min, iso = (ms) => new Date(now + ms).toISOString();
  const w = window.__wa;
  // всё, что демо просит сделать само, — долой: в этом дне только наше
  await db.todos.clear(); await db.reminders.clear(); await db.news.clear();
  const timur = (await db.customers.toArray()).find((x) => x.name === 'Тимур');
  const v = await createVehicle(timur.id, { make: 'Toyota', model: 'Prado', year: 2018, plate: { emirate: 'DXB', code: 'F', number: '24618' } });
  const j = await createOrder({ customerId: timur.id, vehicleId: v.id, complaint: 'Engine overheating', arrivedNow: true });
  const lines = [await addItem(j.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', unitPriceFils: 37500 }), await addItem(j.id, { kind: 'part', block: 'A', titleEn: 'THERMOSTAT', unitPriceFils: 11500 })];
  await addItem(j.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 35000 });
  await approveAll(j.id); await changeStage(j.id, 'in_progress').catch(() => {});
  for (const i of lines) if (i?.id) await setDone(i.id, true).catch(() => {});
  // два долга с прошедшим сроком
  const sig = new Blob(['sig'], { type: 'image/png' });
  const past = (d) => new Date(now - d * 24 * H).toISOString().slice(0, 10);
  for (const [c, sum, plate, make, model, title] of [[{ name: 'Daniel Okoye', phone: '+971500000051' }, 280000, '71204', 'Honda', 'Accord', 'GEARBOX SERVICE'], [{ name: 'Omar Khalid', phone: '+971500000052' }, 140000, '35518', 'Lexus', 'RX350', 'BRAKE SERVICE']]) {
    const who = await createCustomer({ preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual', ...c });
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'M', number: plate }, make, model, customerId: who.id, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, day: past(50) });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: title, unitPriceFils: sum, vatRateBp: 0 });
    await quickInvoice(o.id, { day: past(50) }); await leaveOnDebt(o.id, { amountFils: sum, dueDate: past(16), signature: sig });
  }
  await db.reminders.add({ id: 'r-rent', text: 'Оплатить аренду гаража', at: iso(20 * min), createdAt: iso(-30 * H) });
  // переписка с Тимуром: согласие утром, вопрос сейчас
  const line = (n, ago, me, text) => ({ id: `${me ? 'true' : 'false'}_${T}_H${n}`, chat: T, t: now - ago * min, me, type: 'chat', text, ack: me ? 3 : 0 });
  w.messages[T] = [line(1, 320, false, 'Салам! Toyota Prado греется, можно сегодня заехать?'), line(2, 316, true, 'Салам. Да, заезжай'), line(3, 298, false, 'Давай, делай!'), line(4, 297, true, 'Ок, взяли в работу'), line(5, 128, false, 'Ну что там с машиной? Когда можно забрать?')];
  const row = w.chats.find((c) => c.id === T); row.unread = 1;
  if (!w.chats.some((c) => c.id === R)) w.chats.push({ id: R, name: 'Rashid', group: false, phone: R.split('@')[0], unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null });
  w.messages[R] = [{ id: `false_${R}_1`, chat: R, t: now - 52 * min, me: false, type: 'chat', text: 'Boss send me photo of Camry bumper', ack: 0 }, { id: `true_${R}_2`, chat: R, t: now - 51 * min, me: true, type: 'chat', text: 'Ok, sending', ack: 3 }];
  // ИИ мастерской, сыгранный: слова историй и ответ в стиле менеджера
  const old = async () => { throw new Error('off'); };
  w.zam = [];
  ai.setAiTransport(async (p, body) => {
    if (p === 'status') return { ok: true, on: true };
    if (p === 'zam') { w.zam.push(body); return { stories: body.stories.map((s, i) => /Тимур/.test(s) ? { key: `s${i + 1}`, head: 'Тимур спрашивает, когда забрать машину', say: 'Помпа и термостат уже стоят. Ответьте ему.' } : /Rashid/.test(s) ? { key: `s${i + 1}`, head: 'Rashid ждёт фото бампера', say: 'Отправьте ему фото бампера Camry.' } : null).filter(Boolean) }; }
    if (p === 'my-reply') { w.reply = body; await new Promise((r) => setTimeout(r, 650)); return { need: 'reply', situation: '', why: '', variants: [{ messages: ['Брат, помпу и термостат поставили', 'Проверим на ходу и сегодня заберёшь 👍'] }, { messages: ['Сегодня будет готова'] }], lang: 'ru' }; }
    return old();
  });
  return { job: j.id };
}, [T, R]);

/** Дела, какими их записывает чтение чатов (services/todos.ts). small — без тех, что сразу видны у «Зама». */
const THINGS = [
  ['Тимур', T, 'Сказать, когда забрать Prado', 128, { prio: 'high' }],
  ['Rashid', R, 'Скинуть фото бампера Camry', 52, { prio: 'high' }],
  ['Мария', '971500000041@c.us', 'Повторить цену за колодки', 70],
  ['Олег', '971500000045@c.us', 'Записать на развал в субботу', 95],
  ['Hassan', '971500000042@c.us', 'Узнать срок по радиатору', 110],
  ['Елена', '971500000043@c.us', 'Посмотреть кондиционер', 130],
  ['Khalid', '971500000044@c.us', 'Отправить адрес стоянки', 150],
  ['Priya', '971500000046@c.us', 'Сказать, готова ли машина', 170],
  ['Анна', '971500000012@c.us', 'Скинуть фото старых свечей', 190],
  ['Сергей', '971500000013@c.us', 'Уточнить, какое масло лить', 210],
  ['Rahul', '971500000014@c.us', 'Назвать цену заправки AC', 230],
  ['Kite Parts', '971500000021@c.us', 'Забрать помпу до вечера', 250],
];
const todos = (page, list) => page.evaluate(async (list) => {
  const { keepFound } = await import('/src/services/todos.ts');
  const now = Date.now(), iso = (m) => new Date(now - m * 60e3).toISOString();
  await keepFound({ add: list.map(([name, chat, text, ago, over], i) => ({ id: `p4-${chat}-${text.length}`, text, kind: 'ask', from: { chat, name, msg: `false_${chat}_T${i}`, t: now - ago * 60e3, who: name }, createdAt: iso(ago), ...over })), again: [], done: [], gone: [], moved: [] });
}, list);
module.exports = { T, R, voice, day, todos, THINGS };
