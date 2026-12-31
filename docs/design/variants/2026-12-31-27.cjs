/*
 * №27 (ZIP 31/12/2026): «Деньги · Долги» с раскрытой компанией — месяцы, машины, кнопки (список и верх экрана — №26; экран «По
 * месяцам» — №28, его описание берёт отсюда seed и tools). Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-27.cjs
 * Данные — демо и придуманные: компания с четырьмя месяцами и 35 заказами, рядом частные клиенты.
 */

/** A company as heavy as a garage's: a paid month, one half paid, one overdue, one not due yet, two cars still here — and three small debts beside it. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { issueInvoice, createDebt } = await import('/src/services/money.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder, loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    const { addItem, setDone } = await import('/src/services/estimate.ts');
    const { approveAll } = await import('/src/services/flow.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
    const [Y, M] = today.split('-').map(Number);
    /** Day `d` of the month `back` months ago — never after today. */
    const day = (back, d) => {
      const x = new Date(Date.UTC(Y, M - 1 - back, d)).toISOString().slice(0, 10);
      return x > today ? today : x;
    };
    const at = (d, hm, fn) => runAt(new Date(`${d}T${hm}:00+04:00`).toISOString(), fn);
    const signature = await demoSignature(5);
    const make = (c, [code, number, mk, model], emirate = 'DXB') => createVehicle(c.id, { plate: { emirate, code, number }, make: mk, model });
    // One job gone on credit: its invoice on the day, the work — on it or `came` before; a person — with the day signed.
    const owe = async (c, v, d, fils, words, { came = d, due } = {}) => {
      const o = await at(came, '09:00', () => createOrder({ customerId: c.id, vehicleId: v.id, complaint: words[0], arrivedNow: true }));
      await at(d, '10:00', async () => {
        await addItem(o.id, { kind: 'labor', block: 'A', titleRu: words[0], titleEn: words[1], unitPriceFils: fils });
        await approveAll(o.id);
        for (const i of await db.items.where('orderId').equals(o.id).toArray()) if (!i.done) await setDone(i.id, true);
        await issueInvoice(o.id, 'tax_invoice', { day: d });
        if (due) await createDebt(o.id, bundleAmountDue(await loadOrderBundle(o.id)), due, signature);
        const left = new Date(`${d}T18:00:00+04:00`).toISOString();
        await db.orders.update(o.id, { stage: 'delivered', stageChangedAt: left, deliveredAt: left, outcome: 'completed' });
      });
      return o;
    };
    const firm = await createCustomer({ name: 'Yusuf Rahman', phone: '050 700 1001', companyName: 'Palm Route Transport LLC', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const cars = [];
    for (const x of [['H', '20417', 'Toyota', 'Hiace'], ['H', '20418', 'Mitsubishi', 'Canter'], ['J', '61130', 'Nissan', 'Urvan'], ['M', '7754', 'Toyota', 'Hilux'], ['K', '33092', 'Isuzu', 'NPR'], ['L', '90215', 'Hyundai', 'H1'], ['H', '20433', 'Toyota', 'Coaster'], ['R', '1876', 'Mitsubishi', 'Pajero']]) cars.push(await make(firm, x));
    const W = [['Замена масла', 'Oil service'], ['Тормозные колодки', 'Brake pads'], ['Ремонт кондиционера', 'AC repair'], ['Диагностика', 'Diagnostics'], ['Подвеска', 'Suspension repair'], ['Аккумулятор', 'Battery'], ['Шины', 'Tyres']];
    const go = async (back, rows) => { for (const [d, car, fils, w, came] of rows) await owe(firm, cars[car], day(back, d), fils, W[w], came ? { came } : {}); };
    // Three months ago — paid; two — half paid; the last — owed whole and late; this one — not due yet.
    await go(3, [[4, 0, 42000, 0], [11, 2, 96000, 4], [23, 4, 61000, 1]]);
    await go(2, [[3, 1, 118000, 4], [8, 3, 24000, 0], [14, 6, 87000, 2], [21, 0, 36000, 1], [28, 5, 152000, 4]]);
    await addDebtPayment({ customerId: firm.id, amountFils: 208950, method: 'transfer', date: day(2, 6), note: '' });
    await addDebtPayment({ customerId: firm.id, amountFils: 240450, method: 'transfer', date: day(1, 14), note: '' });
    await go(1, [[1, 7, 64000, 3], [2, 2, 128000, 4], [2, 0, 35000, 0], [4, 1, 41000, 0], [6, 4, 17000, 3], [9, 3, 139000, 2], [9, 5, 26000, 3], [12, 6, 47000, 1], [15, 1, 176000, 4, day(2, 30)], [17, 0, 29000, 5], [19, 2, 38000, 0], [22, 7, 97000, 6], [25, 4, 58000, 1], [28, 5, 31500, 0]]);
    await go(0, [[1, 1, 137500, 4], [3, 0, 98000, 2], [3, 3, 41000, 0], [5, 5, 17000, 3], [8, 4, 52000, 5], [10, 2, 27000, 0], [11, 6, 14000, 3], [13, 0, 46000, 1], [15, 7, 73000, 4], [18, 1, 29500, 0], [20, 3, 84000, 6], [22, 5, 23000, 0], [26, 4, 66000, 1]]);
    for (const [d, car, fils, w] of [[Math.max(1, Number(today.slice(8)) - 1), 2, 45000, 1], [Number(today.slice(8)), 6, 130000, 2]]) {
      const o = await at(day(0, d), '09:30', () => createOrder({ customerId: firm.id, vehicleId: cars[car].id, complaint: W[w][0], arrivedNow: true }));
      await addItem(o.id, { kind: 'labor', block: 'A', titleRu: W[w][0], titleEn: W[w][1], unitPriceFils: fils });
      await approveAll(o.id);
    }
    const person = (name, phone) => createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const daniel = await person('Daniel Costa', '050 700 1003');
    await owe(daniel, await make(daniel, ['P', '3391', 'Honda', 'Civic']), day(0, 9), 75000, W[4], { due: day(0, 24) });
    const lina = await person('Lina Haddad', '050 700 1004');
    await owe(lina, await make(lina, ['S', '88205', 'Kia', 'Sorento']), day(0, 18), 120000, W[2], { due: day(-1, 5) });
  });
}

/** The words and pieces every option takes (№27 and №28). Figures — from the app's own services: months, terms, payments, jobs. */
async function tools() {
  const { db } = await import('/src/db/db.ts');
  const { loadWorkMonths } = await import('/src/services/workMonths.ts');
  const { loadDebtors } = await import('/src/services/debts.ts');
  const { customerAccount } = await import('/src/services/account.ts');
  const { accountDue, payDayOf } = await import('/src/domain/debts.ts');
  const { dubaiDate, daysBetween, monthLong } = await import('/src/domain/dates.ts');
  const today = dubaiDate();
  const firm = (await db.customers.toArray()).find((c) => c.companyName?.startsWith('Palm Route'));
  const view = await loadWorkMonths(firm.id);
  const debt = (await loadDebtors()).find((d) => d.customer.id === firm.id);
  const pays = (await customerAccount(firm.id)).payments.map((p) => ({ date: p.date, fils: p.amountFils, keys: p.parts.map((x) => x.key) })).sort((a, b) => a.date.localeCompare(b.date));
  const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const plus = (n) => new Date(new Date(today).getTime() + n * 86400e3).toISOString().slice(0, 10);
  const plates = new Map([...document.querySelectorAll('.plate')].map((p) => [p.querySelector('.num')?.textContent, p.outerHTML]));
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  // Its months, the oldest first — as the account counts them.
  const months = view.months
    .map((x) => {
      const due = accountDue(x.month, payDayOf(firm));
      const name = cap(monthLong(x.month, 'ru').replace(/ \d+.*$/, ''));
      const works = x.works.map((w) => {
        const j = view.jobs.get(w.orderId);
        const came = dubaiDate(j.order.arrivedAt ?? j.order.createdAt);
        return { id: w.orderId, open: w.kind === 'open', date: w.date, day: Number(w.date.slice(8)), dd: ddmm(w.date), came, moved: w.kind === 'job' && came.slice(0, 7) !== w.date.slice(0, 7), n: j.order.number, inv: w.number, car: `${j.vehicle.make} ${j.vehicle.model}`, num: j.vehicle.plate.number, plate: plates.get(j.vehicle.plate.number) ?? '', total: w.totalFils, left: w.leftFils, paidOn: w.paidOn };
      });
      return { key: x.month, name, short: name.slice(0, 3), total: x.totalFils, left: x.leftFils, paid: x.totalFils - x.leftFils, count: works.length - x.open, open: x.open, due, late: x.leftFils > 0 && due < today ? daysBetween(due, today) : 0, works, works0: works.filter((w) => w.left > 0) };
    })
    .reverse();
  const add = (x, k) => x.reduce((s, y) => s + y[k], 0);
  const owing = months.filter((x) => x.left > 0);
  const late = owing.filter((x) => x.late);
  const wait = owing.filter((x) => !x.late);
  const m = (fils) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const many = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c}`;
  const jobs = (n) => many(n, 'заказ', 'заказа', 'заказов');
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:0 0 auto">${d}</svg>`;
  const icon = {
    dots: S('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>'), ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>'), go: S('<path d="m9 6 6 6-6 6"/>', 18), back: S('<path d="m15 6-6 6 6 6"/>'), down: S('<path d="m6 9 6 6 6-6"/>', 18), up: S('<path d="m6 15 6-6 6 6"/>', 18),
    plus: S('<path d="M12 5v14M5 12h14"/>'), call: S('<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'), chat: S('<path d="m3 21 1.700-3.800a9 9 0 1 1 3.400 2.900z"/>'), cash: S('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.500"/>'),
    pdf: S('<path d="M14 3v5h5M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 13h6M9 17h4"/>'), clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), find: S('<circle cx="10" cy="10" r="6"/><path d="m21 21-6-6"/>'), lock: S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'), cal: S('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>'), split: S('<path d="M12 4v5M12 9c0 4-7 3-7 10M12 9c0 4 7 3 7 10M12 9v10"/>'), flag: S('<path d="M5 21V4M5 5h12l-2 4 2 4H5"/>'), user: S('<circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>'), car: S('<path d="M5 17H3v-6l2-5h11l4 5h1v6h-2M9 17h6M3 11h17"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'), pen: S('<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>'), list: S('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const card = document.querySelector('.debt-card.is-open');
  const V = (window.V = { firm, view, debt, today, months, owing, late, wait, pays, card, m, many, jobs, icon, make, ddmm, plus, add, plates, all: add(owing, 'left'), lateSum: add(late, 'left'), waitSum: add(wait, 'left'), face: card?.querySelector('.list-row > *')?.outerHTML ?? '', name: firm.companyName });
  V.by = (i) => months[months.length - 1 - i]; // 0 — this month, 1 — the last one
  V.term = (x) => (x.left <= 0 ? '<span class="v-green">оплачен</span>' : x.late ? `<span class="v-red">просрочен ${x.late} дн.</span>` : `до ${ddmm(x.due)}`);
  /** The company's card, drawn anew (everything round it stays the app's); its top stays under the header. */
  V.put = (html) => {
    const at = V.at ?? card;
    at.replaceWith((V.at = make(html)));
    V.top();
  };
  V.top = () => {
    const box = document.querySelector('.screen[data-role="top"] .screen-scroll');
    document.querySelector('.screen[data-role="top"] .screen-body').style.paddingBottom = '330px';
    box.scrollTop += (V.at ?? card).getBoundingClientRect().top - 74;
  };
  /** The months' screen, its body drawn anew. */
  V.body = (html) => {
    const at = V.at ?? document.querySelector('.screen[data-role="top"] .screen-body');
    const next = make(`<div class="v v-page">${html}</div>`);
    if (V.at) at.replaceWith(next);
    else at.replaceChildren(next);
    V.at = next;
  };
  V.head = (sub, right = `<b class="v-num" style="font-size:18px">${m(V.all)}</b>${icon.up}`) => `<div class="v-row" style="padding:14px 16px 12px">${V.face}<span class="v-body"><b class="v-two">${V.name}</b><span class="v-dim">${sub}</span></span>${right}</div>`;
  V.row = (x, { sub, sum = m(x.left), end = icon.go, bar = '' } = {}) => `<button class="v-line-row"><span class="v-body"><b>${x.name}</b><span class="v-dim">${sub ?? `${V.term(x)} · ${jobs(x.works0.length || x.count)}`}</span>${bar}</span><b class="v-num ${x.late ? 'v-red' : ''}">${sum}</b><span class="v-go">${end}</span></button>`;
  V.work = (w, { lead = '', sub, sum = m(w.left || w.total), end = icon.go, cls = '' } = {}) => `<button class="v-line-row v-tight ${cls}">${lead}<span class="v-body"><span>${w.car}</span><span class="v-row v-dim" style="gap:6px">${w.plate}${sub ?? (w.moved ? `<span style="color:#b25e00">работа ${ddmm(w.came)}</span>` : `№${w.n}`)}</span></span><b class="v-num">${sum}</b><span class="v-go">${end}</span></button>`;
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.76em;opacity:.65;font-weight:600} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left} .v b{font-weight:650}
    .v-page{display:flex;flex-direction:column;gap:12px;padding-bottom:130px} .v-card{background:var(--app-card);border-radius:var(--radius-group,24px);overflow:hidden} .v-pad{padding:16px}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums;white-space:nowrap} .v-big{font-size:32px;font-weight:700;line-height:1.1;letter-spacing:-.4px;font-variant-numeric:tabular-nums} .v-red{color:#c4271c}.v-green{color:#1e7b3a}
    .v .v-line-row{display:flex;align-items:center;gap:12px;width:100%;min-height:62px;padding:10px 14px 10px 16px;position:relative} .v .v-line-row::before{content:'';position:absolute;top:0;right:0;left:16px;border-top:.5px solid var(--app-hairline)} .v-list>.v-line-row:first-child::before{display:none} .v .v-tight{min-height:56px;padding-top:7px;padding-bottom:7px}
    .v-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px} .v-body>b,.v-body>span:first-child,.v-body>.v-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .v-body>b.v-two{white-space:normal} .v-go{color:var(--app-label-3);display:grid;margin-left:-4px} .v .plate{flex:0 0 auto}
    .v-day{width:26px;text-align:center;font-size:17px;font-weight:650;flex:0 0 auto;font-variant-numeric:tabular-nums} .v-head{display:flex;justify-content:space-between;align-items:baseline;padding:4px 16px 0;margin-bottom:-4px;font-size:17px;font-weight:700}
    .v .v-btn{height:48px;border-radius:24px;background:var(--app-fill);font-weight:600;font-size:16px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;padding:0 14px;min-width:0} .v .v-round{width:48px;height:48px;border-radius:24px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap;flex:0 0 auto} .v .v-ink{background:#1c1c1e;color:#fff}
    .v-seg{display:flex;gap:3px;background:var(--app-fill);border-radius:24px;padding:3px} .v .v-seg button{flex:1;height:44px;border-radius:21px;text-align:center;font-weight:600;font-size:15px} .v .v-seg button.on{background:var(--app-card);box-shadow:0 1px 3px rgba(0,0,0,.08)}
    .v-bar{display:flex;gap:2px;height:5px;margin-top:6px} .v-bar s{border-radius:3px;background:var(--app-fill)} .v-bar s.p{background:#1e7b3a}
    .v-field{height:46px;border-radius:14px;background:var(--app-fill);display:flex;align-items:center;gap:8px;padding:0 14px;color:var(--app-label-2)} .v-tick{width:26px;height:26px;border-radius:13px;border:1.5px solid var(--app-label-3);display:grid;place-items:center;flex:0 0 auto} .v-tick.on{background:#1c1c1e;border-color:#1c1c1e;color:#fff}
    .v-dock{position:absolute;left:12px;right:12px;bottom:92px;z-index:40;background:var(--app-card);border-radius:32px;padding:8px;display:flex;gap:8px;box-shadow:0 0 0 .5px var(--app-hairline),0 6px 24px rgba(0,0,0,.10)}`;
  document.head.append(css);
}

/** Down to the company, unfolded; its top under the header (the list above it is №26). */
async function open(page) {
  await page.locator('.debt-card', { hasText: 'Palm Route' }).locator('.list-row').first().click();
  await page.locator('.debt-card.is-open .debt-actions').waitFor();
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    const box = document.querySelector('.screen[data-role="top"] .screen-scroll');
    box.scrollTop += document.querySelector('.debt-card.is-open').getBoundingClientRect().top - 74;
  });
}

module.exports = {
  n: 27,
  title: 'Долг компании: месяцы и кнопки',
  page: 'Деньги · Долги, компания раскрыта',
  route: '/money?tab=debts',
  el: '.screen[data-role="top"] .screen-scroll',
  now: 'Раскрыли компанию — месяцы и под ними каждый заказ. Кнопки «Оплата» и «Выписка» — в самом низу, после всех машин.',
  cut: { y: 60, h: 560 },
  seed,
  open,
  tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026, один день — для выводов мало.', items: [{ what: 'Раскрыть компанию', n: 5 }, { what: 'Открыть месяц', n: 1 }, { what: 'Платежи', n: 1 }, { what: 'Оплата', n: 0 }, { what: 'Напомнить, Выписка, Инвойсы', n: 0 }] },
    logic: [
      { bad: '«Оплата», «Напомнить», «Выписка» стоят под всеми заказами. При 29 заказах это почти четыре экрана вниз, у вас заказов больше.', fix: 'Кнопки — сразу под именем компании.' },
      { bad: 'Под месяцем — все его заказы. А касание по месяцу открывает другой экран с ними же.', fix: 'Здесь — месяцы и суммы, заказы — внутри месяца.' },
      { bad: 'Здесь сверху старый месяц, в «По месяцам» — новый. Значок просроченного месяца здесь зелёный, там красный.', fix: 'Один порядок. Красное — только просрочка.' },
      { bad: '«Оплата» открывается с нулём, хотя приложение знает, что просрочено.', fix: 'Сразу вписать просроченное и отметить его месяцы.' },
      { bad: 'На вашем iPhone номер машины срезан снизу, а дня инвойса не видно.', fix: 'Две полные строки: машина, под ней номер и день.' },
    ],
    less: ['Плитку «По месяцам»: месяц открывает то же.', 'Плитку «Инвойсы»: они есть в «Выписке».', 'Плитку «Клиент»: открывать по имени.'],
  },
  variants: [
    {
      name: 'Месяцы и одна кнопка', kind: 'place', pick: true, fixes: [1, 2, 3, 4],
      what: 'Сверху — что просрочено, и кнопки. Ниже только месяцы, заказы — внутри месяца. Всё видно без прокрутки.',
      plus: '«Оплата» открывается сразу с просроченной суммой. Зелёная полоска — сколько месяца уже оплачено.',
      dom: () => {
        const { m, late, wait, lateSum, waitSum, owing, months, icon, row, term, jobs, ddmm, head, put } = V;
        const bar = (x) => (x.paid ? `<span class="v-bar"><s class="p" style="flex:${x.paid}"></s><s style="flex:${x.left}"></s></span>` : '');
        put(`<div class="v v-card">${head('8 машин · 29 заказов', icon.up)}
          <div style="padding:2px 16px 14px"><div class="v-dim">Просрочено</div><div class="v-big v-red">${m(lateSum)}</div><div class="v-dim" style="margin-top:4px">ещё <b class="v-num" style="color:var(--mantine-color-text)">${m(waitSum)}</b> — до ${ddmm(wait[0].due)}</div>
          <div class="v-row" style="gap:8px;margin-top:14px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.pdf} Выписка</button><button class="v-round">${icon.dots}</button></div></div>
          ${owing.map((x) => row(x, { sub: `${term(x)} · ${jobs(x.works0.length)}`, bar: bar(x) })).join('')}
          <button class="v-line-row" style="min-height:52px"><span class="v-body"><span class="v-dim" style="font-size:16px">Оплачен: ${months.filter((x) => !x.left).map((x) => x.name.toLowerCase()).join(', ')}</span></span><span class="v-go">${icon.go}</span></button></div>`);
      },
    },
    {
      name: 'Кнопки наверх', kind: 'place', fixes: [1, 5],
      what: 'Почти как сейчас: месяцы и машины под ними. Кнопки поднялись под имя, у месяца видны две машины, остальные — под «Ещё».',
      plus: 'поиск по номеру внутри компании: набрали три цифры — остались заказы этой машины во всех месяцах.',
      dom: () => {
        const { m, all, icon, owing, term, jobs, work, head, put } = V;
        put(`<div class="v v-card">${head('8 машин · 29 заказов')}
          <div class="v-row" style="gap:8px;padding:0 16px 10px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.pdf} Выписка</button><button class="v-round">${icon.dots}</button></div>
          <div style="padding:0 16px 12px"><div class="v-field">${icon.find} Номер машины</div></div>
          ${owing.map((x) => `<div class="v-line-row" style="background:var(--app-canvas);min-height:50px"><span class="v-body"><b>${x.name}</b><span class="v-dim">${term(x)}</span></span><b class="v-num ${x.late ? 'v-red' : ''}">${m(x.left)}</b><span class="v-go">${icon.go}</span></div>${x.works0.slice(0, 2).map((w) => work(w, { sub: `№${w.n} · ${w.dd}` })).join('')}${x.works0.length > 2 ? `<button class="v-line-row" style="min-height:46px;font-weight:600"><span class="v-body"><span>Ещё ${jobs(x.works0.length - 2)}</span></span><span class="v-go">${icon.down}</span></button>` : ''}`).join('')}</div>`);
      },
    },
    {
      name: 'По машинам', kind: 'look', fixes: [2, 5],
      what: 'Долг разложен по машинам, а не по месяцам: одна машина — одна строка. Раскрыли — её заказы за все месяцы.',
      plus: 'выписка на одну машину — если спорят о ней. Сейчас её заказы отмечают в выписке по одному. Самая дорогая — сверху.',
      dom: () => {
        const { m, owing, icon, jobs, head, put, ddmm } = V;
        const by = new Map();
        for (const x of owing) for (const w of x.works0) by.set(w.num, [...(by.get(w.num) ?? []), { ...w, late: x.late }]);
        const cars = [...by.values()].map((ws) => ({ ws, sum: ws.reduce((a, w) => a + w.left, 0), late: ws.some((w) => w.late) })).sort((a, b) => b.sum - a.sum);
        const line = (c, i) => `<button class="v-line-row v-tight" style="min-height:58px"><span class="v-body"><b>${c.ws[0].car}</b><span class="v-row v-dim" style="gap:6px">${c.ws[0].plate}${jobs(c.ws.length)}</span></span><b class="v-num">${m(c.sum)}</b><span class="v-go">${i ? icon.down : icon.up}</span></button>`;
        put(`<div class="v v-card">${head('8 машин · 29 заказов')}<div style="padding:0 16px 10px"><div class="v-seg"><button>Месяцы</button><button class="on">Машины</button></div></div>
          ${cars.map((c, i) => line(c, i) + (i ? '' : `<div style="background:var(--app-canvas);padding:6px 16px 12px">${c.ws.map((w) => `<div class="v-row v-sp" style="min-height:44px"><span>${ddmm(w.date)} <span class="v-dim">№${w.n}</span>${w.late ? ' <span class="v-red" style="font-size:14px">просрочен</span>' : ''}</span><span class="v-num">${m(w.left)}</span></div>`).join('')}<div class="v-row" style="gap:8px;margin-top:4px"><button class="v-btn" style="background:var(--app-card)">${icon.pdf} Выписка машины</button><button class="v-btn" style="background:var(--app-card);flex:0 1 auto">${icon.cash} Оплата</button></div></div>`)).join('')}</div>`);
      },
    },
    {
      name: 'Столбики месяцев', kind: 'look', fixes: [1, 2, 3],
      what: 'Месяцы — столбиками: серое оплачено, красное просрочено, чёрное ждёт срока. Касание столбика показывает месяц под ним.',
      plus: 'говорит, когда компания обычно платит, по её прошлым платежам. Видно, ждать или уже звонить.',
      dom: () => {
        const { m, months, by, icon, jobs, term, pays, head, put } = V;
        const top = Math.max(...months.map((x) => x.total));
        const days = pays.map((p) => Number(p.date.slice(8))).sort((a, b) => a - b);
        const on = by(1);
        put(`<div class="v v-card">${head('8 машин · 29 заказов')}
          <div class="v-row" style="align-items:flex-end;gap:10px;padding:4px 16px 0">${months.map((x) => `<button style="flex:1;text-align:center;border-radius:16px;padding:8px 0 10px;${x === on ? 'background:var(--app-canvas)' : ''}"><span class="v-num" style="font-size:13px;font-weight:600">${m(x.left || x.total).replace(/<i>.*<\/i>/, '')}</span><span style="display:flex;flex-direction:column;justify-content:flex-end;height:128px;width:44px;margin:4px auto 8px;gap:2px">${x.left ? `<s style="height:${(x.left / top) * 124}px;background:${x.late ? '#c4271c' : '#1c1c1e'};border-radius:8px"></s>` : ''}${x.paid ? `<s style="height:${(x.paid / top) * 124}px;background:#c7c7cc;border-radius:8px"></s>` : ''}</span><span style="font-size:15px;font-weight:${x === on ? 700 : 400}">${x.name}</span></button>`).join('')}</div>
          <div style="background:var(--app-canvas);margin:0 16px;border-radius:0 0 20px 20px;padding:14px"><div class="v-row v-sp"><span class="v-body"><b>${on.name}</b><span class="v-dim">${term(on)}</span></span><b class="v-num v-red" style="font-size:20px">${m(on.left)}</b></div>
          <div class="v-row" style="gap:8px;margin-top:12px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn" style="background:var(--app-card)">${jobs(on.count)} ${icon.go}</button></div></div>
          <div class="v-row" style="padding:16px"><span style="color:var(--app-label-2)">${icon.clock}</span><span>Обычно платит <b>${days[0]}–${days.at(-1)} числа</b></span></div>
          <button class="v-line-row"><span class="v-body"><span>Выписка, платежи, напомнить</span></span><span class="v-go">${icon.go}</span></button></div>`);
      },
    },
    {
      name: 'Разбить на платежи', kind: 'act', fixes: [1, 2],
      what: 'Компания просит платить частями. «Разбить» делит просроченное на три платежа, суммы и дни можно поправить.',
      plus: 'рассрочка: договорённость хранится у компании, и каждый её день сам встаёт в «Сегодня». Сейчас это держат в голове.',
      cut: { y: 60, h: 440 },
      dom: () => {
        const { m, lateSum, owing, icon, row, head, put } = V;
        put(`<div class="v v-card">${head(`просрочено <b class="v-red">${m(lateSum)}</b>`)}<div class="v-row" style="gap:8px;padding:0 16px 14px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.split} Разбить</button><button class="v-round">${icon.dots}</button></div>${owing.map((x) => row(x)).join('')}</div>`);
      },
      steps: [{ say: '«Разбить» — три платежа и их дни', do: async (page) => {
        await page.evaluate(() => {
          const { m, lateSum, waitSum, wait, icon, ddmm, plus, head, put } = V;
          const part = Math.floor(lateSum / 3 / 50000) * 50000;
          const sums = [part, part, lateSum - 2 * part];
          put(`<div class="v v-card">${head('рассрочка', icon.x)}<div style="padding:0 16px 14px"><div class="v-row v-sp" style="margin-bottom:10px"><span class="v-dim">Просрочено ${m(lateSum)}</span><div class="v-seg" style="width:150px">${[2, 3, 4].map((n) => `<button class="${n === 3 ? 'on' : ''}">${n}</button>`).join('')}</div></div>
            ${sums.map((s, i) => `<div class="v-row" style="min-height:58px;border-top:.5px solid var(--app-hairline)"><span class="v-dim" style="width:16px">${i + 1}</span><button class="v-chip">${icon.cal} ${ddmm(plus(7 * (i + 1) - 2))}</button><b class="v-num" style="margin-left:auto;font-size:19px">${m(s)}</b><span class="v-go">${icon.pen}</span></div>`).join('')}
            <button class="v-btn v-ink" style="width:100%;margin-top:10px">${icon.ok} Записать договорённость</button></div>
            <div class="v-line-row" style="min-height:52px"><span class="v-body"><span class="v-dim" style="font-size:15px">Декабрь отдельно: ${m(waitSum)} до ${ddmm(wait[0].due)}</span></span></div></div>`);
        });
      } }],
    },
    {
      name: 'Спорный инвойс', kind: 'act', fixes: [5],
      what: 'Компания не согласна с одним заказом. Коснулись его, отметили «Спорный» — он ушёл в отдельный список.',
      plus: 'спорное не попадает в сумму, которую просят сейчас, и в напоминание. Долг при этом не меняется, пока вы не решили.',
      cut: { y: 60, h: 430 },
      say: 'Коснулись заказа на 1,848.00',
      dom: () => {
        const { m, by, icon, work, head, put, lateSum } = V;
        const x = by(1);
        const list = x.works0.slice(7, 11);
        window.V.listOf = (skip) => list.filter((w) => !skip || !w.moved).map((w) => work(w, { sub: `№${w.n} · ${w.dd}` })).join('');
        put(`<div class="v v-card">${head('просим сейчас', `<b class="v-num v-red" style="font-size:20px">${m(lateSum)}</b>${icon.up}`)}<div class="v-line-row" style="background:var(--app-canvas);min-height:48px"><span class="v-body"><b>${x.name}</b></span><b class="v-num v-red">${m(x.left)}</b><span class="v-go">${icon.up}</span></div>${V.listOf()}<button class="v-line-row" style="min-height:46px;font-weight:600"><span class="v-body"><span>Ещё 10 заказов</span></span><span class="v-go">${icon.down}</span></button></div>`);
        const w = list.find((y) => y.moved);
        const line = [...V.at.querySelectorAll('.v-tight')].find((r) => r.textContent.includes(`№${w.n}`));
        line.style.background = 'var(--app-canvas)';
        line.querySelector('.v-go').innerHTML = icon.up;
        line.after(V.make(`<div class="v-row" style="background:var(--app-canvas);padding:2px 16px 12px;gap:8px"><button class="v-btn" style="background:var(--app-card)">Открыть</button><button class="v-btn v-ink">${icon.flag} Спорный</button></div>`));
      },
      steps: [
        { say: 'Он отдельно, просим на 1,848.00 меньше', do: async (page) => {
          await page.evaluate(() => {
            const { m, by, icon, work, head, put, lateSum } = V;
            const x = by(1);
            const w = x.works0.find((y) => y.moved);
            put(`<div class="v v-card">${head('просим сейчас', `<b class="v-num v-red" style="font-size:20px">${m(lateSum - w.left)}</b>${icon.up}`)}<div class="v-line-row" style="background:var(--app-canvas);min-height:48px"><span class="v-body"><b>Спорные · 1</b></span><b class="v-num">${m(w.left)}</b></div>${work(w, { lead: `<span style="color:#b25e00">${icon.flag}</span>`, sub: `№${w.n} · ${w.dd}`, end: icon.go })}<div class="v-line-row" style="background:var(--app-canvas);min-height:48px"><span class="v-body"><b>${x.name}</b></span><b class="v-num v-red">${m(x.left - w.left)}</b><span class="v-go">${icon.up}</span></div>${V.listOf(true)}</div>`);
          });
        } },
      ],
    },
    {
      name: 'Лента счёта', kind: 'look', fixes: [1, 2, 3],
      what: 'История долга сверху вниз: что пришло, какой срок прошёл, что сегодня и чего ждём дальше. Кнопка стоит у «Сегодня».',
      plus: 'напоминания тоже в ленте: видно, когда просили оплату и что было потом. У «Сегодня» — следующий шаг.',
      dom: () => {
        const { m, months, late, wait, lateSum, pays, icon, ddmm, jobs, head, put } = V;
        const ev = [...pays.map((p) => ({ d: p.date, t: 'Пришёл перевод', sub: `за ${months.find((x) => x.works.some((w) => p.keys.includes(w.id))).name.toLowerCase()}`, s: `<span class="v-green">+${m(p.fils)}</span>`, c: '#1e7b3a' })), ...late.map((x) => ({ d: x.due, t: `Вышел срок: ${x.name.toLowerCase()}`, sub: x.paid ? `осталось из ${m(x.total)}` : jobs(x.count), s: `<span class="v-red">${m(x.left)}</span>`, c: '#c4271c' }))].sort((a, b) => a.d.localeCompare(b.d));
        const dot = (c, last, first) => `<span style="width:12px;align-self:stretch;position:relative;flex:0 0 auto"><s style="position:absolute;left:5px;top:${first ? '8px' : '-9px'};bottom:${last ? 'calc(100% - 8px)' : '-9px'};width:2px;background:#e1e1e6"></s><s style="position:absolute;left:0;top:4px;width:12px;height:12px;border-radius:6px;background:${c}"></s></span>`;
        const line = (e, i) => `<div class="v-row" style="padding:9px 16px;align-items:flex-start">${dot(e.c, false, !i)}<span class="v-dim v-num" style="width:42px;padding-top:1px">${ddmm(e.d)}</span><span class="v-body"><span>${e.t}</span>${e.sub ? `<span class="v-dim">${e.sub}</span>` : ''}</span><b class="v-num">${e.s}</b></div>`;
        put(`<div class="v v-card" style="padding-bottom:12px">${head('8 машин · 29 заказов', icon.up)}<div style="overflow:hidden">${ev.map(line).join('')}
          <div class="v-row" style="padding:9px 16px;align-items:flex-start">${dot('#1c1c1e')}<div style="flex:1;background:var(--app-canvas);border-radius:20px;padding:14px"><div class="v-row v-sp"><b>Сегодня просрочено</b><b class="v-num v-red" style="font-size:19px">${m(lateSum)}</b></div><div class="v-dim" style="margin:2px 0 12px">Ещё не напоминали</div><div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.chat} Напомнить</button><button class="v-btn" style="background:var(--app-card)">${icon.cash} Оплата</button></div></div></div>
          ${wait.map((x) => `<div class="v-row" style="padding:9px 16px;align-items:flex-start">${dot('#c7c7cc', true)}<span class="v-dim v-num" style="width:42px;padding-top:1px">${ddmm(x.due)}</span><span class="v-body"><span>Ждём за ${x.name.toLowerCase()}</span><span class="v-dim">${jobs(x.count)}</span></span><b class="v-num">${m(x.left)}</b></div>`).join('')}</div></div>
          `);
      },
    },
    {
      name: 'Попросить оплату', kind: 'act', fixes: [1, 2],
      what: 'Одна кнопка собирает всё, что нужно компании: слова, выписку и инвойсы. Вы смотрите и отправляете сами. «Оплата» — рядом.',
      plus: 'инвойсы только просроченных месяцев подбираются сами. Сейчас с напоминанием уходит одна выписка.',
      cut: { y: 60, h: 450 },
      dom: () => {
        const { owing, icon, row, head, put } = V;
        put(`<div class="v v-card">${head('8 машин · 29 заказов')}<div class="v-list" style="border-top:.5px solid var(--app-hairline)">${owing.map((x) => row(x)).join('')}</div><div class="v-row" style="gap:8px;padding:6px 16px 14px"><button class="v-btn v-ink">${icon.chat} Попросить оплату</button><button class="v-round">${icon.cash}</button><button class="v-round">${icon.dots}</button></div></div>`);
      },
      steps: [{ say: 'Что уйдёт — видно до отправки', do: async (page) => {
        await page.evaluate(() => {
          const { m, lateSum, late, add, icon, head, put, firm } = V;
          const n = late.reduce((a, x) => a + x.works0.length, 0);
          const plain = m(lateSum).replace(/<\/?i>/g, '');
          const file = (t, s, on) => `<button class="v-row" style="width:100%;min-height:50px;border-top:.5px solid var(--app-hairline)"><span style="color:var(--app-label-2)">${icon.pdf}</span><span class="v-body"><span>${t}</span><span class="v-dim">${s}</span></span><span class="v-tick ${on ? 'on' : ''}">${on ? icon.ok : ''}</span></button>`;
          put(`<div class="v v-card">${head(firm.name, icon.x)}<div style="padding:0 16px 14px"><div style="background:#dcf8c6;color:#111;border-radius:18px 18px 4px 18px;padding:11px 14px;font-size:16px;margin-bottom:10px">${firm.name}, a reminder: ${plain} AED is now due for payment. The statement and the invoices are attached. Thank you!</div>
            ${file('Выписка', 'октябрь и ноябрь', true)}${file(`Инвойсы · ${n}`, 'одним файлом', true)}${file('Декабрь тоже', 'срок ещё не подошёл', false)}
            <button class="v-btn v-ink" style="width:100%;margin-top:10px">${icon.chat} Проверить и отправить</button></div></div>`);
        });
      } }],
    },
    {
      name: 'Одна фраза', kind: 'look', fixes: [1, 2, 3],
      what: 'Почти всё убрано. Долг сказан словами, под ним одна кнопка. Месяцы и заказы — по касанию фразы, остальное — под «⋯».',
      plus: 'фраза копируется по-английски одним касанием: вставить в почту или в любой чат, не набирая суммы.',
      dom: () => {
        const { m, late, wait, lateSum, waitSum, icon, ddmm, put, face, name } = V;
        const n = late.reduce((a, x) => a + x.works0.length, 0);
        put(`<div class="v v-card v-pad"><div class="v-row">${face}<b class="v-body" style="display:block;white-space:normal">${name}</b>${icon.up}</div>
          <div style="font-size:23px;line-height:1.32;font-weight:650;margin:14px 0 18px;letter-spacing:-.2px"><span class="v-red">Просрочено ${m(lateSum)}</span><span style="color:var(--app-label-2)"> за октябрь и ноябрь, ${V.many(n, 'инвойс', 'инвойса', 'инвойсов')}. Ещё </span>${m(waitSum)}<span style="color:var(--app-label-2)"> ждём до ${ddmm(wait[0].due)}.</span></div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.copy} English</button><button class="v-round">${icon.dots}</button></div></div>`);
      },
    },
    {
      name: 'Компания — свой экран', kind: 'place', fixes: [1, 2, 3],
      what: 'Компания открывается своим экраном, как контакт в телефоне. «По месяцам» — тоже здесь. Самый смелый вариант.',
      plus: 'стрелки сверху — к следующему должнику, без возврата в список.',
      against: '«раскрывающимся списком каждого клиента» (v0.30). Здесь вместо этого — экран.',
      dom: async () => {
        const { m, all, lateSum, owing, months, icon, row, firm, face, name, pays, make } = V;
        location.hash = `#/money/months?who=${firm.id}`;
        for (let i = 0; i < 80 && !document.querySelector('.screen[data-role="top"] .months-total'); i++) await new Promise((r) => setTimeout(r, 100));
        await new Promise((r) => setTimeout(r, 900));
        const top = document.querySelector('.screen[data-role="top"]');
        top.querySelector('.large-title').textContent = 'Должник';
        top.querySelector('.page-eyebrow').textContent = '1 из 4';
        top.querySelector('.nav-right').replaceChildren(make(`<div class="v v-row" style="gap:8px"><button class="v-round" style="width:44px;height:44px;opacity:.35">${icon.up}</button><button class="v-round" style="width:44px;height:44px">${icon.down}</button></div>`));
        const act = (i, t, ink) => `<button style="flex:1;text-align:center;font-size:13px;font-weight:600"><span class="v-round ${ink ? 'v-ink' : ''}" style="margin:0 auto 6px;width:54px;height:54px;border-radius:27px">${i}</span>${t}</button>`;
        V.at = null;
        V.body(`<div style="text-align:center;padding:4px 0 2px"><div style="display:grid;justify-items:center;zoom:1.35">${face}</div><div style="font-size:21px;font-weight:700;margin-top:10px">${name}</div><div class="v-big" style="margin-top:4px">${m(all)}</div><div class="v-red" style="margin-top:3px">просрочено ${m(lateSum)}</div></div>
          <div class="v-row" style="align-items:flex-start;margin:4px 0">${act(icon.cash, 'Оплата', 1)}${act(icon.chat, 'Напомнить')}${act(icon.pdf, 'Выписка')}${act(icon.call, 'Позвонить')}</div>
          <div class="v-card v-list">${owing.map((x) => row(x)).join('')}</div>
          <div class="v-card v-list"><button class="v-line-row" style="min-height:52px"><span class="v-body"><span>Платежи</span></span><span class="v-dim">${pays.length}</span><span class="v-go">${icon.go}</span></button><button class="v-line-row" style="min-height:52px"><span class="v-body"><span>Машины</span></span><span class="v-dim">8</span><span class="v-go">${icon.go}</span></button></div>`);
      },
    },
  ],
};
