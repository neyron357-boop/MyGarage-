/*
 * «10 вариантов» №16 (31/12/2026): весь экран карточки клиента (частное лицо). Данные — демо приложения и три придуманных прошлых визита
 * (`seed`). Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-16.cjs
 */
/** Three visits more of the demo's customer: a second car, a debt left from November — all made up. */
async function seed(page) {
  await page.evaluate(async () => {
    const S = (x) => import(`/src/services/${x}.ts`);
    const [{ db }, { runAt, dubaiDate }, C, O, E, M, F, I, P, W] = await Promise.all([import('/src/db/db.ts'), import('/src/domain/dates.ts'), S('customers'), S('orders'), S('estimate'), S('money'), S('flow'), S('inspections'), S('demoPhotos'), S('waAuto')]);
    const at = (days, f) => runAt(new Date(Date.now() - days * 864e5).toISOString(), f);
    const who = (await db.customers.toArray()).find((c) => c.name === 'Ahmed Al Mansoori');
    const camry = await db.vehicles.where('customerId').equals(who.id).first();
    await db.customers.update(who.id, { createdAt: new Date(Date.now() - 330 * 864e5).toISOString() });
    await W.setCustomerGroup(who.id, { id: 'demo-group', name: 'Ahmed · Camry', kind: 'group' });
    const prado = await at(300, () => C.createVehicle(who.id, { plate: { emirate: 'DXB', code: 'H', number: '60718' }, make: 'Toyota', model: 'Prado', year: 2020, color: 'Black' }));
    const visit = async (number, car, paint, days, complaint, km, lines, paid) => {
      const o = await at(days, () => O.createOrder({ customerId: who.id, vehicleId: car.id, complaint, arrivedNow: true }));
      const i = await at(days, () => I.getOrCreateInspection(o.id, 'intake'));
      for (const slot of ['front_left', 'rear_left']) await I.addInspectionPhoto(i.id, slot, await P.demoPhoto(slot, paint));
      await db.orders.update(o.id, { mileageKm: km, number });
      for (const [kind, titleRu, titleEn, price] of lines) await at(days - 0.1, () => E.addItem(o.id, { kind, block: 'A', titleRu, titleEn, unitPriceFils: price }));
      const q = await at(days - 0.15, () => E.sendVersion(o.id, { via: 'whatsapp' }));
      await at(days - 0.2, () => E.recordDecisions(q.id, q.items.map((x) => ({ itemId: x.itemId, decision: 'approve' })), 'messenger'));
      await at(days - 0.9, async () => {
        await M.issueInvoice(o.id);
        const b = await O.loadOrderBundle(o.id);
        await M.addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: Math.min(paid, O.bundleAmountDue(b)) });
        const left = O.bundleAmountDue(await O.loadOrderBundle(o.id));
        if (left > 0) await F.leaveOnDebt(o.id, { amountFils: left, dueDate: dubaiDate(new Date(Date.now() + 9 * 864e5).toISOString()), signature: await P.demoSignature(3) });
        else await F.handOver(o.id);
      });
      return o;
    };
    await visit(287, prado, '#22252b', 214, 'Oil service', 96400, [['labor', 'Замена масла и фильтра', 'Oil and filter change', 8000], ['part', 'Масло 5W-30, 6 л', 'Engine oil 5W-30, 6 L', 22000]], 9e9);
    await visit(311, camry, '#f4f5f7', 128, 'Battery is weak', 54200, [['part', 'Аккумулятор 70 Ah', 'Battery 70 Ah', 38000], ['labor', 'Замена аккумулятора', 'Battery replacement', 4000]], 9e9);
    await visit(338, prado, '#22252b', 41, 'Noise in the front suspension', 104900, [['part', 'Амортизаторы передние', 'Front shock absorbers', 64000], ['labor', 'Замена амортизаторов', 'Shock absorbers replacement', 20000]], 56200);
  });
}

/** The customer read by the app's own services: the figures of every option are the demo's, not typed here. */
async function tools() {
  const S = (x) => import(`/src/services/${x}.ts`);
  const [{ db }, O, F, P, { itemAmounts }] = await Promise.all([import('/src/db/db.ts'), S('orders'), S('flow'), S('demoPhotos'), import('/src/domain/items.ts')]);
  const screen = document.querySelector('.screen[data-role="top"]');
  const body = screen.querySelector('.screen-body');
  const id = location.hash.split('/').pop();
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const still = async (blob) => {
    const img = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = 720;
    c.height = 460;
    const k = Math.max(720 / img.width, 460 / img.height);
    c.getContext('2d').drawImage(img, (720 - img.width * k) / 2, (460 - img.height * k) / 2, img.width * k, img.height * k);
    return c.toDataURL('image/jpeg', 0.88);
  };
  const G = (d, n = 20, w = 2) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${d}</svg>`;
  const wa = '<path d="m3 21 1.65-3.8a9 9 0 1 1 3.4 2.9z"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>';
  const tel = '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>';
  const icon = {
    go: G('<path d="m9 6 6 6-6 6"/>', 18), up: G('<path d="m6 15 6-6 6 6"/>', 18, 2.4), down: G('<path d="m6 9 6 6 6-6"/>', 18, 2.4), x: G('<path d="M18 6 6 18M6 6l12 12"/>', 18, 2.4),
    wa: G(wa, 22), tel: G(tel, 22), plus: G('<path d="M12 5v14M5 12h14"/>', 22), send: G('<path d="M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1z"/>', 20),
    find: G('<circle cx="10" cy="10" r="7"/><path d="m21 21-6-6"/>', 18, 2.2), again: G('<path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4"/>', 20), doc: G('<path d="M14 3v4a1 1 0 0 0 1 1h4M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zM9 13h6M9 17h6"/>', 22), ok: G('<path d="m5 12 5 5L20 7"/>', 18, 2.4),
    oil: G('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>', 20),
  };
  const m = (fils) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `<span class="v-m">${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i></span>`;
  };
  const day = (iso) => {
    const [y, mo, d] = new Date(new Date(iso).getTime() + 4 * 3600e3).toISOString().slice(0, 10).split('-');
    return `${d}/${mo}/${y}`;
  };
  const cars = {};
  for (const v of await db.vehicles.where('customerId').equals(id).toArray()) cars[v.id] = { id: v.id, name: `${v.make} ${v.model}`, short: v.model, year: v.year, plate: [...body.querySelectorAll('.plate')].find((x) => x.textContent.includes(v.plate.number))?.outerHTML ?? '', pic: await still(await P.demoPhoto('front_left', v.model === 'Camry' ? '#f4f5f7' : '#22252b')) };
  // (the lines are kept in capitals, as the papers print them)
  const plain = (t) => (t === t.toUpperCase() ? (t[0] + t.slice(1).toLowerCase()).replace(/\bah\b/, 'Ah').replace(/(\d+)w-/, '$1W-') : t);
  const visits = [];
  for (const o of await db.orders.where('customerId').equals(id).toArray()) {
    const b = await O.loadOrderBundle(o.id);
    const inv = b.invoices.find((x) => x.type !== 'credit_note');
    const lines = b.items.map((i) => ({ title: plain(i.titleRu || i.titleEn), sum: itemAmounts(i).gross, net: itemAmounts(i).net }));
    const total = inv?.totalFils ?? lines.reduce((a, x) => a + x.sum, 0);
    visits.push({ id: o.id, at: o.createdAt, date: day(o.createdAt), car: cars[o.vehicleId], lines, total, vat: inv?.vatFils, open: !inv, due: inv ? O.bundleAmountDue(b) : 0, paid: b.payments.reduce((a, x) => a + x.amountFils, 0), km: o.mileageKm ?? (await db.inspections.where('orderId').equals(o.id).toArray()).find((x) => x.kind === 'intake')?.mileageKm, said: o.complaint, days: Math.round((Date.now() - Date.parse(o.createdAt)) / 864e5) });
  }
  visits.sort((a, b) => b.at.localeCompare(a.at));
  // The two newest-first lists: the visit going on now, and those that are over.
  const now = visits.find((x) => x.open);
  const past = visits.filter((x) => !x.open);
  const owes = past.reduce((a, x) => a + x.due, 0);
  const pill = body.querySelector('.cl-car .row-phase').outerHTML;
  const what = (x) => { const [a, ...rest] = x.lines.map((l) => l.title); return rest.length ? `${a} +${rest.length}` : a; };
  const row = (x, extra = '') => `<button class="v-line" ${extra}><span class="v-pic" style="background-image:url(${x.car.pic})"></span><span class="v-grow"><span class="v-cut">${what(x)}</span><small>${x.date} · ${x.car.short}</small></span><span style="text-align:right">${m(x.total)}${x.due ? `<small class="v-red">долг ${m(x.due)}</small>` : ''}</span></button>`;
  const tile = (i, name, green) => `<button class="v-tile">${i.replace('<svg', `<svg ${green ? 'color="var(--mantine-color-green-6)"' : ''}`)}<span>${name}</span></button>`;
  const put = (html) => {
    const d = make(`<div class="v">${html}</div>`);
    for (const e of [...body.children]) e.style.display = 'none';
    body.append(d);
    return d;
  };
  window.V = { screen, body, put, make, icon, m, cars: Object.values(cars), visits, now, past, owes, pill, what, row, tile, phone: '+971 50 123 4567', sum: past.reduce((a, x) => a + x.total, 0) };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left} .v-m{font-variant-numeric:tabular-nums;white-space:nowrap} .v-m i{font-style:normal;font-size:max(12px,.74em);opacity:.65}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2)} .v-red{color:var(--mantine-color-red-8)!important} .v-grow{flex:1;min-width:0} .v-cut{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:16px} .v-list{background:var(--app-card);border-radius:var(--radius-group,22px);padding:2px 16px}
    .v-h{font-size:20px;font-weight:700;letter-spacing:-.015em;margin:22px 2px 8px}
    .v .v-line{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:8px 0;border-bottom:.5px solid var(--app-hairline);font-weight:500} .v .v-line:last-child{border-bottom:0} .v small{display:block;font-size:13px;font-weight:400;color:var(--app-label-2);margin-top:2px}
    .v-pic{width:56px;height:42px;border-radius:10px;background:center/cover;flex:none}
    .v .v-main{height:52px;border-radius:26px;background:var(--app-pill);color:var(--app-pill-text);font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap}
    .v .v-chip{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:8px;font-weight:600;font-size:15px;white-space:nowrap;flex:none}
    .v .v-round{width:52px;height:52px;border-radius:26px;background:var(--app-fill);display:grid;place-items:center;flex:none}
    .v .v-tile{flex:1;height:64px;border-radius:18px;background:var(--app-card);display:grid;place-items:center;align-content:center;gap:5px;font-size:13px;font-weight:500}
    .v-dock{position:absolute;left:0;right:0;bottom:84px;z-index:19;padding:24px 16px 10px;background:linear-gradient(to top,var(--app-canvas) 82%,transparent)}
    .v .row-phase{flex:none}`;
  document.head.append(css);
}

module.exports = {
  n: 16,
  title: 'Карточка клиента',
  page: 'Клиент · частное лицо',
  route: '/customers',
  el: '.screen[data-role="top"] .screen-scroll',
  seed,
  open: async (page) => {
    const id = await page.evaluate(async () => (await (await import('/src/db/db.ts')).db.customers.toArray()).find((c) => c.name === 'Ahmed Al Mansoori').id);
    await page.goto(`${page.url().split('#')[0]}#/customers/${id}`);
    await page.locator('.screen[data-role="top"] .kpi-three').waitFor();
  },
  now: 'Анкета клиента: телефон, язык, откуда узнал. До его заказов — больше экрана вниз.',
  cut: { y: 0, h: 844 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день — для выводов мало.',
      items: [
        { what: 'Ушли на Доску', n: 1 },
        { what: 'WhatsApp и «Позвонить»', n: 0 },
        { what: 'Машина, заказ', n: 0 },
        { what: 'Расход, приход, документ', n: 0 },
      ],
    },
    logic: [
      { bad: 'Язык, «откуда узнали» и пустой TRN стоят на лучшем месте. До заказов — больше экрана, выше них даже загрузка старых PDF.', fix: 'Сначала дело: машина сейчас, долг, визиты. Анкету — под карандаш.' },
      { bad: 'Одна машина стоит трижды: в карточке, в «Машинах» и в заказах. Первое касание открывает заказ, второе — карточку машины.', fix: 'Одна машина — одно место и одно действие.' },
      { bad: 'Долг сказан дважды, и ни тот ни другой не нажимается. Принять его можно, но через «Приход» в самом низу, два экрана вниз.', fix: 'Долг один раз и сразу с кнопкой «Принять».' },
      { bad: 'На телефоне у клиента нет «Нового заказа», кнопка видна только на ПК. С телефона — через карточку машины.', fix: 'Новый заказ — в одно касание, клиент уже вписан.' },
    ],
    less: ['Язык, канал связи, источник, TRN, группу WhatsApp — под карандаш.', 'Отдельный список «Машины»: они видны в визитах.', '«Документы · Пока нет», когда документов нет.', '«Загрузить PDF» и «Инвойсы подрядчика» — туда же: ими переносят старое.', '«Расход» и «Приход» внизу: они есть в «Деньгах», а долгу хватит «Принять».'],
  },
  variants: [
    {
      name: 'Сначала то, что сейчас', kind: 'place', pick: true, fixes: [1, 2, 3, 4], against: 'у частного лица машины оставили сверху (v1.140). Здесь сверху одна — та, что у нас.',
      what: 'Наверху машина, которая у нас. Ниже — связь, долг и прошлые визиты. Анкета уходит под карандаш.',
      plus: 'чёрная кнопка знает следующий шаг, как в заказе: напомнить, взять оплату, позвать забрать.',
      dom: () => {
        const { put, now, past, owes, pill, m, icon, row, tile } = V;
        put(`<div class="v-card" style="padding:0;overflow:hidden"><div style="height:132px;background:center 60%/cover url(${now.car.pic})"></div><div style="padding:14px 16px 16px"><div class="v-row v-sp" style="font-size:18px;font-weight:600"><span>${now.car.name}</span>${m(now.total)}</div><div class="v-row v-sp" style="margin:8px 0 14px">${now.car.plate}${pill}</div><button class="v-main" style="width:100%">${icon.send} Напомнить о смете</button></div></div>
          <div class="v-row" style="gap:8px;margin-top:12px">${tile(icon.wa, 'WhatsApp', true)}${tile(icon.tel, 'Позвонить', true)}${tile(icon.plus, 'Новый заказ')}</div>
          <div class="v-card v-row v-sp" style="margin-top:12px;padding:8px 8px 8px 16px"><span>Должен <b class="v-red" style="font-weight:600">${m(owes)}</b> <span class="v-dim" style="font-size:15px">· ноябрь</span></span><button class="v-chip">Принять</button></div>
          <div class="v-h">Прошлые визиты</div><div class="v-list">${past.map((x) => row(x)).join('')}</div>`);
      },
    },
    {
      name: 'Лента, как чат', kind: 'look', fixes: [1, 2, 3], against: 'у частного лица машины оставили сверху (v1.140). Здесь они в ленте.',
      what: 'Вся история клиента одной лентой: слева он, справа мы, посередине машины и деньги. Свежее внизу, как в WhatsApp.',
      plus: 'приезды, сметы, оплаты и сообщения по порядку. Такая лента есть у заказа, у клиента её нет.',
      dom: () => {
        const { put, screen, make, now, past, m, icon, pill } = V;
        const mark = (t) => `<div style="text-align:center;margin:14px 0 8px"><span style="display:inline-block;padding:4px 12px;border-radius:12px;background:var(--app-fill);font-size:13px;color:var(--app-label-2)">${t}</span></div>`;
        const his = (t, h) => `<div style="max-width:76%;width:fit-content;background:var(--app-card);border-radius:18px 18px 18px 6px;padding:9px 14px;margin-top:6px">${t}<small>${h}</small></div>`;
        const ours = (t, h) => `<div style="max-width:78%;width:fit-content;margin:6px 0 0 auto;background:var(--app-pill);color:var(--app-pill-text);border-radius:18px 18px 6px 18px;padding:9px 14px">${t}<small style="color:inherit;opacity:.65">${h}</small></div>`;
        const came = (x) => `<div class="v-card v-row" style="margin-top:6px;padding:10px;gap:12px"><span class="v-pic" style="width:76px;height:56px;border-radius:14px;background-image:url(${x.car.pic})"></span><span class="v-grow"><b class="v-cut" style="font-weight:600">${x.car.name} приехала</b><small>${x.km.toLocaleString('en-US')} км</small></span>${icon.go}</div>`;
        const [oil, nov] = past;
        screen.querySelector('.screen-nav').style.cssText += ';background:var(--app-canvas);z-index:30';
        const box = put(`${mark(nov.date)}${came(nov)}${ours(`Инвойс ${m(nov.total)}`, 'амортизаторы передние')}${his(`Оплатил ${m(nov.paid)}`, 'наличными')}
          <div class="v-card v-row v-sp" style="margin-top:6px;padding:6px 6px 6px 16px"><span>Остался долг <b class="v-red" style="font-weight:600">${m(nov.due)}</b></span><button class="v-chip">Принять</button></div>
          ${mark(oil.date)}${came(oil)}${his(`Оплатил ${m(oil.paid)}`, 'наличными · долга нет')}
          ${mark('Сегодня')}${came(now)}${his(now.said, 'жалоба')}${ours(`Смета ${m(now.total)}`, `${now.lines.length} строки · ждём ответа 3 ч`)}${his('Ok, I will tell you today', 'WhatsApp · 40 мин назад')}<div style="height:72px"></div>`);
        screen.append(make(`<div class="v v-dock"><div class="v-row" style="gap:8px"><button class="v-round" style="background:var(--app-card)">${icon.plus}</button><span class="v-grow v-dim" style="height:52px;border-radius:26px;background:var(--app-card);display:flex;align-items:center;padding:0 18px">Написать</span><button class="v-round" style="background:var(--app-card)">${icon.tel}</button></div></div>`));
        const s = screen.querySelector('.screen-scroll');
        s.scrollTo(0, s.scrollHeight);
      },
    },
    {
      name: 'Спросить историю', kind: 'act', fixes: [1, 2], cut: { y: 0, h: 560 }, against: 'у частного лица машины оставили сверху (v1.140). Здесь сверху вопрос.',
      what: 'Наверху строка «Что делали?». Пишете «масло» — экран отвечает по каждой его машине.',
      plus: 'ответ, а не список заказов: когда меняли, на каком пробеге и за сколько. Клиент ещё на линии, а вы уже знаете.',
      say: 'Как стоит',
      dom: () => {
        const { put, now, past, owes, pill, m, icon, row } = V;
        const field = (t, on) => `<div class="v-row" style="height:48px;border-radius:24px;background:var(--app-card);padding:0 16px;${on ? 'box-shadow:inset 0 0 0 1.5px var(--mantine-color-text)' : 'color:var(--app-label-2)'}">${icon.find}<span class="v-grow">${t}</span>${on ? icon.x : ''}</div>`;
        V.field = field;
        V.box = put(`${field('Что делали?')}<div class="v-row" style="gap:8px;margin:10px 0 14px">${['Масло', 'Колодки', 'Аккумулятор'].map((x) => `<button class="v-chip" style="background:var(--app-card);font-weight:500">${x}</button>`).join('')}</div>
          <div class="v-list"><button class="v-line"><span class="v-pic" style="background-image:url(${now.car.pic})"></span><span class="v-grow"><span class="v-cut">${now.car.short}</span><small>сейчас у нас</small></span>${pill}</button><button class="v-line" style="min-height:52px"><span class="v-grow">Должен</span><b class="v-red" style="font-weight:600">${m(owes)}</b>${icon.go}</button></div>
          <div class="v-h">Визиты</div><div class="v-list">${past.map((x) => row(x)).join('')}</div>`);
      },
      steps: [{ say: 'Написали «масло»', do: async (page) => {
        await page.evaluate(() => {
          const { box, field, past, m, make, icon } = V;
          const hits = past.flatMap((x) => { const l = x.lines.filter((i) => /масл/i.test(i.title)); return l.length ? [{ x, sum: l.reduce((a, i) => a + i.sum, 0) }] : []; });
          const ago = (d) => (d < 31 ? `${d} дн. назад` : `${Math.round(d / 30.4)} мес. назад`);
          const seen = new Set();
          const last = hits.filter(({ x }) => !seen.has(x.car.id) && seen.add(x.car.id));
          box.replaceChildren(...make(`<div>${field('масло', true)}${last.map(({ x, sum }) => `<div class="v-card" style="margin-top:12px"><div class="v-row" style="gap:12px"><span class="v-pic" style="width:76px;height:56px;border-radius:14px;background-image:url(${x.car.pic})"></span><span class="v-grow"><b style="font-size:20px;font-weight:700;letter-spacing:-.02em">${ago(x.days)}</b><small style="font-size:15px">${x.car.name}</small></span>${icon.go}</div>
            <div class="v-row v-sp" style="margin-top:12px;padding-top:12px;border-top:.5px solid var(--app-hairline)"><span><small style="margin:0">день</small>${x.date}</span><span><small style="margin:0">пробег</small>${x.km.toLocaleString('en-US')} км</span><span><small style="margin:0">стоило</small>${m(sum)}</span></div></div>`).join('')}</div>`).children);
        });
      } }],
    },
    {
      name: 'Всё у большого пальца', kind: 'place', fixes: [1, 3, 4], cut: { y: 340, h: 504 },
      what: 'Позвонить, написать и «Новый заказ» стоят внизу и не уезжают. Сверху остаётся то, что читают: машины, долг, визиты.',
      plus: 'новый заказ в два касания прямо от клиента: выбираете его машину и видите её прошлый визит и пробег.',
      say: 'Как стоит',
      dom: () => {
        const { put, screen, make, now, past, owes, pill, m, icon, row, cars } = V;
        const prado = cars.find((x) => x.id !== now.car.id);
        put(`<div class="v-list"><button class="v-line" style="min-height:76px"><span class="v-pic" style="width:76px;height:56px;border-radius:14px;background-image:url(${now.car.pic})"></span><span class="v-grow"><span class="v-cut">${now.car.short}</span><small>сейчас у нас</small></span>${pill}</button><button class="v-line" style="min-height:76px"><span class="v-pic" style="width:76px;height:56px;border-radius:14px;background-image:url(${prado.pic})"></span><span class="v-grow"><span class="v-cut">${prado.name}</span><small class="v-red">долг ${m(owes)}</small></span><span class="v-chip">Принять</span></button><button class="v-line"><span style="width:76px;display:grid;place-items:center">${icon.oil}</span><span class="v-grow">Prado: проверить масло<small>меняли ${past.at(-1).date}</small></span>${icon.go}</button></div>
          <div class="v-h">Визиты</div><div class="v-list">${past.map((x) => row(x)).join('')}</div><div style="height:90px"></div>`);
        V.dock = make(`<div class="v v-dock"><div class="v-row" style="gap:8px"><button class="v-round" style="background:var(--app-card)">${icon.tel}</button><button class="v-round" style="background:var(--app-card)">${icon.wa}</button><button class="v-main">${icon.plus} Новый заказ</button></div></div>`);
        screen.append(V.dock);
      },
      steps: [{ say: 'Нажали «Новый заказ»', do: async (page) => {
        await page.evaluate(() => {
          const { dock, make, screen, cars, now, past, icon } = V;
          const pick = (c) => { const last = past.find((x) => x.car.id === c.id); return `<button class="v-line" style="min-height:76px"><span class="v-pic" style="width:76px;height:56px;border-radius:14px;background-image:url(${c.pic})"></span><span class="v-grow"><span class="v-cut">${c.name}</span><small>${now.car.id === c.id ? 'сейчас у нас, заказ открыт' : `был ${last.date} · ${last.km.toLocaleString('en-US')} км`}</small></span>${icon.go}</button>`; };
          screen.append(make('<div style="position:absolute;inset:0;z-index:18;background:rgb(0 0 0 / .18)"></div>'));
          dock.replaceWith(make(`<div class="v" style="position:absolute;z-index:19;left:16px;right:16px;bottom:94px"><div class="v-list" style="padding:4px 16px;box-shadow:0 12px 40px rgb(0 0 0 / .18)"><div class="v-row v-sp" style="height:52px"><b style="font-size:17px">На какую машину?</b><button style="width:44px;height:44px;display:grid;place-items:center;margin-right:-12px">${icon.x}</button></div>${cars.map(pick).join('')}<button class="v-line" style="min-height:56px"><span style="width:76px;display:grid;place-items:center">${icon.plus}</span>Другая машина</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Листать машины', kind: 'act', fixes: [1, 2, 3, 4], cut: { y: 0, h: 620 },
      what: 'Большая карточка машины, их листают пальцем вбок. Всё ниже — только про неё: долг, визиты, что пора сделать.',
      plus: 'итог по каждой машине: на сколько сделано за всё время. Сейчас итог один, на всего клиента.',
      say: 'Как стоит',
      dom: () => {
        const { put, cars, now, past, pill, m, icon, row, make } = V;
        const order = [now.car, ...cars.filter((x) => x.id !== now.car.id)].map((c) => cars.find((x) => x.id === c.id));
        V.draw = (at) => {
          const c = order[at];
          const mine = past.filter((x) => x.car.id === c.id);
          const spent = mine.reduce((a, x) => a + x.total, 0);
          const due = mine.reduce((a, x) => a + x.due, 0);
          const card = (x, on) => `<div style="flex:0 0 318px;border-radius:22px;overflow:hidden;background:var(--app-card);${on ? '' : 'opacity:.55'}"><div style="height:158px;background:center 60%/cover url(${x.pic})"></div><div class="v-row v-sp" style="padding:12px 16px"><b style="font-size:18px;font-weight:600">${x.name}</b>${x.plate}</div></div>`;
          const first = at === 0
            ? `<button class="v-line"><span class="v-grow">Сейчас у нас</span>${pill}</button>`
            : `<button class="v-line"><span class="v-grow">Долг <b class="v-red" style="font-weight:600">${m(due)}</b></span><span class="v-chip">Принять</span></button><button class="v-line">${icon.oil}<span class="v-grow">Пора проверить масло<small>меняли ${mine.at(-1).date}</small></span>${icon.go}</button>`;
          return `<div style="display:flex;gap:10px;margin:0 -16px;padding:0 16px;overflow:hidden;${at ? 'justify-content:flex-end' : ''}">${order.map((x, i) => card(x, i === at)).join('')}</div>
            <div class="v-row" style="justify-content:center;gap:6px;height:24px">${order.map((_, i) => `<i style="width:${i === at ? 18 : 6}px;height:6px;border-radius:3px;background:${i === at ? 'var(--app-pill)' : 'var(--app-label-3)'}"></i>`).join('')}</div>
            <div class="v-list">${first}<div class="v-line"><span class="v-grow">Всего за эту машину<small>прошлых визитов: ${mine.length}</small></span><b style="font-weight:600">${m(spent)}</b></div></div>
            <div class="v-row" style="gap:8px;margin-top:12px"><button class="v-round" style="background:var(--app-card)">${icon.tel}</button><button class="v-round" style="background:var(--app-card)">${icon.wa}</button><button class="v-main">${icon.plus} Новый заказ</button></div>
            <div class="v-h">Визиты</div><div class="v-list">${mine.map((x) => row(x)).join('')}</div>`;
        };
        V.box = put(V.draw(0));
      },
      steps: [{ say: 'Провели вбок — вторая машина', do: async (page) => { await page.evaluate(() => { V.box.innerHTML = V.draw(1); }); } }],
    },
    {
      name: 'Три вкладки', kind: 'act', fixes: [1, 2, 3], cut: { y: 0, h: 620 }, against: 'у частного лица машины оставили сверху (v1.140). Здесь они в «Визитах».',
      what: 'Длинного экрана нет: «Сейчас», «Визиты» и «Бумаги». Каждая помещается без прокрутки.',
      plus: 'сметы, акты и инвойсы всех визитов вместе, не только выписка. Отметили нужные, проверили — и отправили сразу все.',
      say: 'Как стоит',
      dom: () => {
        const { put, now, owes, pill, m, icon, tile } = V;
        V.tabs = (at) => `<div style="display:flex;padding:2px;border-radius:22px;background:var(--app-fill);margin-bottom:14px">${['Сейчас', 'Визиты', 'Бумаги'].map((x, i) => `<button style="flex:1;height:40px;border-radius:20px;text-align:center;font-size:15px;font-weight:${i === at ? 600 : 500};${i === at ? 'background:var(--app-card);box-shadow:0 1px 4px rgb(0 0 0 / .14)' : ''}">${x}</button>`).join('')}</div>`;
        V.box = put(`${V.tabs(0)}<div class="v-row" style="gap:8px;margin-bottom:12px">${tile(icon.wa, 'WhatsApp', true)}${tile(icon.tel, 'Позвонить', true)}</div>
          <div class="v-card" style="padding:0;overflow:hidden"><div style="height:170px;background:center 60%/cover url(${now.car.pic})"></div><div style="padding:14px 16px 16px"><div class="v-row v-sp" style="font-size:18px;font-weight:600"><span>${now.car.name}</span>${m(now.total)}</div><div class="v-row v-sp" style="margin:8px 0 14px">${now.car.plate}${pill}</div><button class="v-main" style="width:100%">Открыть заказ</button></div></div>
          <div class="v-card v-row v-sp" style="margin-top:12px;padding:8px 8px 8px 16px"><span>Должен <b class="v-red" style="font-weight:600">${m(owes)}</b> <span class="v-dim" style="font-size:15px">· ноябрь</span></span><button class="v-chip">Принять</button></div>`);
      },
      steps: [{ say: 'Открыли «Бумаги», отметили две', do: async (page) => {
        await page.evaluate(() => {
          const { box, tabs, now, past, m, icon } = V;
          const paper = (name, x, sum, on) => `<button style="position:relative;background:var(--app-card);border-radius:18px;padding:12px;${on ? 'box-shadow:inset 0 0 0 2px var(--mantine-color-text)' : ''}"><span style="display:block;height:62px;border-radius:8px;background:var(--app-canvas);padding:10px 12px"><i style="display:block;width:46%;height:6px;border-radius:3px;background:var(--mantine-color-text);opacity:.7"></i><i style="display:block;width:100%;height:4px;border-radius:2px;background:var(--app-hairline);margin-top:9px"></i><i style="display:block;width:88%;height:4px;border-radius:2px;background:var(--app-hairline);margin-top:6px"></i><i style="display:block;width:64%;height:4px;border-radius:2px;background:var(--app-hairline);margin-top:6px"></i></span><span class="v-row v-sp" style="margin-top:8px;font-weight:600;font-size:15px"><span>${name}</span>${sum}</span><small>${x.date} · ${x.car.short}</small>${on ? `<span style="position:absolute;right:8px;top:8px;width:26px;height:26px;border-radius:13px;background:var(--app-pill);color:var(--app-pill-text);display:grid;place-items:center">${icon.ok}</span>` : ''}</button>`;
          box.innerHTML = `${tabs(2)}<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${paper('Смета', now, m(now.total))}${paper('Акт', now, '')}${past.map((x, i) => paper('Инвойс', x, m(x.total), i === 1 || i === 2)).join('')}</div><button class="v-main" style="width:100%;margin-top:14px">${icon.wa} Отправить 2 бумаги</button>`;
        });
      } }],
    },
    {
      name: 'Портрет словами', kind: 'look', fixes: [1, 2, 3, 4], against: 'у частного лица машины оставили сверху (v1.140). Здесь они словами.',
      what: 'Самый смелый. Вместо плиток и списков — несколько фраз: кто он, что у нас, сколько должен. Чёрное в тексте нажимается.',
      plus: 'приложение считает его привычку: как часто ездит и когда ждать снова. Сейчас срок есть только у сервиса.',
      dom: () => {
        const { put, visits, now, owes, m, icon, past } = V;
        const first = visits.at(-1);
        const month = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][Number(first.date.slice(3, 5)) - 1];
        const every = Math.max(1, Math.round((first.days - now.days) / (visits.length - 1) / 30.4));
        const next = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'][(new Date().getMonth() + every) % 12];
        put(`<div style="padding:10px 4px 0;font-size:25px;line-height:1.34;font-weight:700;letter-spacing:-.02em"><span class="v-dim">Ездит к нам с ${month}.</span> 5 визитов<span class="v-dim">,</span> 2 машины<span class="v-dim">.</span><br><span style="display:block;height:12px"></span>Camry <span class="v-dim">сейчас у нас. Смета</span> ${m(now.total)}<span class="v-dim">, молчит</span> 3 часа<span class="v-dim">.</span><span style="display:block;height:12px"></span><span class="v-dim">За ноябрь должен</span> <span class="v-red">${m(owes)}</span><span class="v-dim">.</span></div>
          <div class="v-row" style="gap:8px;margin-top:24px"><button class="v-main">${icon.send} Напомнить о смете</button><button class="v-round" style="background:var(--app-card)">${icon.wa}</button><button class="v-round" style="background:var(--app-card)">${icon.tel}</button></div>
          <div class="v-row" style="gap:8px;margin-top:8px"><button class="v-chip" style="flex:1;background:var(--app-card)">Принять долг</button><button class="v-chip" style="flex:1;background:var(--app-card)">Новый заказ</button></div>
          <div class="v-card" style="margin-top:24px"><div class="v-row" style="gap:0;height:44px;position:relative"><i style="position:absolute;left:6px;right:6px;top:21px;height:2px;background:var(--app-hairline)"></i>${past.map((x) => `<i style="position:absolute;left:${(1 - x.days / first.days) * 52}%;top:15px;width:14px;height:14px;border-radius:7px;background:var(--app-pill);box-shadow:0 0 0 3px var(--app-card)"></i>`).join('')}<i style="position:absolute;left:63%;top:12px;width:20px;height:20px;border-radius:10px;background:var(--app-pill);box-shadow:0 0 0 3px var(--app-card)"></i><i style="position:absolute;right:0;top:12px;width:20px;height:20px;border-radius:10px;background:var(--app-card);border:2px dashed var(--app-label-2)"></i></div><div class="v-dim" style="font-size:13px;position:relative;height:18px">${first.date}<span style="position:absolute;left:calc(63% + 10px);transform:translateX(-50%)">сейчас</span><span style="position:absolute;right:0">в ${next}</span></div><div style="margin-top:10px;font-weight:600">Приезжает примерно раз в ${every} ${every === 1 ? 'месяц' : every < 5 ? 'месяца' : 'месяцев'}</div></div>
          <div class="v-card v-row" style="margin-top:12px;gap:12px">${icon.oil}<span class="v-grow"><b style="font-weight:600">На Prado пора проверить масло</b><small>меняли ${first.date}</small></span>${icon.go}</div>`);
      },
    },
    {
      name: 'Почти пусто', kind: 'place', fixes: [1, 2, 3], against: 'у частного лица машины оставили сверху (v1.140). Здесь они за строкой.',
      what: 'Как контакт в iPhone: имя, две большие кнопки и три строки. Остальное открывается касанием строки.',
      plus: 'под номером — кто написал последним и когда. Видно, чья очередь отвечать.',
      dom: () => {
        const { put, now, past, owes, pill, m, icon, visits } = V;
        put(`<div style="text-align:center;padding:18px 0 22px"><span style="display:grid;place-items:center;width:96px;height:96px;border-radius:48px;margin:0 auto 14px;background:var(--app-card);font-size:34px;font-weight:700">AA</span><b style="font-size:22px;font-weight:700;letter-spacing:-.01em">+971 50 123 4567</b><div class="v-dim" style="margin-top:4px;font-size:15px">Написал он, 40 минут назад</div></div>
          <div class="v-row" style="gap:10px"><button class="v-main" style="height:60px;border-radius:30px">${icon.wa} Ответить</button><button class="v-main" style="height:60px;border-radius:30px;background:var(--app-card);color:inherit">${icon.tel} Позвонить</button></div>
          <div class="v-list" style="margin-top:24px"><button class="v-line" style="min-height:68px"><span class="v-pic" style="background-image:url(${now.car.pic})"></span><span class="v-grow">Camry у нас</span>${pill}</button><button class="v-line" style="min-height:60px"><span class="v-grow">Должен</span><b class="v-red" style="font-weight:600">${m(owes)}</b>${icon.go}</button><button class="v-line" style="min-height:60px"><span class="v-grow">Визиты и машины</span><span class="v-dim">${visits.length} · 2</span>${icon.go}</button></div>`);
      },
    },
    {
      name: 'Деньги по визитам', kind: 'look', fixes: [1, 3], against: 'у частного лица машины оставили сверху (v1.140). Здесь сверху деньги.',
      what: 'Наверху долг и «Принять». Под ним каждый визит — столбик: светлое оплачено, красное осталось.',
      plus: 'видно, какая часть визита не оплачена, и касание столбика открывает его. «Принять» — сразу с суммой.',
      dom: () => {
        const { put, now, past, owes, sum, pill, m, icon, row } = V;
        const list = [...past].reverse();
        const top = Math.max(...list.map((x) => x.total));
        put(`<div class="v-card" style="background:#1c1c1e;color:#fff;padding:18px"><div class="v-row v-sp"><span style="opacity:.7">Должен за ноябрь</span><span style="opacity:.7;font-size:15px">всего ${m(sum)}</span></div><div style="font-size:38px;font-weight:700;letter-spacing:-.02em;margin:2px 0 16px">${m(owes)}</div>
            <div class="v-row" style="align-items:flex-end;gap:14px;height:150px">${list.map((x) => `<button style="flex:1;text-align:center"><span style="display:block;font-size:13px;margin-bottom:6px">${Math.round(x.total / 100)}</span><span style="display:flex;flex-direction:column;height:${(x.total / top) * 98}px;border-radius:10px;overflow:hidden;gap:2px">${x.due ? `<i style="flex:${x.due};background:#ff6961"></i>` : ''}<i style="flex:${x.paid};background:rgb(255 255 255 / .85)"></i></span><span style="display:block;font-size:13px;opacity:.7;margin-top:8px">${x.date.slice(0, 5)}</span></button>`).join('')}</div>
            <button class="v-main" style="width:100%;margin-top:18px;background:#fff;color:#000">Принять ${m(owes)}</button></div>
          <div class="v-row" style="gap:8px;margin-top:12px"><button class="v-chip" style="flex:1;height:52px;border-radius:26px;background:var(--app-card)">${icon.wa} WhatsApp</button><button class="v-chip" style="flex:1;height:52px;border-radius:26px;background:var(--app-card)">${icon.tel} Позвонить</button></div>
          <div class="v-list" style="margin-top:12px"><button class="v-line"><span class="v-pic" style="background-image:url(${now.car.pic})"></span><span class="v-grow"><span class="v-cut">${now.car.short}</span><small>сейчас у нас</small></span>${pill}</button>${past.slice(0, 3).map((x) => row(x)).join('')}</div>`);
      },
    },
    {
      name: 'Визит раскрывается', kind: 'act', fixes: [1, 2, 3, 4], cut: { y: 0, h: 640 }, against: 'у частного лица машины оставили сверху (v1.140). Здесь сверху визиты.',
      what: 'Ближе к нынешнему, но короче: связь, машина у нас и визиты. Касание визита раскрывает его тут же: что делали и почём.',
      plus: '«Повторить»: новый заказ сегодня на ту же машину с теми же работами. Нынешнее «Дублировать» делает копию прошлого дня.',
      say: 'Как стоит',
      dom: () => {
        const { put, now, past, pill, m, icon, row, tile } = V;
        V.box = put(`<div class="v-row" style="gap:8px">${tile(icon.wa, 'WhatsApp', true)}${tile(icon.tel, 'Позвонить', true)}${tile(icon.plus, 'Новый заказ')}</div>
          <div class="v-h" style="margin-top:18px">Сейчас</div><div class="v-list"><button class="v-line" style="min-height:68px"><span class="v-pic" style="background-image:url(${now.car.pic})"></span><span class="v-grow"><span class="v-cut">${now.car.short}</span><small>${m(now.total)}</small></span>${pill}</button></div>
          <div class="v-h">Визиты</div><div class="v-list">${past.map((x, i) => row(x, `data-v="${i}"`)).join('')}</div>`);
      },
      steps: [{ say: 'Коснулись ноябрьского визита', do: async (page) => {
        await page.evaluate(() => {
          const { box, past, m, icon, make } = V;
          const x = past[1];
          const at = box.querySelector('[data-v="1"]');
          at.style.borderBottom = '0';
          const line = (a, b, c = '') => `<div class="v-row v-sp" style="padding:5px 0;font-size:15px;${c}"><span>${a}</span>${b}</div>`;
          at.after(make(`<div style="padding:0 0 14px;border-bottom:.5px solid var(--app-hairline)">${x.lines.map((l) => line(l.title, m(l.net))).join('')}${line('VAT 5%', m(x.vat), 'color:var(--app-label-2)')}${line('Оплачено', m(x.paid), 'color:var(--app-label-2)')}<div class="v-row" style="gap:8px;margin-top:10px"><button class="v-chip" style="flex:1">${icon.again} Повторить</button><button class="v-chip" style="flex:1;background:var(--app-pill);color:var(--app-pill-text)">Принять ${m(x.due)}</button></div></div>`));
        });
      } }],
    },
  ],
};
