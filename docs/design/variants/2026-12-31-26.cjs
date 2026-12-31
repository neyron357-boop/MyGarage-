/*
 * №26 (ZIP 31/12/2026): «Деньги · Долги» — список должников и верх экрана (раскрытый должник — №27). Собрать:
 * cd app && npm run variants -- ../docs/design/variants/2026-12-31-26.cjs
 * Данные — демо и придуманные (seed): две компании по месяцам, четыре частных клиента, два поставщика в долг.
 */

/** A list as full as a garage's: companies owing by months, people with a signed day, overdue and not, and what the garage owes. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { addExpense, issueInvoice, createDebt } = await import('/src/services/money.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder, loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    const { addItem, setDone } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const day = (ago) => new Date(Date.now() + 4 * 3600e3 - ago * 86400e3).toISOString().slice(0, 10);
    const at = (ago, hm, fn) => runAt(new Date(`${day(ago)}T${hm}:00+04:00`).toISOString(), fn);
    const person = (name, phone) => createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const firm = (companyName, name, phone) => createCustomer({ name, phone, companyName, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const car = (c, code, number, make, model) => createVehicle(c.id, { plate: { emirate: 'DXB', code, number }, make, model });
    const signature = await demoSignature(5);
    // One job gone on credit: its invoice `ago` days back, the signed day (a person) `due` days from now.
    const owe = async (c, v, ago, fils, due) => at(ago, '10:00', async () => {
      const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: 'Service', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleRu: 'Ремонт', titleEn: 'Repair', unitPriceFils: fils });
      await approveAll(o.id);
      for (const i of await db.items.where('orderId').equals(o.id).toArray()) if (!i.done) await setDone(i.id, true);
      await issueInvoice(o.id, 'tax_invoice', { day: day(ago) });
      if (due !== undefined) await createDebt(o.id, bundleAmountDue(await loadOrderBundle(o.id)), day(-due), signature);
      const left = new Date(`${day(ago)}T18:00:00+04:00`).toISOString();
      await db.orders.update(o.id, { stage: 'delivered', stageChangedAt: left, deliveredAt: left, outcome: 'completed' });
    });
    const palm = await firm('Palm Route Transport LLC', 'Yusuf Rahman', '050 700 1001');
    const dune = await firm('Blue Dune Trading LLC', 'Priya Nair', '050 700 1002');
    const p1 = await car(palm, 'H', '20417', 'Toyota', 'Hiace');
    const p2 = await car(palm, 'H', '20418', 'Mitsubishi', 'Canter');
    const p3 = await car(palm, 'J', '61130', 'Nissan', 'Urvan');
    const d1 = await car(dune, 'M', '7754', 'Toyota', 'Hilux');
    await owe(palm, p1, 66, 184000); await owe(palm, p2, 61, 96000);
    await owe(palm, p3, 40, 215000); await owe(palm, p1, 34, 62000);
    await owe(palm, p2, 20, 138000); await owe(palm, p3, 12, 74000); await owe(palm, p1, 6, 89000);
    await owe(dune, d1, 38, 121000); await owe(dune, d1, 9, 56000);
    const daniel = await person('Daniel Costa', '050 700 1003');
    const lina = await person('Lina Haddad', '050 700 1004');
    const oleg = await person('Олег Ветров', '050 700 1005');
    const sam = await person('Samuel Reed', '050 700 1006');
    await owe(daniel, await car(daniel, 'P', '3391', 'Honda', 'Civic'), 41, 75000, -26);
    await owe(lina, await car(lina, 'S', '88205', 'Kia', 'Sorento'), 11, 120000, 5);
    await owe(oleg, await car(oleg, 'T', '1507', 'BMW', 'X5'), 19, 43000, -4);
    await owe(sam, await car(sam, 'F', '62214', 'Ford', 'Edge'), 3, 28000);
    // What the garage owes.
    const cats = await db.expenseCategories.toArray();
    const parts = (cats.find((c) => c.code === 'parts') ?? cats[0]).id;
    const credit = (ago, fils, vendor, note) => at(ago, '12:00', () => addExpense({ date: day(ago), categoryId: parts, amountFils: fils, vatFils: 0, vendor, method: 'credit', note, noLimit: true }));
    await credit(18, 164000, 'Sharjah Spares Market', 'Амортизаторы'); await credit(7, 58000, 'Sharjah Spares Market', 'Колодки'); await credit(4, 92000, 'Al Quoz Auto Parts', 'Радиатор');
  });
}

/** The words and pieces every option takes. Figures — from the app's own services and terms. */
async function tools() {
  const { loadDebtors, loadCreditors } = await import('/src/services/debts.ts');
  const { debtTerms } = await import('/src/domain/debts.ts');
  const { dubaiDate, daysBetween } = await import('/src/domain/dates.ts');
  const { formatPhone } = await import('/src/domain/phone.ts');
  const today = dubaiDate();
  const screen = document.querySelector('.screen[data-role="top"]');
  const cards = [...screen.querySelectorAll('.debt-card')];
  const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const list = (await loadDebtors()).map((d) => {
    const name = d.customer.companyName || d.customer.name;
    const terms = debtTerms(d);
    const late = terms.filter((t) => t.due < today);
    const wait = terms.filter((t) => t.due >= today).sort((a, b) => a.due.localeCompare(b.due));
    const sum = (x) => x.reduce((s, t) => s + t.dueFils, 0);
    const face = cards.find((c) => c.innerText.includes(name))?.querySelector('.list-row > *');
    return { name, company: d.customer.type === 'company', phone: formatPhone(d.customer.phone), total: d.totalFils, late: sum(late), wait: sum(wait), days: Math.max(0, ...late.map((t) => daysBetween(t.due, today))), next: wait[0]?.due,
      terms: terms.map((t) => ({ ...t, days: t.due < today ? daysBetween(t.due, today) : 0 })), months: d.months.map((m) => ({ month: m.month, due: m.dueFils, jobs: m.jobs.length })), face: face?.outerHTML ?? '' };
  }).sort((a, b) => b.days - a.days || b.total - a.total);
  const owe = (await loadCreditors()).creditors.map((c) => ({ name: c.name, total: c.leftFils }));
  const all = (x, k) => x.reduce((s, d) => s + d[k], 0);
  const m = (fils, sign) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : sign ? '+' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const S = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const icon = {
    dots: S('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>'), ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>'), go: S('<path d="m9 6 6 6-6 6"/>'), down: S('<path d="m6 9 6 6 6-6"/>'),
    call: S('<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'), chat: S('<path d="m3 21 1.700-3.800a9 9 0 1 1 3.400 2.900z"/>'), cash: S('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/>'),
    list: S('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4"/>'), pdf: S('<path d="M14 3v5h5M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 13h6M9 17h4"/>'), clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const root = screen.querySelector('.tab-panel > .mantine-Stack-root');
  /** The debts' own part of the screen, drawn anew (the header, the tabs and the bar stay the app's). */
  const put = (html) => {
    (window.V.at ?? root).replaceWith((window.V.at = make(`<div class="v v-page">${html}</div>`)));
  };
  const term = (d) => (d.days ? `<span class="v-red">просрочен ${d.days} дн.</span>` : d.next ? `до ${ddmm(d.next)}` : 'без срока');
  const row = (d, { sub = term(d), sum = m(d.total), end = '', style = '' } = {}) => `<button class="v-line-row" style="${style}">${d.face}<span class="v-body"><b>${d.name}</b><span class="v-dim">${sub}</span></span><b class="v-num">${sum}</b>${end}</button>`;
  const sides = (on = 'owed') => `<div class="v-seg v-num">${[['owed', 'Нам должны', all(list, 'total')], ['owe', 'Мы должны', all(owe, 'total')]].map(([k, a, b]) => `<button class="${k === on ? 'on' : ''}"><span class="v-dim">${a}</span><b>${m(b)}</b></button>`).join('')}</div>`;
  const papers = `<div class="v-row" style="gap:8px"><button class="v-btn">${icon.list} Платежи</button><button class="v-btn">${icon.pdf} Частные, PDF</button></div>`;
  window.V = { root, screen, list, owe, all, m, icon, make, put, row, term, sides, papers, today, ddmm, by: (s) => list.find((d) => d.name.startsWith(s)) };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.76em;opacity:.65;font-weight:600} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left}
    .v-page{display:flex;flex-direction:column;gap:14px;padding-bottom:120px} .v .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:16px 18px} .v .v-list{background:var(--app-card);border-radius:var(--radius-group,22px);overflow:hidden} .v b{font-weight:650}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums} .v-big{font-size:34px;font-weight:700;line-height:1.1;letter-spacing:-.4px;font-variant-numeric:tabular-nums}
    .v .v-line-row{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:10px 16px;position:relative;background:var(--app-card)} .v-line-row + .v-line-row::before{content:'';position:absolute;top:0;right:0;left:68px;border-top:.5px solid var(--app-hairline)}
    .v-body{flex:1;min-width:0;display:flex;flex-direction:column} .v-body>b,.v-body>.v-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .v-line-row>.v-num{flex:0 0 auto}
    .v-head{display:flex;justify-content:space-between;align-items:baseline;padding:4px 16px 0;margin-bottom:-6px;font-size:18px;font-weight:700}
    .v-seg{display:flex;gap:4px;background:var(--app-fill);border-radius:22px;padding:4px} .v .v-seg button{flex:1;border-radius:18px;padding:8px 14px;min-height:56px;display:flex;flex-direction:column} .v .v-seg button.on{background:var(--app-card)} .v-seg b{font-size:18px}
    .v .v-btn{height:48px;border-radius:24px;background:var(--app-fill);font-weight:600;font-size:16px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;padding:0 14px;min-width:0} .v .v-round{width:48px;height:48px;border-radius:24px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap} .v .v-ink,.v .v-btn.v-ink,.v .v-chip.v-ink,.v .v-round.v-ink{background:#1c1c1e;color:#fff} .v-red{color:#c4271c}.v-green{color:#1e7b3a}
    .v-dock{position:absolute;left:10px;right:10px;bottom:92px;z-index:40;background:var(--app-card);border-radius:28px;padding:8px;box-shadow:0 0 0 .5px var(--app-hairline),0 6px 24px rgba(0,0,0,.10)}`;
  document.head.append(css);
}

module.exports = {
  n: 26,
  title: 'Долги: список и верх экрана',
  page: 'Деньги · Долги',
  route: '/money?tab=debts',
  el: '.screen[data-role="top"] .screen-scroll',
  now: 'Две суммы, «Платежи», «Список должников» и только потом люди. На экран помещается трое.',
  cut: { y: 0, h: 844 },
  seed,
  tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026, один день — для выводов мало.', items: [{ what: 'Раскрыть должника', n: 5 }, { what: 'Платежи', n: 1 }, { what: 'Excel', n: 1 }, { what: 'Список должников', n: 0 }, { what: 'Нам должны · Мы должны', n: 0 }] },
    logic: [
      { bad: 'Пришли за должником, а до него две суммы и две строки. Первый человек — почти с середины.', fix: 'Люди — сразу. Платежи и PDF — значком или ниже.' },
      { bad: 'Красные все суммы: и просроченные, и те, чей срок впереди. Просрочку выдают лишь серые слова и маленькая точка.', fix: 'Красное — только просрочка.' },
      { bad: '«Просрочен 46 дн.» стоит у всей суммы компании. На рисунке это 9,009, а срок вышел только у 5,848.50: декабрь — до 15/01.', fix: 'Просроченное и то, чему срок не подошёл, — разными суммами.' },
      { bad: 'У просроченных телефона не видно: строка обрезана на «1 машина…». А у остальных не сказано, когда ждать деньги.', fix: 'Срок — у каждого, позвонить — одним касанием.' },
      { bad: '«Список должников» — без компаний, хотя на экране они первые. Из названия это не понять.', fix: 'Назвать «Частные, PDF» или собирать PDF из отмеченных.' },
    ],
    less: ['Большие плитки сумм: хватит одной строки.', 'Машины и заказы под именем: они внутри.', 'Карточки: списком влезает вдвое больше.', 'AED у каждой суммы.'],
  },
  variants: [
    {
      name: 'Только имена', kind: 'look', fixes: [1, 2],
      what: 'Одна сумма сверху и сплошной список. У человека — имя, срок, сколько. Платежи и PDF — под «⋯».',
      plus: 'у каждого видно, когда ждать деньги: «до 15/01». Сейчас срок виден, только если раскрыть.',
      against: '«мы должны и нам должны — вкладками, свайпами» (v0.30). Здесь «Мы должны» — строка под списком.',
      dom: () => {
        const { list, owe, all, m, icon, put, row } = V;
        put(`<div class="v-row v-sp" style="padding:0 4px"><div><div class="v-dim">Нам должны</div><div class="v-big">${m(all(list, 'total'))}</div></div><button class="v-round">${icon.dots}</button></div>
          <div class="v-list">${list.map((d) => row(d)).join('')}</div>
          <button class="v-card v-row v-sp" style="min-height:56px;padding:0 18px"><span>Мы должны</span><span class="v-row" style="gap:6px"><b class="v-num">${m(all(owe, 'total'))}</b><span style="color:var(--app-label-3);display:flex">${icon.go}</span></span></button>`);
      },
    },
    {
      name: 'Просрочено и ждём', kind: 'place', fixes: [2, 3, 5],
      what: 'Суммы сверху, как сейчас. Сначала просроченное, ниже — чей срок впереди, в самом низу «Платежи» и «Частные, PDF».',
      plus: 'долг компании делится сам. Видно, сколько просить сегодня, а что придёт позже.',
      dom: () => {
        const { list, all, m, put, row, sides, papers, ddmm } = V;
        const late = list.filter((d) => d.late);
        const wait = list.filter((d) => d.wait).sort((a, b) => a.next.localeCompare(b.next) || b.wait - a.wait);
        const none = list.filter((d) => !d.late && !d.wait);
        put(`${sides()}<div class="v-head"><span class="v-red">Просрочено</span><span class="v-num v-red">${m(all(late, 'late'))}</span></div>
          <div class="v-list">${late.map((d) => row(d, { sum: m(d.late), sub: `${d.days} дн.${d.late < d.total ? ` · всего ${m(d.total)}` : ''}` })).join('')}</div>
          <div class="v-head"><span>Ждём</span><span class="v-num">${m(all(wait, 'wait') + all(none, 'total'))}</span></div>
          <div class="v-list">${wait.map((d) => row(d, { sum: m(d.wait), sub: `до ${ddmm(d.next)}` })).join('')}${none.map((d) => row(d)).join('')}</div>${papers}`);
      },
    },
    {
      name: 'Когда придут деньги', kind: 'look', fixes: [2, 3],
      what: 'Вместо списка людей — календарь денег: что уже должно быть у вас и что придёт в какой день. Самый смелый вариант.',
      plus: 'считает наперёд: сколько придёт к сроку и сколько останется, если отдать всё, что должны вы.',
      against: '«мы должны и нам должны — вкладками» (v0.30). Здесь ваш долг — касанием по «Отдать».',
      dom: () => {
        const { list, owe, all, m, put, row, ddmm, today } = V;
        const days = [...new Set(list.flatMap((d) => d.terms.filter((t) => t.due >= today).map((t) => t.due)))].sort();
        const wait = all(list, 'wait');
        const names = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
        const due = all(owe, 'total');
        const step = (dot, head, sum, people) => `<div style="position:relative;padding:0 0 18px 26px"><span style="position:absolute;left:0;top:6px;width:12px;height:12px;border-radius:6px;background:${dot}"></span><span style="position:absolute;left:5px;top:22px;bottom:0;width:2px;background:var(--app-hairline)"></span>
          <div class="v-row v-sp" style="margin-bottom:8px;font-size:17px"><b>${head}</b><b class="v-num">${sum}</b></div><div class="v-list">${people}</div></div>`;
        put(`<div class="v-card"><div class="v-dim">Придёт до ${ddmm(days.at(-1))}</div><div class="v-big" style="margin:2px 0 8px">${m(wait)}</div><div class="v-num v-dim" style="font-size:15px">Отдать ${m(due)} &nbsp;·&nbsp; <b style="color:var(--mantine-color-text)">останется ${m(wait - due)}</b></div></div>
          <div>${step('#c4271c', '<span class="v-red">Уже пора</span>', `<span class="v-red">${m(all(list, 'late'))}</span>`, list.filter((d) => d.late).map((d) => row(d, { sum: m(d.late), sub: `${d.days} дн.`, style: 'min-height:58px;padding:7px 14px' })).join(''))}
          ${days.map((day) => { const who = list.filter((d) => d.terms.some((t) => t.due === day)); const of = (d) => d.terms.filter((t) => t.due === day).reduce((s, t) => s + t.dueFils, 0); return step('#1c1c1e', `${ddmm(day)}, ${names[new Date(day).getUTCDay()]}`, m(who.reduce((s, d) => s + of(d), 0)), who.map((d) => row(d, { sum: m(of(d)), sub: d.company ? 'счёт за месяц' : 'обещал в расписке', style: 'min-height:58px;padding:7px 14px' })).join('')); }).join('')}${step('#c7c7cc', 'Без срока', m(all(list.filter((d) => !d.late && !d.wait), 'total')), list.filter((d) => !d.late && !d.wait).map((d) => row(d, { sub: 'день не назван', style: 'min-height:58px;padding:7px 14px' })).join(''))}</div>`);
      },
    },
    {
      name: 'Смахнуть строку', kind: 'act', fixes: [1, 4],
      against: 'сдвиг листает на «Мы должны»: «вкладками, свайпами» (v0.30). Здесь туда — касанием.',
      cut: { y: 190, h: 270 },
      what: 'Строку ведут пальцем. Вправо — записать оплату. Влево — позвонить или напомнить. Раскрывать должника не нужно.',
      plus: 'оплата, звонок и напоминание — прямо из списка. Напоминание сначала показывается, само не уходит.',
      dom: () => {
        const { list, put, row, sides, papers } = V;
        V.swipe = (html) => put(`${sides()}<div class="v-list">${list.map((d, i) => (i === 1 && html ? html(row(d)) : row(d))).join('')}</div>${papers}`);
        V.swipe();
      },
      steps: [
        { say: 'Вправо — оплата', do: (page) => page.evaluate(() => {
          const { icon } = V;
          V.swipe((r) => `<div style="position:relative;background:#1e7b3a;overflow:hidden"><span class="v-row" style="position:absolute;left:18px;top:0;bottom:0;color:#fff;font-weight:600;gap:8px">${icon.cash} Оплата</span><div style="transform:translateX(124px)">${r}</div></div>`);
        }) },
        { say: 'Влево — позвонить, напомнить', do: (page) => page.evaluate(() => {
          const { icon } = V;
          V.swipe((r) => `<div style="position:relative;overflow:hidden;background:var(--app-card)"><div style="position:absolute;right:0;top:0;bottom:0;display:flex;font-size:13px;font-weight:600"><button style="width:88px;background:#1c1c1e;color:#fff;display:grid;place-items:center;align-content:center;gap:2px">${icon.call}Позвонить</button><button style="width:88px;background:#1e7b3a;color:#fff;display:grid;place-items:center;align-content:center;gap:2px">${icon.chat}Напомнить</button></div><div style="transform:translateX(-176px)">${r.replace('class="v-body"', 'class="v-body" style="opacity:0"')}</div></div>`);
        }) },
      ],
    },
    {
      name: 'Обзвон', kind: 'act', fixes: [2, 4],
      cut: { y: 112, h: 334 },
      what: 'Кнопка «Обзвонить» ведёт по просроченным: человек, сумма, телефон. Поговорили — отметили, и сразу следующий.',
      plus: 'обещание записывается: «обещал 03/01» встанет в списке, а в этот день появится в «Сегодня».',
      dom: () => {
        const { list, put, row, sides, icon, term } = V;
        V.soon = (n) => V.ddmm(new Date(Date.now() + 4 * 3600e3 + n * 86400e3).toISOString());
        V.said = (d) => put(`${sides()}<button class="v-btn v-ink" style="flex:none">${icon.call} Обзвонить · ${list.filter((x) => x.late).length - (d ? 1 : 0)}</button><div class="v-list">${list.map((x) => row(x, x === d ? { sub: `<b style="color:var(--mantine-color-text)">обещал ${V.soon(3)}</b>` } : { sub: term(x) })).join('')}</div>`);
        V.said();
      },
      steps: [{ say: 'Первый: самый старый долг', do: (page) => page.evaluate(() => {
        const { list, put, icon, m } = V;
        const d = list[0];
        put(`<div class="v-card" style="padding:18px 20px 20px"><div class="v-row v-sp"><span class="v-dim">1 из 4</span><button style="min-height:44px;margin:-10px 0;color:var(--app-label-2);font-weight:600">Пропустить</button></div>
          <div class="v-row" style="margin:12px 0 14px;gap:12px">${d.face}<div><b style="font-size:20px">${d.name}</b><div class="v-dim v-num" style="font-size:15px">${d.phone}</div></div></div>
          <div class="v-row v-sp" style="align-items:baseline"><span class="v-big">${m(d.late)}</span><span class="v-red" style="font-weight:600">${d.days} дн.</span></div>
          <div class="v-row" style="gap:8px;margin:16px 0 18px"><button class="v-btn v-ink">${icon.call} Позвонить</button><button class="v-round">${icon.chat}</button><button class="v-round">${icon.cash}</button></div>
          <div class="v-dim" style="margin-bottom:8px">Обещал заплатить</div><div class="v-row" style="gap:8px"><button class="v-chip" style="flex:1">Завтра</button><button class="v-chip" style="flex:1">${V.soon(3)}</button><button class="v-chip" style="flex:none">Не ответил</button></div></div>`);
      }) }, { say: 'Обещал — видно в списке, осталось трое', do: (page) => page.evaluate(() => V.said(V.list[0])) }],
    },
    {
      name: 'Весы', kind: 'look', fixes: [1],
      against: '«мы должны и нам должны — вкладками, свайпами» (v0.30). Здесь это один список.',
      what: 'Кто должен вам и кому должны вы — одним списком: плюс и минус. Сверху две полоски: чья сторона тяжелее.',
      plus: 'одно число: сколько останется, когда все рассчитаются — и с вами, и вы.',
      dom: () => {
        const { list, owe, all, m, put, row, icon } = V;
        const a = all(list, 'total');
        const b = all(owe, 'total');
        const faceOf = (name) => `<span style="width:40px;height:40px;border-radius:12px;background:var(--app-fill);display:grid;place-items:center;font-weight:700;font-size:15px;flex:0 0 auto">${name.split(' ').slice(0, 2).map((x) => x[0]).join('')}</span>`;
        const both = [...list.map((d) => ({ d, v: d.total })), ...owe.map((o) => ({ d: { ...o, face: faceOf(o.name) }, v: -o.total }))].sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
        put(`<div class="v-card"><div class="v-row v-sp" style="align-items:flex-start"><div><div class="v-dim">Когда все рассчитаются</div><div class="v-big" style="margin:2px 0 14px">${m(a - b, 1)}</div></div><button class="v-round" style="margin:-4px -4px 0 0">${icon.dots}</button></div>
          ${[['Нам должны', a, '#1e7b3a'], ['Мы должны', b, '#8e8e93']].map(([t, v, c]) => `<div class="v-row v-sp v-num" style="font-size:15px;margin-bottom:5px"><span>${t}</span><b>${m(v)}</b></div><div style="height:10px;border-radius:5px;background:var(--app-fill);margin-bottom:12px"><div style="height:10px;border-radius:5px;width:${(v / a) * 100}%;background:${c}"></div></div>`).join('')}</div>
          <div class="v-list">${both.map(({ d, v }) => row(d, { sum: v > 0 ? `<span class="v-green">${m(v, 1)}</span>` : m(v), ...(v < 0 ? { sub: 'отдать' } : {}) })).join('')}</div>`);
      },
    },
    {
      name: 'Пришли деньги', kind: 'act',
      cut: { y: 112, h: 420 },
      what: 'Сверху поле: сколько пришло. Вписали сумму из банка — остались те, чей это долг. Записать — одно касание.',
      plus: 'приложение узнаёт плательщика по сумме: ищет такой же долг, месяц или инвойс. Сейчас клиента выбираете вы.',
      dom: () => {
        const { list, put, row, sides } = V;
        V.find = (v, on) => `<div class="v-card v-row v-sp" style="min-height:60px;padding:0 18px;${on ? 'box-shadow:inset 0 0 0 1.5px #1c1c1e' : ''}"><span class="v-dim" style="font-size:16px">Пришло</span><b class="v-num" style="font-size:22px;${on ? '' : 'color:var(--app-label-3)'}">${v}</b></div>`;
        put(`${V.find('0.00')}${sides()}<div class="v-list">${list.map((d) => row(d)).join('')}</div>`);
      },
      steps: [{ say: 'Вписали 1,270.50 — это ноябрь компании', do: (page) => page.evaluate(() => {
        const { put, row, m, icon, by } = V;
        const d = by('Blue Dune');
        const nov = d.months[0];
        const near = by('Lina');
        put(`${V.find(m(nov.due), true)}<div class="v-head"><span>Точно совпало</span></div><div class="v-list" style="padding-bottom:14px">${row(d, { sub: `ноябрь · ${nov.jobs} заказ`, sum: m(nov.due) })}<div style="padding:4px 16px 0"><button class="v-btn v-ink" style="width:100%">${icon.ok} Записать оплату</button></div></div>
          <div class="v-head"><span>Похоже</span></div><div class="v-list">${row(near, { sub: `пришло на ${m(nov.due - near.total)} больше` })}</div>`);
      }) }],
    },
    {
      name: 'По возрасту', kind: 'look', fixes: [2, 3],
      cut: { y: 112, h: 440 },
      what: 'Одна полоса на весь долг: серое — срок не подошёл, чем темнее красный, тем старее долг. Плиток нет.',
      plus: 'касание по куску полосы оставляет в списке только эти долги. Самые старые — на виду.',
      against: '«мы должны и нам должны — вкладками» (v0.30). Здесь «Мы должны» — под «⋯».',
      dom: () => {
        const { list, all, m, put, row, icon, ddmm } = V;
        const terms = list.flatMap((d) => (d.terms.length ? d.terms.map((t) => ({ d, t })) : [{ d, t: { dueFils: d.total, days: 0 } }]));
        const kinds = [['Срок впереди', 'var(--app-label-3)', (n) => !n], ['До 2 недель', '#f0b4af', (n) => n > 0 && n <= 14], ['2–4 недели', '#dd6a61', (n) => n > 14 && n <= 30], ['Больше месяца', '#a81c12', (n) => n > 30]];
        const parts = kinds.map(([name, c, is]) => ({ name, c, is, sum: terms.filter((x) => is(x.t.days)).reduce((s, x) => s + x.t.dueFils, 0) }));
        V.age = (on) => {
          const shown = on === undefined ? list.map((d) => row(d)) : terms.filter((x) => parts[on].is(x.t.days)).sort((x, y) => y.t.days - x.t.days).map((x) => row(x.d, { sum: m(x.t.dueFils), sub: `${x.t.month ? ['', 'январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'][Number(x.t.month.slice(5))] + ' · ' : ''}${x.t.days ? `${x.t.days} дн.` : `до ${ddmm(x.t.due)}`}` }));
          put(`<div class="v-card" style="padding-bottom:10px"><div class="v-row v-sp" style="align-items:flex-start"><div><div class="v-dim">Нам должны</div><div class="v-big">${m(all(list, 'total'))}</div></div><button class="v-round" style="margin:-4px -4px 0 0">${icon.dots}</button></div>
            <div style="display:flex;gap:3px;height:16px;margin:12px 0 10px">${parts.map((p, i) => `<span style="flex:${p.sum};min-width:6px;background:${p.c};border-radius:5px;${on !== undefined && on !== i ? 'opacity:.3' : ''}"></span>`).join('')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 14px">${parts.map((p, i) => `<button class="v-row" style="gap:8px;min-height:46px;${on !== undefined && on !== i ? 'opacity:.4' : ''}"><span style="width:10px;height:10px;border-radius:5px;background:${p.c};flex:0 0 auto"></span><span class="v-num"><span class="v-dim" style="display:block;line-height:1.2">${p.name}</span><b>${m(p.sum)}</b></span></button>`).join('')}</div></div>
            <div class="v-list">${shown.join('')}</div>`);
        };
        V.age();
      },
      steps: [{ say: 'Коснулись «2–4 недели»', do: (page) => page.evaluate(() => V.age(2)) }],
    },
    {
      name: 'Отметить нескольких', kind: 'place', fixes: [1, 5],
      against: 'компании в «Список должников» не входят (№76: «не для клиентов компаний»). Здесь войдут, только если отметите сами.',
      cut: { y: 356, h: 488 },
      say: 'Как стоит: низ экрана',
      what: 'Список начинается сразу. Суммы «нам» и «мы» — внизу, под большим пальцем. Касание по буквам слева отмечает человека.',
      plus: 'отметили троих — видна их общая сумма, и PDF или напоминания — сразу на всех. Уходят после вашей проверки.',
      dom: () => {
        const { list, put, row, screen, make, sides, icon } = V;
        V.mark = (on) => put(`<div class="v-row v-sp" style="padding:0 4px 0 16px;min-height:44px;margin-bottom:-6px"><b style="font-size:18px">${on.length ? `Отмечено ${on.length}` : `Должников: ${list.length}`}</b><button class="v-round" style="height:44px;width:44px">${on.length ? icon.x : icon.dots}</button></div><div class="v-list">${list.map((d, i) => row({ ...d, face: on.includes(i) ? `<span style="width:40px;height:40px;border-radius:20px;background:#1c1c1e;color:#fff;display:grid;place-items:center;flex:0 0 auto">${icon.ok}</span>` : d.face }, on.includes(i) ? { style: 'background:var(--app-fill)' } : {})).join('')}</div>`);
        V.mark([]);
        V.dock = make(`<div class="v v-dock">${sides()}</div>`);
        V.dock.querySelector('.v-seg').style.cssText = 'background:none;padding:0';
        V.dock.querySelector('.on').style.background = 'var(--app-fill)';
        screen.append(V.dock);
      },
      steps: [{ say: 'Отметили троих', do: (page) => page.evaluate(() => {
        const { list, m, icon, make } = V;
        const on = [3, 4, 5];
        V.mark(on);
        const sum = on.reduce((s, i) => s + list[i].total, 0);
        V.dock.replaceWith(make(`<div class="v v-dock v-row v-sp" style="padding:10px 10px 10px 18px"><div class="v-num"><span class="v-dim">Отмечено 3</span><br><b style="font-size:20px">${m(sum)}</b></div><div class="v-row" style="gap:8px"><button class="v-round">${icon.pdf}</button><button class="v-btn v-ink" style="flex:none">${icon.chat} Напомнить</button></div></div>`));
      }) }],
    },
    {
      name: 'Компании по месяцам', kind: 'place', pick: true, fixes: [1, 2, 3],
      against: '«раскрывающимся списком каждого клиента» (v0.30). Здесь месяцы видны и так, а работы месяца (v0.69) — кнопкой.',
      cut: { y: 190, h: 440 },
      what: 'Компании — наверху, их месяцы видны сразу: какой просрочен, какой ждёт. Остальные — ниже списком, сначала просроченные.',
      plus: 'касание по месяцу — и тут же его оплата, выписка или работы. Компанию больше не раскрывают.',
      dom: () => {
        const { list, m, put, row, icon, sides, papers } = V;
        const names = ['', 'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
        const { ddmm } = V;
        V.firms = (open) => {
          const firm = (d, k) => `<div class="v-list" style="padding-bottom:14px"><div class="v-row" style="padding:12px 16px 10px;gap:12px">${d.face}<b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${d.name}</b><b class="v-num">${m(d.total)}</b></div>
            <div style="display:flex;gap:8px;padding:0 14px">${d.terms.map((t, i) => { const on = open && k === 0 && i === 0; return `<button style="flex:1;max-width:${d.terms.length < 3 ? '50%' : 'none'};min-width:0;border-radius:14px;padding:8px 10px;background:${on ? '#1c1c1e;color:#fff' : t.days ? '#fde7e6' : 'var(--app-fill)'}"><span style="display:block;font-size:14px;font-weight:600;${t.days && !on ? 'color:#c4271c' : ''}">${names[Number(t.month.slice(5))]}</span><b class="v-num" style="font-size:16px;display:block">${m(t.dueFils)}</b><span style="font-size:12px;${on ? 'opacity:.75' : t.days ? 'color:#c4271c' : 'color:var(--app-label-2)'}">${t.days ? `${t.days} дн.` : `до ${ddmm(t.due)}`}</span></button>`; }).join('')}</div>
            ${open && k === 0 ? `<div class="v-row" style="gap:8px;padding:10px 14px 0"><button class="v-btn v-ink">Оплата</button><button class="v-btn">Выписка</button><button class="v-btn">Работы</button></div>` : ''}</div>`;
          const firms = list.filter((d) => d.company).sort((a, b) => b.total - a.total);
          put(`${sides()}${firms.filter((d) => d.terms.length > 1).map(firm).join('')}<div class="v-list">${list.filter((d) => !d.company || d.terms.length < 2).map((d) => row(d)).join('')}</div>${papers}`);
        };
        V.firms(false);
      },
      steps: [{ say: 'Коснулись «Октябрь»', do: (page) => page.evaluate(() => V.firms(true)) }],
    },
  ],
};
