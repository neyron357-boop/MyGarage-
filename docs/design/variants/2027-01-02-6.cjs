/*
 * №6 (ZIP 02/01/2027): Money Tracker, месяц, вкладка «Сводка», ПК — как складывается чистая прибыль и расходы месяца.
 * Владелец: «дал 10 вариантов сформирование и логики вычесление и отображение чистой прибыли и расходов в месяц. Сейчас все ще тяжело понять».
 * Собрать: cd app && BASE_URL=http://localhost:5197/ npm run variants -- ../docs/design/variants/2027-01-02-6.cjs
 *
 * Варианты — про СЧЁТ: что входит в прибыль, что в расходы. Все десять посчитаны на одном придуманном месяце (декабрь 2026), чтобы ответы можно
 * было сравнить. Цифры — из самого приложения (domain/reports.ts) и его записей; сошлось ли — проверяет `check()` в странице: не сошлось — PDF не
 * собирается. Одинаковое во всех: неоплаченный инвойс прибылью не бывает, деньги владельца — не заработок.
 *
 * Месяц: 22 машины декабря оплачены (33,600; на них ушло 12,900, из них 900 куплено в ноябре и 1,700 взято в долг у магазина), 3 ноябрьских инвойса
 * оплачены в декабре (6,300; расходы 2,500 — ноябрьские), старый инвойс до приложения 7,400, металлолом 1,500, предоплата 2,000; детали на три
 * неоплаченные машины 4,300; гараж 11,880, в нём зарплата за ноябрь 5,600 (за декабрь — 5,870, ещё не выдана).
 */

/** The invented garage: October — what it began with, November — quiet, December — the month of every option. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, addExpense, paySalary } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const { saveOwner } = await import('/src/services/finance.ts');
    // The demo's own jobs and money go: the month is added up by hand (the page's own base, thrown away with it; past the hooks that keep invoices).
    const names = ['orders', 'items', 'versions', 'decisions', 'invoices', 'payments', 'expenses', 'incomes', 'cashMovements', 'cashClosings', 'salaryPayments', 'creditPayments', 'debts', 'historyInvoices', 'historySummaryRows', 'moneyTags', 'moneyLog', 'employees', 'events', 'todos', 'news'];
    await new Promise((ok, no) => {
      const tx = db.backendDB().transaction(names, 'readwrite');
      names.forEach((n) => tx.objectStore(n).clear());
      tx.oncomplete = ok;
      tx.onerror = () => no(tx.error);
    });
    await saveOwner({ name: 'Demo Owner', categories: [] });
    const at = (d, hm, fn) => runAt(new Date(`${d}T${hm}:00+04:00`).toISOString(), fn);
    const cats = await db.expenseCategories.toArray();
    const cat = (code) => cats.find((c) => c.code === code).id;
    const fils = (aed) => Math.round(aed * 100);
    const spend = (d, code, aed, more = {}) => at(d, '13:00', () => addExpense({ date: d, categoryId: cat(code), amountFils: fils(aed), vatFils: 0, method: 'cash', overLimitComment: 'demo', ...more }));
    const CARS = [['Toyota', 'Prado', 'Emil Novak'], ['Kia', 'Cerato', 'Petra Lind'], ['BMW', 'X5', 'Marco Bianchi'], ['Mazda', '6', 'Hana Sato'], ['Ford', 'Edge', 'Luis Romero'], ['Audi', 'A6', 'Greta Holm'], ['Honda', 'CR-V', 'Anton Weiss'], ['Hyundai', 'Elantra', 'Nora Blum'], ['Lexus', 'IS', 'Pavel Dusek'], ['Nissan', 'X-Trail', 'Clara Voss'], ['Jeep', 'Wrangler', 'Oskar Lund'], ['Volvo', 'XC60', 'Mina Park']];
    let n = 0;
    /** A job: came on `d`; labour and part — before VAT; bought — [[day, sum, more]]; `inv` — the day of its invoice, `paid` — of the money; no day — none. */
    const job = async (d, labour, part, { buy = [], inv = d, paid = inv, pay = 'cash', prepay } = {}) => {
      const [make, model, name] = CARS[n % CARS.length];
      n += 1;
      const o = await at(d, '10:00', () => checkIn({ plate: { emirate: 'DXB', code: 'Z', number: String(41000 + n * 7) }, make, model, name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true }));
      await at(d, '11:00', async () => {
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair work', titleRu: 'Работа', qty: 1, unitPriceFils: fils(labour) });
        if (part) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spare part', titleRu: 'Деталь', qty: 1, unitPriceFils: fils(part) });
      });
      for (const [day, aed, more] of buy) await spend(day, 'parts', aed, { orderId: o.id, vendor: 'Demo Spares', ...more });
      if (prepay) await at(prepay[0], '12:00', () => addPayment(o.id, { kind: 'prepayment', method: 'cash', amountFils: fils(prepay[1]) }));
      if (!inv) return o;
      const i = await at(inv, '16:00', () => quickInvoice(o.id));
      if (paid) await at(paid, '17:00', () => addPayment(o.id, { kind: 'payment', method: pay, amountFils: i.totalFils }));
      return o;
    };
    const nov = (d) => `2026-11-${String(d).padStart(2, '0')}`;
    const dec = (d) => `2026-12-${String(d).padStart(2, '0')}`;
    // What the garage had to begin with.
    await at('2026-10-31', '12:00', () => addIncome({ category: 'other', amountFils: fils(4120), method: 'cash', date: '2026-10-31', note: 'Начало' }));
    const staff = [['Demo Mechanic', 3000, 3000], ['Demo Helper', 2600, 2870]].map(([name, was, is], i) => ({ id: `e6-${i}`, name, role: 'mechanic', position: 'mechanic', monthlySalaryFils: fils(is), active: true, startMonth: '2026-10', createdAt: '2026-10-01T06:00:00.000Z', was }));
    for (const { was, ...e } of staff) await db.employees.put(e);
    const wages = (d, month) => Promise.all([]).then(async () => { for (const e of staff) await at(d, '14:00', () => paySalary({ employeeId: e.id, month, kind: 'salary', amountFils: fils(e.was), method: 'cash', date: d })); });

    for (let i = 0; i < 15; i += 1) await job(nov(2 + i + Math.floor(i / 6)), 900, 900, { buy: [[nov(2 + i + Math.floor(i / 6)), i ? 800 : 850]], pay: i % 3 ? 'cash' : 'card' });
    await spend(nov(3), 'rent', 4200, { method: 'transfer' });
    await wages(nov(5), '2026-10');
    for (const [d, code, aed] of [[14, 'utilities', 690], [9, 'tools', 330], [20, 'marketing', 500]]) await spend(nov(d), code, aed);
    await at(nov(15), '12:00', () => addIncome({ category: 'other', amountFils: fils(500), method: 'cash', date: nov(15), note: 'Металлолом' }));
    // Done and billed in November, paid in December.
    await job(nov(24), 1000, 900, { buy: [[nov(24), 650]], inv: nov(25), paid: dec(3), pay: 'transfer' });
    await job(nov(26), 800, 1200, { buy: [[nov(26), 850]], inv: nov(27), paid: dec(8), pay: 'cash' });
    await job(nov(27), 700, 1400, { buy: [[nov(27), 1000]], inv: nov(28), paid: dec(15), pay: 'card' });

    const rows = [[1, 500, 600, 460, 'cash'], [2, 900, 1000, 760, 'card'], [3, 300, 0, 0, 'cash'], [4, 1200, 1500, 950, 'cash'], [5, 460, 240, 170, 'cash'], [7, 1000, 1100, 780, 'card'], [8, 280, 0, 0, 'cash'], [9, 700, 760, 600, 'cash'], [10, 1500, 2000, 1700, 'transfer'], [11, 440, 300, 210, 'cash'], [12, 860, 840, 1940, 'cash'],
      [14, 1100, 1200, 820, 'cash'], [15, 360, 200, 140, 'cash'], [16, 1400, 1700, 1090, 'card'], [17, 500, 460, 350, 'cash'], [18, 720, 700, 540, 'cash'], [19, 320, 0, 0, 'cash'], [21, 1300, 1600, 1000, 'transfer'], [22, 420, 360, 260, 'cash'], [23, 620, 540, 400, 'cash'], [24, 420, 860, 470, 'cash'], [26, 200, 540, 260, 'cash']];
    for (const [d, l, p, cost, pay] of rows) {
      // (Two cars had their parts bought in November; one part was taken on credit.)
      const buy = !cost ? [] : d === 1 ? [[nov(28), 460]] : d === 2 ? [[nov(30), 440], [dec(2), 320]] : [[dec(d), cost, d === 10 ? { method: 'credit' } : {}]];
      await job(d === 1 ? nov(28) : d === 2 ? nov(30) : dec(d), l, p, { buy, inv: dec(d), pay });
    }
    await spend(dec(3), 'rent', 4200, { method: 'transfer' });
    await wages(dec(5), '2026-11');
    for (const [d, code, aed] of [[9, 'tools', 450], [12, 'consumables', 300], [14, 'utilities', 730], [20, 'marketing', 600]]) await spend(dec(d), code, aed);
    // Three cars nobody has paid for yet: parts are bought, one left a prepayment.
    const a = await job(dec(22), 800, 2000, { buy: [[dec(22), 1500]], inv: dec(23), paid: null });
    const b = await job(dec(29), 700, 1600, { buy: [[dec(29), 1200]], inv: dec(30), paid: null });
    for (const o of [a, b]) await db.orders.update(o.id, { stage: 'delivered', deliveredAt: '2026-12-30T12:00:00.000Z' });
    const open = await job(dec(28), 900, 2100, { buy: [[dec(28), 1600]], inv: null, prepay: [dec(28), 2000] });
    // An invoice from before the app, paid now; scrap sold.
    const first = await db.orders.get(open.id);
    await db.historyInvoices.put({ id: 'hdemo6', customerId: first.customerId, vehicleId: first.vehicleId, template: 'B', numberKind: 'job', number: 'OLD-1', date: '2026-08-10', plateRaw: 'Z 1', plate: 'Z-1', vehicleText: 'Demo', lines: [], netFils: fils(7400), vatFils: 0, totalFils: fils(7400), source: { file: 'demo.pdf', sha256: 'demo', page: 1 }, importedAt: '' });
    await at(dec(16), '12:00', () => addDebtPayment({ customerId: first.customerId, amountFils: fils(7400), method: 'transfer', date: dec(16) }));
    await at(dec(17), '12:00', () => addIncome({ category: 'other', amountFils: fils(1500), method: 'cash', date: dec(17), note: 'Металлолом' }));
  });
}

/** The words and pieces every option takes; every figure — from the app's own report and records, put together here in ten ways. */
async function tools() {
  const { loadReportRecords, reportFor, stepsFor } = await import('/src/services/report.ts');
  const { db } = await import('/src/db/db.ts');
  const { dubaiDate } = await import('/src/domain/dates.ts');
  const rec = await loadReportRecords();
  const r = reportFor(rec, '2026-12-01', '2026-12-31');
  const was = reportFor(rec, '2026-11-01', '2026-11-30');
  const aed = (x) => x / 100;
  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
  const inDec = (d) => d >= '2026-12-01' && d <= '2026-12-31';
  const [orders, vehicles, expenses, payments, incomes, invoices, cats, staff] = await Promise.all([db.orders.toArray(), db.vehicles.toArray(), db.expenses.toArray(), db.payments.toArray(), db.incomes.toArray(), db.invoices.toArray(), db.expenseCategories.toArray(), db.employees.toArray()]);
  const veh = new Map(vehicles.map((v) => [v.id, v]));
  const car = new Map(orders.map((o) => [o.id, `${veh.get(o.vehicleId)?.make} ${veh.get(o.vehicleId)?.model}`]));
  const invOf = new Map(invoices.map((i) => [i.orderId, i]));
  const code = new Map(cats.map((c) => [c.id, c.code]));
  // — The money itself: what came in and went out in December, by the purse.
  const paid = expenses.filter((e) => inDec(e.date) && e.method !== 'credit');
  const cashIn = sum(payments.filter((p) => inDec(dubaiDate(p.receivedAt))), (p) => p.amountFils) + sum(incomes.filter((i) => inDec(i.date)), (i) => i.amountFils);
  const cashIn2 = (m) => sum(payments.filter((p) => inDec(dubaiDate(p.receivedAt)) && (p.method === 'cash') === m), (p) => p.amountFils) + sum(incomes.filter((i) => inDec(i.date) && (i.method === 'cash') === m), (i) => i.amountFils);
  const cashOut2 = (m) => sum(paid.filter((e) => (e.method === 'cash') === m), (e) => e.amountFils);
  const upTo = (day) => sum(payments.filter((p) => dubaiDate(p.receivedAt) <= day), (p) => p.amountFils) + sum(incomes.filter((i) => i.date <= day), (i) => i.amountFils) - sum(expenses.filter((e) => e.date <= day && e.method !== 'credit'), (e) => e.amountFils);
  const byCode = (c) => aed(sum(paid.filter((e) => code.get(e.categoryId) === c), (e) => e.amountFils));
  // — The cars paid in December, in the order they were paid: a car of an earlier invoice — by the invoice's day.
  const jobs = [...r.jobs].reverse().map((j) => ({ ...j, car: car.get(j.orderId), old: dubaiDate(invOf.get(j.orderId).issuedAt) < '2026-12-01', got: aed(j.received), cost: aed(j.spent), left: aed(j.profit) })).sort((a, b) => a.day.localeCompare(b.day));
  const lines = new Map(jobs.map((j) => [j.orderId, { work: aed(sum(invOf.get(j.orderId).lines.filter((l) => l.kind === 'labor'), (l) => l.gross)), part: aed(sum(invOf.get(j.orderId).lines.filter((l) => l.kind === 'part'), (l) => l.gross)) }]));
  // — What lies in cars nobody has paid for: on a day, what was bought for them by then.
  const paidOn = new Map(r.jobs.map((j) => [j.orderId, j.day]));
  const novPaid = new Set(was.jobs.map((j) => j.orderId));
  const inCars = (day) => aed(sum(expenses.filter((e) => e.orderId && e.date <= day && !novPaid.has(e.orderId) && !((paidOn.get(e.orderId) ?? '9') <= day)), (e) => e.amountFils));
  const M = {
    in: aed(cashIn), out: aed(sum(paid, (e) => e.amountFils)), cash: aed(cashIn2(true) - cashOut2(true)), bank: aed(cashIn2(false) - cashOut2(false)), had: aed(upTo('2026-11-30')), have: aed(upTo('2026-12-31')),
    carsOut: byCode('parts'), rent: byCode('rent'), wages: byCode('salaries'), light: byCode('utilities'), ads: byCode('marketing'), tools: byCode('tools'), stuff: byCode('consumables'),
    inv: aed(r.received), spent: aed(r.jobCosts.total), cars: aed(r.invoicesProfit), old: aed(r.oldInvoicesPaid), other: aed(r.otherIncome), net: aed(r.net), garage: aed(r.general), result: aed(r.result), wait: aed(r.otherCars.gross), prepaid: aed(r.prepaid.gross),
    work: aed(r.laborGross), sold: aed(r.partsGross), credit: aed(sum(expenses.filter((e) => inDec(e.date) && e.method === 'credit'), (e) => e.amountFils)), wagesDec: aed(sum(staff, (e) => e.monthlySalaryFils)),
    carsWas: inCars('2026-11-30'), carsNow: inCars('2026-12-31'), n: jobs.length,
    nov: { cars: aed(was.invoicesProfit), other: aed(was.otherIncome), garage: aed(was.general), result: aed(was.result), n: was.jobs.length, in: aed(was.received + was.otherIncome), spent: aed(was.jobCosts.total) },
  };
  M.left = M.in - M.out;
  M.markup = M.sold - M.spent;
  const dec = jobs.filter((j) => !j.old), nov = jobs.filter((j) => j.old);
  M.decGot = sum(dec, (j) => j.got); M.decCost = sum(dec, (j) => j.cost); M.novGot = sum(nov, (j) => j.got); M.novCost = sum(nov, (j) => j.cost);
  M.own = M.decGot - M.decCost + M.other - M.garage;
  M.past = M.novGot - M.novCost + M.old;
  // Every working day (the garage is shut on Sundays) carries the same share of the month's own rent, wages and the rest.
  const all = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
  const net = new Map(stepsFor(rec, '2026-12-01', '2026-12-31').steps.map((s) => [s.at, aed(s.net)]));
  M.garageDec = M.garage - M.wages + M.wagesDec;
  const days = all.filter((d) => new Date(d).getUTCDay() !== 0).map((at) => ({ at, n: Number(at.slice(8)), net: net.get(at) ?? 0 }));
  M.day = M.garageDec / days.length;
  M.fair = M.net - M.garageDec;
  M.take = M.left - M.prepaid - M.credit - M.wagesDec;
  // The first cars pay for the garage, the rest are his.
  let at = 0;
  M.forGarage = jobs.findIndex((j) => (at += j.left) >= M.garage) + 1;
  M.hundred = (a, b, c) => [a, b, c].map((x) => Math.round((x / (a + b + c)) * 100));

  /** Every answer adds up — or there is no PDF. */
  const check = (what, a, b) => { if (Math.abs(a - b) > 0.004) throw new Error(`не сошлось: ${what}: ${a} ≠ ${b}`); };
  check('1 пришло', M.in, M.inv + M.old + M.other + M.prepaid);
  check('1 ушло', M.out, M.carsOut + M.rent + M.wages + M.light + M.ads + M.tools + M.stuff);
  check('1 гараж', M.garage, M.rent + M.wages + M.light + M.ads + M.tools + M.stuff);
  check('1 наличные и счёт', M.left, M.cash + M.bank);
  check('1 ответ', M.left, 24320);
  check('2 ответ', M.inv + M.old + M.other - M.spent - M.garage, 21520);
  check('2 приложение', M.result, 21520);
  check('3 машины', sum(jobs, (j) => j.left), M.cars);
  check('3 средняя', M.cars / M.n, 980);
  check('3 ответ', M.cars - M.garage, 12620);
  check('4 своё', M.own, 10320);
  check('4 прошлое', M.past, 11200);
  check('4 вместе', M.own + M.past, M.result);
  check('5 работа и наценка', M.work + M.markup, M.cars);
  check('5 ответ', M.work + M.markup + M.other - M.garage, 14120);
  check('6 деньги', M.have - M.had, M.left);
  check('6 машины', M.carsNow, M.wait);
  check('6 ответ', M.have + M.carsNow - M.credit - M.prepaid - (M.had + M.carsWas), M.result);
  check('7 день', M.day, 450);
  check('7 дни', sum(days, (d) => d.net - M.day), M.fair);
  check('7 ответ', M.fair, 21250);
  check('8 ноябрь', M.nov.cars + M.nov.other - M.nov.garage, M.nov.result);
  check('8 ответ', M.nov.result + (M.cars - M.nov.cars) + M.old + (M.other - M.nov.other) - (M.garage - M.nov.garage), M.result);
  check('8 разница', M.result - M.nov.result, 16040);
  check('9 ответ', M.take, 14750);
  check('10 сто', M.hundred(M.spent, M.garage, M.result).reduce((a, b) => a + b, 0), 100);
  check('10 ноябрь', M.hundred(M.nov.spent, M.nov.garage, M.nov.result).reduce((a, b) => a + b, 0), 100);

  const k = (x, sign) => `${x < 0 ? '−' : sign && x > 0 ? '+' : ''}${String(Math.round(Math.abs(x))).replace(/\B(?=(\d{3})+$)/g, ',')}`;
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:0 0 auto">${d}</svg>`;
  const icon = { ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>', 16), go: S('<path d="m9 6 6 6-6 6"/>', 16), down: S('<path d="m6 9 6 6 6-6"/>', 16), up: S('<path d="m6 15 6-6 6 6"/>', 16) };
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html; return t.firstElementChild; };
  const screen = document.querySelector('.screen[data-role="top"]') ?? document.querySelector('.fin').closest('.desk-page') ?? document.body;
  const fin = document.querySelector('.fin');
  const phone = innerWidth < 700;
  const V = (window.V = { M, k, icon, make, jobs, lines, days, sum, phone, name: 'Декабрь' });
  const cols = fin.querySelector('.fin-cols');
  V.body = (html) => {
    fin.querySelector(':scope > .scroll-tabs')?.style.setProperty('display', 'none');
    cols.style.display = 'block';
    cols.replaceChildren(make(`<div class="v">${html}</div>`));
  };
  /** The heading of the page: the sums in place of «Money Tracker». */
  V.title = (html) => { const h = document.querySelector('.nav-heading') ?? [...document.querySelectorAll('h1, .large-title')].find((x) => x.textContent.includes('Money Tracker')).parentElement; h.innerHTML = html; h.style.cssText += ';overflow:visible;white-space:nowrap'; };
  /** A row: what, how much; `sub` — small under it; `to` — it opens (an arrow, or open now). */
  V.row = (label, value, { sub = '', tone = '', strong, to } = {}) => `<div class="v-line"${strong ? ' data-strong' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b class="${tone}">${value}</b><i>${to === 'open' ? icon.up : to ? icon.go : ''}</i></div>`;
  V.head = (label, value, tone = 'v-good', more = '') => `<div class="v-head"><div class="v-dim">${label}</div><div class="v-big ${tone}">${value}</div>${more}</div>`;
  const css = document.createElement('style');
  css.textContent = `.v{font-size:17px;line-height:1.25;color:var(--mantine-color-text);display:flex;flex-direction:column;gap:10px;${phone ? 'padding-bottom:120px' : 'zoom:1.5'}} .v *{box-sizing:border-box} .v i{font-style:normal}
    .v-card{background:var(--app-card);border-radius:18px;padding:13px 16px} .v-rows{padding-block:3px} .v-dim{color:var(--app-label-2);font-size:15px} .v small{display:block;font-size:13.5px;line-height:1.25;color:var(--app-label-2);font-weight:400} .v b,.v-big{font-variant-numeric:tabular-nums}
    .v-big{font-size:44px;font-weight:700;line-height:1.1;letter-spacing:-.5px} .v-good{color:var(--fin-good)} .v-bad{color:var(--fin-bad)} .v-warn{color:var(--fin-warn)}
    .v-line{display:grid;grid-template-columns:minmax(0,1fr) auto 16px;gap:0 6px;align-items:center;min-height:38px;padding:4px 0;border-top:.5px solid var(--app-hairline)} .v-line:first-child{border-top:0} .v-line>b{text-align:right;font-weight:650;white-space:nowrap} .v-line>i{display:flex;color:var(--app-label-2)} .v-line[data-strong]{font-weight:700} .v-line[data-strong]>b{font-weight:700;font-size:20px}
    .v-two{display:grid;grid-template-columns:1fr 1fr;gap:10px} .v-flex{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-bar{height:22px;border-radius:7px;background:var(--app-label-3)} .v-fill-g{background:var(--fin-good)} .v-fill-d{background:#8e8e93} .v-fill-w{background:var(--fin-warn)}
    .v-in{background:var(--app-fill);border-radius:12px;padding:2px 12px;margin:0 0 6px} .v-in .v-line{min-height:31px;font-size:15.5px;padding:2px 0} @media (max-width:700px){.v-stack{grid-template-columns:1fr}}`;
  document.head.append(css);
}

module.exports = {
  n: 6,
  title: 'Чистая прибыль и расходы месяца',
  page: 'Один и тот же придуманный декабрь, посчитанный десятью способами. У каждого имени — его ответ',
  route: '/money/tracker?m=2026-12',
  screen: [1000, 1000],
  scheme: 'dark',
  el: '.fin-cols',
  seed,
  tools,
  open: async (page) => {
    await page.locator('[data-fin-profit]').waitFor();
    // (Taller than the screen: the frame of «Сейчас» goes round what is seen of it.)
    await page.addStyleTag({ content: '.fin-cols { max-height: 812px }' });
    await page.waitForTimeout(900);
  },
  now: 'Две зелёные суммы, расходы в трёх местах. В вариантах столбики дней и вкладки остаются — ниже, на рисунках их нет.',
  cut: { y: 118, h: 640 },
  study: {
    taps: null,
    logic: [
      { bad: 'Две зелёные суммы: «Чистая прибыль» 33,400 и «Итог месяца» 21,520. Верхняя — крупнее, но из неё ещё не вычли аренду и зарплаты.', fix: 'Одна прибыль — после всего.' },
      { bad: 'Расходы месяца на «Сводке» не названы одним числом. Они в трёх местах: эти машины 15,400, общие 11,880, другие машины 4,300.', fix: 'Одно число, внутри — на что.' },
      { bad: 'Сложите их — 31,580. А вкладка «Расходы» говорит 28,180: часть деталей куплена ещё в ноябре.', fix: 'Расходы — либо этого месяца, либо этих машин. Не вперемешку.' },
      { bad: 'Рядом «Наличные»: своё «Пришло» и «Ушло», с прибылью они не сходятся. Почему — не сказано.', fix: 'Прибыль, которую видно в кассе и на счёте.' },
      { bad: 'Старый инвойс 7,400 — чистая прибыль целиком, расходов по нему нет. Его столбик давит все остальные дни.', fix: 'Старые долги — отдельно от заработка.' },
      { bad: 'Детали на неоплаченные машины: деньги ушли, а написано «не входит». Вернутся ли — непонятно.', fix: 'Сказать: лежит в машинах, вернётся.' },
    ],
    less: ['Третью сумму, «Прибыль с инвойсов»: она между двумя другими.', 'Слова «общие», «эти», «другие» расходы: нужны «гараж» и «машины».', 'Дату под «Money Tracker»: месяц написан ниже.'],
  },
  variants: [
    {
      name: 'Пришло − ушло = 24,320', kind: 'act', pick: true, fixes: [1, 2, 3, 4, 6],
      against: '«то, что не касается расходов данного автомобиля, не нужно минусовать из чистой прибыли других» (24/12). У каждой машины прибыль останется своя; так считается только месяц целиком.',
      what: 'Пришло 50,800 − ушло 26,480 = осталось 24,320. Пришло — всё, что получили, и предоплата тоже. Ушло — всё, что заплатили вы: детали, зарплаты, аренда. Долг магазину — когда отдадите; деньги владельца — не доход. Телефон: так же.',
      plus: 'сама сверяет: наличные и счёт выросли ровно на эту сумму. И помнит, что ещё вернётся.',
      say: 'Одно вычитание',
      dom: () => {
        const { M, k, icon, row, head, body } = V;
        V.cash = (open) => body(`<div class="v-card">${head('Чистая прибыль · декабрь', k(M.left))}
            <div style="margin-top:12px;display:grid;gap:8px"><div><div class="v-flex v-sp"><span>Пришло</span><b>${k(M.in)}</b></div><div class="v-bar v-fill-g" style="margin-top:4px"></div></div>
            <div><div class="v-flex v-sp"><span class="v-flex" style="gap:5px">Ушло ${open ? icon.up : icon.down}</span><b>${k(-M.out)}</b></div><div class="v-bar v-fill-d" style="margin-top:4px;width:${(M.out / M.in) * 100}%"></div></div></div></div>
          ${open ? `<div class="v-card v-rows">${row('Детали на машины', k(M.carsOut), { sub: `${k(M.wait)} клиенты ещё не оплатили · в долг ${k(M.credit)} — не вошло`, to: 1 })}${row('Зарплаты', k(M.wages), { to: 1 })}${row('Аренда', k(M.rent), { to: 1 })}${row('Свет, реклама, остальное', k(M.light + M.ads + M.tools + M.stuff), { to: 1 })}</div>`
            : `<div class="v-card v-rows">${row('Ещё вернётся', k(M.wait), { sub: 'детали на 3 машины, клиенты не заплатили', tone: 'v-warn', to: 1 })}${row(`<span class="v-flex" style="gap:6px"><span class="v-good" style="display:flex">${icon.ok}</span>Сходится с деньгами</span>`, '', { sub: `наличные ${k(M.cash, 1)} · счёт ${k(M.bank, 1)}` })}</div>`}`);
        V.cash(false);
      },
      steps: [{ say: 'Коснулись «Ушло» — на что', do: async (page) => { await page.evaluate(() => V.cash(true)); } }],
    },
    {
      name: 'Две цифры в шапке: 21,520', kind: 'place', fixes: [1, 2, 6],
      against: '«вот такая общая чистая прибыль, и общий расход за этот день такой, и показатель этого дня» (24/12): было три цифры, здесь две.',
      what: 'Пришло 48,800 − расходы 27,280 = прибыль 21,520. Счёт нынешний: расходы — детали оплаченных машин и гараж. Неоплаченные машины и предоплата ждут внизу. Телефон: те же две цифры в шапке.',
      plus: 'цифры не уезжают: листаете список или месяцы — прибыль и расходы всегда на виду.',
      cut: { y: 0, h: 640 },
      say: 'Цифры — вместо «Money Tracker»',
      dom: () => {
        const { M, k, row, body, title, phone } = V;
        const f = phone ? 21 : 33;
        title(`<div style="display:flex;gap:${phone ? 14 : 44}px;align-items:flex-end;font-variant-numeric:tabular-nums;line-height:1.05;padding-top:10px"><span><span style="display:block;font-size:${phone ? 12 : 17}px;opacity:.65">Прибыль</span><b style="font-size:${f}px;color:var(--mantine-color-green-4)">${k(M.result)}</b></span><span><span style="display:block;font-size:${phone ? 12 : 17}px;opacity:.65">Расходы</span><b style="font-size:${f}px">${k(M.spent + M.garage)}</b></span></div>`);
        V.two = (open) => body(`<div class="v-card v-rows">${row('Пришло', k(M.inv + M.old + M.other), { to: 1 })}${row('Расходы', k(-M.spent - M.garage), { to: open ? 'open' : 1 })}${open ? `<div class="v-in">${row(`Детали на ${M.n} машин`, k(M.spent), { to: 1 })}${row('Гараж: аренда, зарплаты, свет', k(M.garage), { to: 1 })}</div>` : ''}${row('Чистая прибыль', k(M.result), { strong: true, tone: 'v-good' })}</div>
          <div class="v-card v-rows"><div class="v-dim" style="padding:8px 0 2px">Ждёт оплаты — посчитается потом</div>${row('Детали на 3 машины', k(M.wait), { to: 1 })}${row('Предоплата', k(M.prepaid), { to: 1 })}</div>`);
        V.two(false);
      },
      steps: [{ say: 'Коснулись «Расходы»', do: async (page) => { await page.evaluate(() => V.two(true)); } }],
    },
    {
      name: '11 машин — гаражу: 12,620', kind: 'act', fixes: [1, 5],
      against: 'старые инвойсы в прибыли вы сказали «Оставить» (24/12). Здесь они рядом, отдельной строкой.',
      what: '25 машин × 980 в среднем = 24,500. Минус гараж 11,880 = 12,620. Расходы — детали этих машин и гараж. Старый инвойс и металлолом — отдельной строкой, неоплаченные машины ждут. Телефон: квадраты в три ряда.',
      plus: 'видно, с какой машины вы работаете на себя: в декабре — с двенадцатой.',
      say: 'Квадрат — одна машина',
      dom: () => {
        const { M, k, jobs, row, body, head, phone } = V;
        V.squares = (at) => {
          const j = jobs[at];
          const d = j && `${j.day.slice(8)}/${j.day.slice(5, 7)}`;
          body(`<div class="v-card">${head('Осталось с машин · декабрь', k(M.cars - M.garage))}
            <div style="display:grid;grid-template-columns:repeat(${phone ? 9 : 13},1fr);gap:5px;margin:12px 0 9px">${jobs.map((x, i) => `<span style="aspect-ratio:1;border-radius:7px;background:${x.left < 0 ? 'var(--fin-bad)' : i < M.forGarage ? '#8e8e93' : 'var(--fin-good)'};${i === at ? 'outline:3px solid var(--mantine-color-text);outline-offset:1px' : ''}"></span>`).join('')}</div>
            <div class="v-flex v-sp" style="font-size:15.5px"><span>${M.forGarage} закрыли гараж</span><span class="v-good">${M.n - M.forGarage} — вам</span></div></div>
          ${j ? `<div class="v-card v-rows">${row(`${j.car} · ${d}`, '', {})}${row('Заплатили', k(j.got))}${row('Детали', k(-j.cost))}${row('Осталось с машины', k(j.left), { strong: true, tone: j.left < 0 ? 'v-bad' : 'v-good' })}</div>`
            : `<div class="v-card v-rows">${row(`${M.n} машин × ${k(M.cars / M.n)}`, k(M.cars), { to: 1 })}${row('Гараж: аренда, зарплаты, свет', k(-M.garage), { to: 1 })}${row('Другие деньги', k(M.old + M.other, 1), { sub: `старый инвойс ${k(M.old)}, металлолом ${k(M.other)}`, to: 1 })}</div>`}`);
        };
        V.squares(-1);
      },
      steps: [{ say: 'Коснулись красной — эта машина в минус', do: async (page) => { await page.evaluate(() => V.squares(V.jobs.findIndex((j) => j.left < 0))); } }],
    },
    {
      name: 'Декабрь 10,320 и долги 11,200', kind: 'place', fixes: [5],
      against: 'старые инвойсы в прибыли вы сказали «Оставить» (24/12). Здесь они в общей сумме, но в своей половине.',
      what: 'Декабрь: 33,600 − 12,900 + 1,500 − гараж 11,880 = 10,320. За прошлые месяцы: 6,300 − 2,500 + 7,400 = 11,200. Вместе 21,520. Расходы стоят у своей половины, неоплаченные машины — внизу. Телефон: половины друг под другом.',
      plus: 'говорит, сколько ждали каждый долг: видно, с кого лучше брать деньги сразу.',
      say: 'Две половины вместо одной суммы',
      dom: () => {
        const { M, k, row, body } = V;
        const half = (label, sum, rows) => `<div class="v-card" style="padding:13px 13px 5px"><div class="v-dim">${label}</div><div class="v-big v-good" style="font-size:36px;margin-bottom:8px">${k(sum)}</div>${rows}</div>`;
        V.halves = (open) => body(`<div class="v-two v-stack" style="align-items:stretch">${half('Заработал декабрь', M.own, `${row('22 машины', k(M.decGot))}${row('Их детали', k(-M.decCost))}${row('Прочее', k(M.other, 1))}${row('Гараж', k(-M.garage))}`)}
            ${half('Собрали за прошлое', M.past, open ? `${row('Ноябрь', k(M.novGot - M.novCost), { sub: 'ждали до 17 дней' })}${row('Август', k(M.old), { sub: 'ждали 128 дней', tone: 'v-warn' })}` : `${row('3 ноябрьские', k(M.novGot))}${row('Их детали', k(-M.novCost))}${row('Старый инвойс', k(M.old, 1))}`)}</div>
          <div class="v-card v-rows">${row('Вместе', k(M.own + M.past), { strong: true, tone: 'v-good' })}</div>
          <div class="v-card v-rows">${row('Ещё не посчитано', k(M.wait), { sub: 'детали на 3 неоплаченные машины', to: 1 })}</div>`);
        V.halves(false);
      },
      steps: [{ say: 'Коснулись «за прошлое» — сколько ждали', do: async (page) => { await page.evaluate(() => V.halves(true)); } }],
    },
    {
      name: 'Работа и наценка: 14,120', kind: 'look', fixes: [1, 5],
      against: '«внутри инвойса есть расходы на запчасти… вот это разделить» (24/12). Здесь детали — не расход, в счёт идёт только наценка.',
      what: 'Работа 18,900 + наценка 5,600 + прочее 1,500 − гараж 11,880 = 14,120. Расходы — только гараж: деталь купили и отдали клиенту. Старый инвойс отдельно, неоплаченные машины ждут. Телефон: те же строки.',
      plus: 'показывает детали, проданные дешевле, чем куплены, — их видно первыми.',
      say: 'Что заработали руками и на деталях',
      dom: () => {
        const { M, k, row, body, head, jobs, lines, icon } = V;
        const top = M.work + M.markup + M.other;
        V.markup = (open) => {
          const list = jobs.map((j) => ({ ...j, sold: lines.get(j.orderId).part })).filter((j) => j.sold).sort((a, b) => (a.sold - a.cost) - (b.sold - b.cost));
          body(`<div class="v-card">${head('Чистая прибыль · декабрь', k(top - M.garage))}
            <div style="display:flex;height:34px;gap:3px;margin-top:12px;font-size:14px;font-weight:650;color:#111"><span style="flex:${M.work};background:var(--fin-good);border-radius:8px 0 0 8px;display:grid;place-items:center">работа</span><span style="flex:${M.markup};background:#8fe0a8;display:grid;place-items:center">наценка</span><span style="flex:${M.other};background:#d1d1d6;border-radius:0 8px 8px 0"></span></div></div>
          ${open ? `<div class="v-card v-rows">${row('Наценка на детали', k(M.markup), { strong: true, sub: `купили ${k(M.spent)} → продали ${k(M.sold)}`, to: 'open' })}${list.slice(0, 3).map((j) => row(j.car, k(j.sold - j.cost, 1), { sub: `${k(j.cost)} → ${k(j.sold)}`, tone: j.sold < j.cost ? 'v-bad' : '' })).join('')}</div>`
            : `<div class="v-card v-rows">${row('Работа', k(M.work), { to: 1 })}${row('Наценка на детали', k(M.markup), { to: 1 })}${row('Прочее', k(M.other))}${row('Гараж: аренда, зарплаты, свет', k(-M.garage), { to: 1 })}</div><div class="v-card v-rows">${row('Отдельно: старый инвойс', k(M.old, 1), { to: 1 })}</div>`}`);
        };
        V.markup(false);
      },
      steps: [{ say: 'Коснулись «Наценка» — слабые сверху', do: async (page) => { await page.evaluate(() => V.markup(true)); } }],
    },
    {
      name: 'Было → стало: +21,520', kind: 'look', fixes: [1, 4, 6],
      against: '«внутри инвойса есть расходы… вот это разделить» (24/12). Здесь расходов списком нет — только чем вы владели и чем владеете.',
      what: 'Ваше на 31 декабря 31,120 − ваше на 1 декабря 9,600 = прибыль 21,520. Ваше — деньги и детали в машинах, минус долг магазину и предоплаты. Расходы складывать не надо: они уже в остатке. Один раз вписать, сколько на счёте. Телефон: та же таблица.',
      plus: 'видно, где прибыль лежит: сколько в деньгах, сколько в машинах, сколько из этого чужое.',
      say: 'Две даты и разница',
      dom: () => {
        const { M, k, body, head } = V;
        const line = (label, a, b, strong, open) => `<div style="display:grid;grid-template-columns:minmax(0,1fr) 84px 84px 84px;min-height:${strong ? 44 : 38}px;align-items:center;border-top:.5px solid var(--app-hairline);${strong ? 'font-weight:700' : ''}"><span>${label}</span><b style="text-align:right;font-weight:500;color:var(--app-label-2)">${k(a)}</b><b style="text-align:right">${k(b)}</b><b style="text-align:right" class="${b - a < 0 ? 'v-warn' : 'v-good'}">${k(b - a, 1)}</b></div>${open ?? ''}`;
        V.then = (open) => body(`<div class="v-card">${head('Стало больше за декабрь', k(M.result, 1))}</div>
          <div class="v-card v-rows"><div class="v-dim" style="display:grid;grid-template-columns:minmax(0,1fr) 84px 84px 84px;text-align:right;min-height:32px;align-items:center"><span></span><span>1 дек</span><span>31 дек</span><span>разница</span></div>
            ${line('Деньги', M.had, M.have, false, open ? `<div class="v-in" style="padding-right:0">${[['Наличные', M.cash], ['Счёт', M.bank]].map(([w, x]) => `<div class="v-line" style="grid-template-columns:minmax(0,1fr) auto"><span>${w}</span><b>${k(x, 1)}</b></div>`).join('')}</div>` : '')}${line('Детали в машинах', M.carsWas, M.carsNow, false)}${line('Долг магазину', 0, -M.credit)}${line('Предоплаты', 0, -M.prepaid)}${line('Ваше', M.had + M.carsWas, M.have + M.carsNow - M.credit - M.prepaid, true)}</div>`);
        V.then(false);
      },
      steps: [{ say: 'Коснулись «Деньги»', do: async (page) => { await page.evaluate(() => V.then(true)); } }],
    },
    {
      name: 'День стоит 450: 21,250', kind: 'look', fixes: [5],
      against: 'сейчас аренда и зарплата — расход того дня, когда заплатили. Здесь — того месяца, за который.',
      what: 'С машин и прочего, уже без деталей, 33,400 − гараж за декабрь 12,150 = 21,250. Расходы гаража делятся на 27 рабочих дней — по 450. Зарплата — за декабрь, хоть и выдадите в январе. Неоплаченные машины ждут. Телефон: те же столбики.',
      plus: 'месяц не пугает минусом 3-го числа, когда отдали аренду; высокий столбик обрезан и не давит остальные.',
      say: 'Черта — 450 в день',
      dom: () => {
        const { M, k, days, body, head, row } = V;
        const cap = 2200, H = 128, y = (v) => (Math.min(v, cap) / cap) * H;
        const good = days.filter((d) => d.net >= M.day).length;
        V.bars = (n) => {
          const d = days.find((x) => x.n === n);
          body(`<div class="v-card">${d ? head(`${String(n).padStart(2, '0')}/12 · день`, k(d.net - M.day), d.net < M.day ? 'v-bad' : 'v-good') : head('Чистая прибыль · декабрь', k(M.fair))}
            <div style="position:relative;height:${H + 42}px;margin-top:6px"><div style="position:absolute;inset:18px 0 24px;display:flex;gap:3px;align-items:flex-end">${days.map((x) => `<span style="flex:1;position:relative;border-radius:4px 4px 0 0;height:${Math.max(3, y(Math.max(0, x.net)))}px;background:${x.net >= M.day ? 'var(--fin-good)' : '#8e8e93'};${x.n === n ? 'outline:2px solid var(--mantine-color-text)' : ''}">${x.net > cap ? `<b style="position:absolute;bottom:100%;left:50%;transform:translateX(-50%);font-size:13px">${k(x.net)}</b><s style="position:absolute;left:-2px;right:-2px;top:12px;height:5px;background:var(--app-card);transform:rotate(-12deg)"></s>` : ''}</span>`).join('')}</div>
              <div style="position:absolute;left:0;right:0;bottom:${24 + y(M.day)}px;border-top:2px dashed var(--mantine-color-text)"></div><div style="position:absolute;left:0;right:0;bottom:0;display:flex;gap:3px;font-size:13px" class="v-dim">${days.map((x) => `<span style="flex:1;text-align:center;overflow:visible;white-space:nowrap;width:0">${[1, 8, 15, 22, 31].includes(x.n) ? x.n : ''}</span>`).join('')}</div></div></div>
          ${d ? `<div class="v-card v-rows">${row('С машин за день', k(d.net), { to: 1 })}${row('Гараж за день', k(-M.day))}</div>` : `<div class="v-card v-rows">${row('Дней в плюсе', `${good} из ${days.length}`)}${row('С машин и прочего', k(M.net), { to: 1 })}${row('Гараж за декабрь', k(-M.garageDec), { sub: `${days.length} дней × ${k(M.day)}`, to: 1 })}</div>`}`);
        };
        V.bars(0);
      },
      steps: [{ say: 'Коснулись 12-го — день в минус', do: async (page) => { await page.evaluate(() => V.bars(12)); } }],
    },
    {
      name: 'На 16,040 больше, чем в ноябре', kind: 'act', fixes: [5],
      what: '5,480 + 8,200 + 7,400 + 1,000 − 560 = 21,520: ноябрь и что изменилось. Счёт нынешний. Расходы — не суммой, а насколько выросли: гараж на 560, детали внутри «Машин». Неоплаченные машины ждут. Телефон: те же строки.',
      plus: 'сама называет причину словами: почему месяц лучше или хуже.',
      say: 'От ноября к декабрю',
      dom: () => {
        const { M, k, row, body } = V;
        const top = M.result;
        const bar = (label, v, kind, at) => `<div style="display:grid;grid-template-columns:${V.phone ? 112 : 124}px minmax(0,1fr) 70px;gap:10px;align-items:center;min-height:32px;${kind ? 'font-weight:700' : ''}"><span style="white-space:nowrap">${label}</span><span style="height:20px;border-radius:6px;background:var(--app-fill);position:relative"><s style="position:absolute;top:0;bottom:0;border-radius:6px;left:${(at / top) * 82}%;width:max(4px,${(Math.abs(v) / top) * 82}%);background:${kind ? 'var(--mantine-color-text)' : v < 0 ? 'var(--fin-warn)' : 'var(--fin-good)'}"></s></span><b style="text-align:right">${k(v, !kind)}</b></div>`;
        const dCars = M.cars - M.nov.cars, dOther = M.other - M.nov.other, dGarage = M.nov.garage - M.garage;
        V.bridge = (open) => body(`<div class="v-card"><div class="v-dim">Чистая прибыль · декабрь</div><div class="v-flex" style="align-items:baseline;gap:12px"><div class="v-big v-good">${k(M.result)}</div><b style="font-size:19px">${k(M.result - M.nov.result, 1)} к ноябрю</b></div><div style="margin-top:5px">Больше машин и оплачен старый инвойс</div></div>
          <div class="v-card" style="padding-block:8px">${bar('Ноябрь', M.nov.result, 1, 0)}${bar('Машины', dCars, 0, M.nov.result)}${open ? `<div class="v-in">${row('Машин', `${M.nov.n} → ${M.n}`)}${row('С одной в среднем', `${k(M.nov.cars / M.nov.n)} → ${k(M.cars / M.n)}`)}</div>` : ''}${bar('Старый инвойс', M.old, 0, M.nov.result + dCars)}${bar('Прочее', dOther, 0, M.nov.result + dCars + M.old)}${bar('Гараж', dGarage, 0, M.result)}${bar('Декабрь', M.result, 1, 0)}</div>`);
        V.bridge(false);
      },
      steps: [{ say: 'Коснулись «Машины» — их больше, а с каждой меньше', do: async (page) => { await page.evaluate(() => V.bridge(true)); } }],
    },
    {
      name: 'Можно забрать 14,750', kind: 'act', fixes: [4],
      against: 'сейчас зарплата — расход, когда её выдали. Здесь декабрьскую вычли заранее, в сумме «не ваше».',
      what: 'Осталось от месяца 24,320 − не ваше 9,570 = 14,750. Не ваше: предоплата, долг магазину, зарплата за декабрь. Расходы — всё, что заплатили, и детали неоплаченных машин тоже. Телефон: те же строки.',
      plus: '«Забрать»: вписали сумму — записалось как деньги владельцу, не как расход; видно, сколько осталось.',
      say: 'Сколько из кассы и со счёта — ваше',
      dom: () => {
        const { M, k, row, body, head } = V;
        V.take = (got) => body(`<div class="v-card"><div class="v-flex v-sp">${head(got ? 'Ещё можно забрать' : 'Можно забрать', k(M.take - got))}<span style="background:var(--mantine-color-text);color:var(--app-card);border-radius:25px;height:50px;padding:0 24px;display:grid;place-items:center;font-weight:650">Забрать</span></div></div>
          <div class="v-card v-rows">${row('Осталось от декабря', k(M.left), { sub: `пришло ${k(M.in)} − ушло ${k(M.out)}`, to: 1 })}${got ? row('Вы забрали · 02/01', k(-got), { to: 1 }) : ''}<div class="v-dim" style="padding:9px 0 3px;border-top:.5px solid var(--app-hairline)">Это не ваше</div>${row('Предоплата: машина ещё в работе', k(-M.prepaid), { to: 1 })}${row('Долг магазину', k(-M.credit), { to: 1 })}${row('Зарплата за декабрь', k(-M.wagesDec), { to: 1 })}</div>`);
        V.take(0);
      },
      steps: [{ say: 'Забрали 10,000', do: async (page) => { await page.evaluate(() => V.take(10000)); } }],
    },
    {
      name: '44 из каждых 100 — ваши', kind: 'look', fixes: [1, 2],
      against: 'главной цифрой вы просили чистую прибыль (24/12). Здесь главная — доля, сумма рядом.',
      what: 'Из каждых 100 полученных: 32 — детали, 24 — гараж, 44 остаётся. То же деньгами: 48,800 − 15,400 − 11,880 = 21,520. Расходы — детали оплаченных машин и гараж; неоплаченные ждут. Телефон: та же сотня.',
      plus: 'сравнивает честно: в тихий месяц сумма меньше, а доля скажет, хорошо ли работали.',
      say: 'Сто клеток — сто дирхамов',
      dom: () => {
        const { M, k, body } = V;
        const grid = (h, w) => { const c = ['#8e8e93', '#48484a', 'var(--fin-good)']; const of = h.flatMap((x, i) => Array(x).fill(c[i])); return `<div style="display:grid;grid-template-columns:repeat(10,1fr);gap:3px;width:${w}px;flex:0 0 auto">${of.map((x) => `<span style="aspect-ratio:1;border-radius:4px;background:${x}"></span>`).join('')}</div>`; };
        const key = (color, n, label, sum, tone = '') => `<div class="v-flex" style="min-height:46px;gap:9px"><span style="width:14px;height:14px;border-radius:4px;background:${color};flex:0 0 auto"></span><b style="font-size:24px;width:34px" class="${tone}">${n}</b><span>${label}<small>${k(sum)}</small></span></div>`;
        const is = M.hundred(M.spent, M.garage, M.result), old = M.hundred(M.nov.spent, M.nov.garage, M.nov.result);
        V.cells = (both) => body(`<div class="v-card"><div class="v-dim">Из каждых 100 полученных · декабрь</div><div class="v-flex" style="align-items:baseline;gap:12px"><div class="v-big v-good">${is[2]} ваши</div><b style="font-size:19px">${k(M.result)}</b></div></div>
          <div class="v-card v-flex" style="gap:${both ? 20 : 24}px;${both ? 'justify-content:space-around' : ''}">${both ? [['Ноябрь', old, M.nov.result], ['Декабрь', is, M.result]].map(([w, h, s]) => `<div><div class="v-flex v-sp" style="margin-bottom:7px"><b>${w}</b><b class="v-good">${h[2]}</b></div>${grid(h, V.phone ? 140 : 196)}<div class="v-dim" style="margin-top:6px">${k(s)}</div></div>`).join('') : `${grid(is, V.phone ? 150 : 224)}<div>${key('#8e8e93', is[0], 'детали', M.spent)}${key('#48484a', is[1], 'гараж', M.garage)}${key('var(--fin-good)', is[2], 'вам', M.result, 'v-good')}</div>`}</div>`);
        V.cells(false);
      },
      steps: [{ say: 'Рядом ноябрь', do: async (page) => { await page.evaluate(() => V.cells(true)); } }],
    },
  ],
};
