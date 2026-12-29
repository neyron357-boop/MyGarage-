/* The day of the assistant, made up: things from the chats, reminders, two debts. Runs in the page. */
module.exports = async (opts) => {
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
