/*
 * №36 (ZIP 01/01/2027): Money Tracker, месяц, вкладка «Сводка» — весь экран.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-36.cjs
 * Данные — придуманные: два месяца мастерской. Как считается прибыль, не меняется ни в одном варианте (docs/rules/owner-reports.md, v1.116–v1.117).
 */

/** Two invented months of a garage: last month — nearly every day a paid job, rent, salaries, light and water; the month before — quieter. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { shiftMonth } = await import('/src/domain/payroll.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { quickInvoice, addPayment, addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { addDebtPayment } = await import('/src/services/debts.ts');
    const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
    const last = shiftMonth(now, -1);
    const prev = shiftMonth(now, -2);
    const { saveOwner } = await import('/src/services/finance.ts');
    await saveOwner({ name: 'Demo Owner', categories: [] });
    const day = (m, d) => `${m}-${String(d).padStart(2, '0')}`;
    const at = (d, hm, fn) => runAt(new Date(`${d}T${hm}:00+04:00`).toISOString(), fn);
    const cats = await db.expenseCategories.toArray();
    const cat = (code) => cats.find((c) => c.code === code).id;
    const spend = (d, code, aed, more = {}) => at(d, '13:00', () => addExpense({ date: d, categoryId: cat(code), amountFils: Math.round(aed * 100), vatFils: 0, method: 'cash', overLimitComment: 'demo', ...more }));
    const CARS = [['Toyota', 'Prado', 'Emil Novak'], ['Kia', 'Cerato', 'Petra Lind'], ['BMW', 'X5', 'Marco Bianchi'], ['Mazda', '6', 'Hana Sato'], ['Ford', 'Edge', 'Luis Romero'], ['Audi', 'A6', 'Greta Holm'], ['Honda', 'CR-V', 'Anton Weiss'], ['Hyundai', 'Elantra', 'Nora Blum'], ['Lexus', 'IS', 'Pavel Dusek'], ['Nissan', 'X-Trail', 'Clara Voss'], ['Jeep', 'Wrangler', 'Oskar Lund'], ['Volvo', 'XC60', 'Mina Park']];
    let n = 0;
    /** A job: labour, a part (its cost; null — none written), paid the same day, or `half`, or not. */
    const job = async (d, labour, cost, price, { pay = 'cash', car } = {}) => {
      const [make, model, name] = CARS[car ?? n % CARS.length];
      n += 1;
      const o = await at(d, '10:00', () => checkIn({ plate: { emirate: 'DXB', code: 'Z', number: String(41000 + n * 7) }, make, model, name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true }));
      await at(d, '16:00', async () => {
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair work', titleRu: 'Работа', qty: 1, unitPriceFils: labour * 100 });
        if (price) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spare part', titleRu: 'Деталь', qty: 1, unitPriceFils: price * 100, ...(cost === null ? {} : { costPriceFils: cost * 100 }) });
        if (pay === 'open') return;
        const inv = await quickInvoice(o.id);
        if (pay) await addPayment(o.id, { kind: 'payment', method: pay, amountFils: inv.totalFils });
      });
      return o;
    };
    for (const [d, l, c, p] of [[2, 450, 300, 420], [4, 800, 620, 900], [6, 350, 0, 0], [9, 1200, 940, 1300], [11, 500, 210, 320], [13, 950, 700, 980], [16, 1500, 1250, 1750], [18, 400, 0, 0], [20, 700, 380, 560], [23, 1100, 860, 1200], [25, 300, 90, 160], [27, 850, 540, 780]]) await job(day(prev, d), l * 2, c, p);
    for (const [d, code, aed] of [[3, 'rent', 3800], [14, 'utilities', 610], [28, 'salaries', 4200], [20, 'tools', 340]]) await spend(day(prev, d), code, aed);
    const rows = [[1, 600, 420, 640, 'cash'], [2, 950, 700, 1020, 'card'], [3, 350, 0, 0, 'cash'], [4, 1400, 1180, 1650, 'transfer'], [5, 480, 150, 260, 'cash'], [7, 1100, 820, 1180, 'cash'], [8, 300, 0, 0, 'cash'], [8, 720, 510, 760, 'card'], [9, 1850, 1600, 2240, 'transfer'], [10, 540, 260, 390, 'cash'],
      [11, 900, 610, 890, 'cash'], [12, 1250, 940, 1350, 'card'], [14, 400, 120, 210, 'cash'], [15, 1600, 1320, 1900, 'cash'], [16, 650, null, 480, 'cash'], [17, 820, 560, 840, 'card'], [18, 1300, 980, 1420, 'transfer'], [19, 380, 0, 0, 'cash'], [21, 2100, 1750, 2500, 'card'], [22, 560, 340, 520, 'cash'], [23, 760, null, 610, 'cash'], [24, 1150, 870, 1240, 'cash'], [25, 430, 180, 300, 'cash'], [26, 980, 720, 1060, 'card']];
    for (const [d, l, c, p, pay] of rows) await job(day(last, d), l, c, p, { pay });
    for (const [d, code, aed, more] of [[3, 'rent', 3800], [6, 'tools', 260], [12, 'consumables', 185], [14, 'utilities', 690], [20, 'advertising', 400], [28, 'salaries', 4900]]) if (cats.some((c) => c.code === code)) await spend(day(last, d), code, aed, more);
    // A car still here: its part bought, a prepayment taken.
    const open = await job(day(last, 24), 900, 1400, 1900, { pay: 'open' });
    await spend(day(last, 24), 'parts', 1470, { orderId: open.id, vendor: 'Demo Spares' });
    await at(day(last, 24), '17:00', () => addPayment(open.id, { kind: 'prepayment', method: 'cash', amountFils: 50_000 }));
    // A receipt for parts put on no car.
    await spend(day(last, 22), 'parts', 145, { vendor: 'Demo Bearings' });
    // An invoice from before the app, paid now; scrap sold.
    const first = await db.orders.get(open.id);
    await db.historyInvoices.put({ id: 'hdemo36', customerId: first.customerId, vehicleId: first.vehicleId, template: 'B', numberKind: 'job', number: 'OLD-1', date: `${shiftMonth(now, -5)}-10`, plateRaw: 'Z 1', plate: 'Z-1', vehicleText: 'Demo', lines: [], netFils: 210_000, vatFils: 0, totalFils: 210_000, source: { file: 'demo.pdf', sha256: 'demo', page: 1 }, importedAt: '' });
    await at(day(last, 13), '12:00', () => addDebtPayment({ customerId: first.customerId, amountFils: 210_000, method: 'transfer', date: day(last, 13) }));
    await at(day(last, 17), '12:00', () => addIncome({ category: 'other', amountFils: 32_000, method: 'cash', date: day(last, 17), note: 'Металлолом' }));
    await at(day(prev, 15), '12:00', () => addIncome({ category: 'other', amountFils: 18_000, method: 'cash', date: day(prev, 15), note: 'Металлолом' }));
  });
}

/** The words and pieces every option takes. Every figure — from the app's own report (domain/reports.ts), nothing counted anew. */
async function tools() {
  const { loadReportRecords, reportFor, stepsFor } = await import('/src/services/report.ts');
  const { shiftMonth } = await import('/src/domain/payroll.ts');
  const { monthWord } = await import('/src/domain/dates.ts');
  const { db } = await import('/src/db/db.ts');
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  const now = today.slice(0, 7);
  const month = shiftMonth(now, -1);
  const before = shiftMonth(now, -2);
  const end = (k) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5)), 0)).toISOString().slice(0, 10);
  const rec = await loadReportRecords();
  const r = reportFor(rec, `${month}-01`, end(month));
  const was = reportFor(rec, `${before}-01`, end(before));
  const cur = reportFor(rec, `${now}-01`, today);
  const known = new Map(stepsFor(rec, `${month}-01`, end(month)).steps.map((s) => [s.at, s]));
  const days = Array.from({ length: Number(end(month).slice(8)) }, (_, i) => { const at = `${month}-${String(i + 1).padStart(2, '0')}`; return known.get(at) ?? { at, net: 0, general: 0 }; });
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const word = (x) => cap(monthWord(x, 'ru').replace(/\s*\d{4}.*$/, ''));
  const gen = { Январь: 'января', Февраль: 'февраля', Март: 'марта', Апрель: 'апреля', Май: 'мая', Июнь: 'июня', Июль: 'июля', Август: 'августа', Сентябрь: 'сентября', Октябрь: 'октября', Ноябрь: 'ноября', Декабрь: 'декабря' };
  const pre = { Январь: 'январе', Февраль: 'феврале', Март: 'марте', Апрель: 'апреле', Май: 'мае', Июнь: 'июне', Июль: 'июле', Август: 'августе', Сентябрь: 'сентябре', Октябрь: 'октябре', Ноябрь: 'ноябре', Декабрь: 'декабре' };
  const cats = new Map((await db.expenseCategories.toArray()).map((c) => [c.id, c.nameRu]));
  const cars = new Map();
  const vs = new Map((await db.vehicles.toArray()).map((v) => [v.id, v]));
  for (const o of await db.orders.toArray()) { const v = vs.get(o.vehicleId); cars.set(o.id, v ? `${v.make} ${v.model}` : ''); }
  const fmt = (fils) => (Math.abs(fils) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',').split('.');
  const m = (fils, sign) => `${fils < 0 ? '−' : sign ? '+' : ''}${fmt(fils)[0]}<i>.${fmt(fils)[1]}</i>`;
  const k = (fils, sign) => `${fils < 0 ? '−' : sign && fils > 0 ? '+' : ''}${String(Math.round(Math.abs(fils) / 100)).replace(/\B(?=(\d{3})+$)/g, ',')}`;
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:0 0 auto">${d}</svg>`;
  const icon = {
    ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>'), go: S('<path d="m9 6 6 6-6 6"/>', 18), back: S('<path d="m15 6-6 6 6 6"/>', 22), fwd: S('<path d="m9 6 6 6-6 6"/>', 22), down: S('<path d="m6 9 6 6 6-6"/>', 18), up: S('<path d="m6 15 6-6 6 6"/>', 18),
    warn: S('<path d="M12 4 2.500 20h19zM12 10v4M12 17h.01"/>', 19), today: S('<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>', 18),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const screen = document.querySelector('.screen[data-role="top"]');
  const fin = screen.querySelector('.fin');
  const cols = fin.querySelector('.fin-cols');
  const V = (window.V = { screen, fin, cols, period: fin.querySelector('.fin-period'), tabs: fin.querySelector(':scope > .scroll-tabs'), card: cols.querySelector('.fin-profit'), byDays: cols.querySelector('[data-fin-bydays]'), rec, reportFor, r, was, cur, days, month, before, now, today, word, gen, pre, cats, cars, m, k, icon, make, name: word(month), old: word(before), next: word(now) });
  V.catName = (x) => cats.get(x.categoryId) ?? '';
  V.checks = r.jobs.filter((j) => j.noCost).length + r.loose.ids.length;
  /** The tab's body drawn anew. What of the switches stays above it: `period` (day · week · month and the month itself), `tabs`. */
  V.body = (html, { period = false, tabs = false } = {}) => {
    if (!period) V.period.style.display = 'none';
    if (!tabs) V.tabs.style.display = 'none';
    V.cols.replaceChildren(make(`<div class="v v-page">${html}</div>`));
  };
  V.line = (label, value, { go = true, strong, tone = '', sub = '' } = {}) => `<div class="v-line"${strong ? ' data-strong' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="v-num ${tone}">${value}</span><span class="v-dim" style="display:flex;width:18px">${go ? icon.go : ''}</span></div>`;
  /** The app's own bars — a copy, a day marked on it. */
  V.bars = (sel, css = '') => { const b = V.byDays.querySelector('.fin-pbars').cloneNode(true); b.querySelectorAll('.fin-pbar').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.finBar === sel))); b.style.cssText += css; return b.outerHTML; };
  V.rest = (items = ['Инвойсы', 'Расходы', 'По дням', 'Владелец', 'Сверка']) => `<div class="v-list">${items.map((x) => `<div class="v-line" style="padding:5px 16px;min-height:50px"><span>${x}</span><span></span><span class="v-dim" style="display:flex;width:18px">${icon.go}</span></div>`).join('')}</div>`;
  V.sub = (s) => { const e = document.querySelector('.nav-heading .page-eyebrow'); if (e) e.textContent = s; };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i:not([data-of]){font-style:normal;font-size:.76em} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:inherit}
    .v-page{display:flex;flex-direction:column;gap:14px;padding-bottom:110px} .v .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:16px} .v .v-list{background:var(--app-card);border-radius:var(--radius-group,22px);overflow:hidden} .v b{font-weight:650}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums;font-weight:650;white-space:nowrap} .v-big{font-size:38px;font-weight:700;line-height:1.12;letter-spacing:-.4px;font-variant-numeric:tabular-nums}
    .v-line{display:grid;grid-template-columns:minmax(0,1fr) auto 18px;gap:0 6px;align-items:center;min-height:46px;border-top:.5px solid var(--app-hairline);font-size:16px;width:100%;padding:5px 0} .v-line:first-child{border-top:0} .v-line>span:nth-child(2){text-align:right} .v-line[data-strong]{font-weight:700} .v-line[data-strong] .v-num{font-size:20px;font-weight:700} .v-line small{display:block;font-size:13px;font-weight:400;color:var(--app-label-2)}
    .v .v-btn{height:50px;border-radius:25px;background:var(--app-fill);font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;padding:0 16px;min-width:0}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap;flex:0 0 auto} .v .v-ink{background:#1c1c1e;color:#fff} .v .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto}
    .v-green{color:var(--mantine-color-green-8)} .v-red{color:var(--mantine-color-red-8)} .v-warn{color:var(--mantine-color-orange-8)} .v-fill-g{background:var(--mantine-color-green-8)} .v-fill-d{background:var(--app-label-3)}
    .v .scroll-tabs button{font-weight:600} .v-dock{position:absolute;left:8px;right:8px;bottom:94px;z-index:40;background:var(--app-card);border-radius:28px;padding:8px;box-shadow:0 0 0 .5px var(--app-hairline),0 6px 24px rgba(0,0,0,.10)}`;
  document.head.append(css);
}

module.exports = {
  n: 36,
  title: 'Money Tracker, месяц',
  page: 'Money Tracker · Сводка · весь экран',
  route: '/money',
  el: '.screen[data-role="top"]',
  seed,
  tools,
  open: async (page) => {
    await page.locator('[data-fin-open]').click();
    await page.locator('[data-fin-profit]').waitFor();
    await page.locator('[data-fin-period]').getByLabel('Прошлый месяц').click();
    await page.locator('[data-fin-bydays]').waitFor();
    await page.waitForTimeout(900);
  },
  now: 'Три ряда переключателей, потом расчёт из семи строк. Дни, которые вы нажимаете чаще всего, — на втором экране, под расчётом.',
  cut: { y: 0, h: 760 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Он на весь Money Tracker.',
      items: [{ what: 'Столбик дня', n: 5 }, { what: '«День»', n: 2 }, { what: '«Неделя»', n: 2 }, { what: 'Прошлый месяц «‹»', n: 2 }, { what: 'Вкладка «Расходы»', n: 1 }, { what: 'Остальные вкладки', n: 0 }],
    },
    logic: [
      { bad: 'Чаще всего вы трогаете столбики дней, а стоят они на втором экране.', fix: 'Дни — наверх.' },
      { bad: 'Столбик, потом строка под ним — и вместо месяца открыт день. «Назад» оттуда — в «Деньги», а не в месяц; зашли снова — уже январь.', fix: 'День — здесь же, месяц под ним остаётся.' },
      { bad: 'Две зелёные суммы: «Чистая прибыль» и «Итог месяца». Что в верхней ещё нет аренды и зарплат, видно, только если дочитать расчёт.', fix: 'Показать, как одна становится другой.' },
      { bad: 'До первой цифры — три ряда переключателей. Период стоит дважды, в шапке обрезан.', fix: 'Один ряд или один заголовок.' },
      { bad: '«2 машины без закупки» и «1 чек без заказа» меняют прибыль, но стоят внизу.', fix: 'Сказать рядом с цифрой.' },
    ],
    less: ['Дату под «Money Tracker»: месяц написан ниже.', 'Цветную полоску: она только про инвойсы, а стоит под всей прибылью.', 'Карточку «Общие расходы» внизу — повтор строки расчёта.'],
  },
  variants: [
    {
      name: 'Сначала дни', kind: 'place', pick: true, fixes: [1, 2, 4],
      what: 'Прибыль и столбики дней — одной карточкой сверху. Коснулись дня — его машины тут же, месяц на месте. Расчёт свёрнут, вкладки — строками внизу.',
      plus: 'ведёте пальцем по столбикам — сумма сверху меняется день за днём. Отпустили мимо — снова месяц.',
      cut: { y: 60, h: 570 },
      dom: () => {
        const { r, m, icon, bars, line, rest, checks } = V;
        V.sub('');
        V.calc = `<div class="v-card" style="padding:4px 16px">${line('Общие расходы', m(-r.general))}${line('Итог месяца', m(r.result), { strong: true, tone: 'v-green', go: false })}</div>
          <div class="v-list"><div class="v-line" style="padding:5px 16px;min-height:50px"><span>Из чего прибыль</span><span></span><span class="v-dim" style="display:flex;width:18px">${icon.down}</span></div><div class="v-line v-warn" style="padding:5px 16px;min-height:50px"><span class="v-row" style="gap:8px">${icon.warn}<b>${checks} места неточны</b></span><span></span><span class="v-dim" style="display:flex;width:18px">${icon.go}</span></div></div>`;
        V.body(`<div class="v-card" data-v-top><div class="v-dim" style="font-size:15px">Чистая прибыль</div><div class="v-big v-green">${m(r.net)}</div>${bars('', 'margin-top:12px;height:158px')}</div><div data-v-under style="display:contents">${V.calc}</div>${rest()}`, { period: true });
      },
      steps: [{ say: 'Коснулись 8-го — день здесь же', do: async (page) => {
        await page.evaluate(() => {
          const { month, rec, reportFor, cars, m, icon, bars, line } = V;
          const d = `${month}-08`;
          const x = reportFor(rec, d, d);
          const dd = `${d.slice(8)}/${d.slice(5, 7)}`;
          document.querySelector('[data-v-top]').innerHTML = `<div class="v-row v-sp" style="align-items:flex-start"><div><div class="v-dim" style="font-size:15px">${dd} · чистая прибыль</div><div class="v-big v-green">${m(x.net)}</div></div><button class="v-chip">${icon.x}${V.name}</button></div>${bars(d, 'margin-top:12px;height:158px')}`;
          document.querySelector('[data-v-under]').innerHTML = `<div class="v-card" style="padding:4px 16px">${x.jobs.map((j) => line(cars.get(j.orderId), m(j.profit, true), { sub: `${m(j.received)} − ${m(j.spent)}` })).join('')}${x.general ? line('Общие расходы', m(-x.general)) : ''}${line('Итог дня', m(x.result), { strong: true, tone: 'v-green', go: false })}</div>`;
        });
      } }],
    },
    {
      name: 'Одна цифра', kind: 'look', fixes: [3, 4, 5], against: 'вы просили по порядку: чистая прибыль, «общий расход за этот день», «показатель этого дня» (v1.116). Здесь итог — первым.',
      what: 'Убрано почти всё: сколько осталось после всех расходов и две строки, из чего. Остальное — за «Подробно».',
      plus: 'сравнение с прошлым месяцем словами.',
      dom: () => {
        const { r, was, m, icon, name, old, pre, checks } = V;
        const d = r.result - was.result;
        V.sub('');
        V.body(`<div class="v-row v-sp" style="min-height:44px"><button style="width:44px;height:44px;display:grid;place-items:center">${icon.back}</button><b style="font-size:18px">${name}</b><button style="width:44px;height:44px;display:grid;place-items:center">${icon.fwd}</button></div>
          <div style="text-align:center;padding:26px 0 18px"><div class="v-dim" style="font-size:16px">Осталось</div><div class="v-big v-green" style="font-size:50px;margin:4px 0 12px">${m(r.result)}</div><div style="font-size:16px">на <b>${m(Math.abs(d))}</b> ${d < 0 ? 'меньше' : 'больше'}, чем в ${pre[old]}</div></div>
          <div class="v-card" style="padding:4px 16px">${V.line('Чистая прибыль', m(r.net))}${V.line('Общие расходы', m(-r.general))}</div>
          <div class="v-list"><div class="v-line v-warn" style="padding:5px 16px;min-height:52px"><span class="v-row" style="gap:8px">${icon.warn}<b>${checks} места неточны</b></span><span></span><span class="v-dim" style="display:flex;width:18px">${icon.go}</span></div></div>
          <button class="v-btn" style="flex:0 0 50px">Подробно</button>`);
      },
    },
    {
      name: 'Месяц в шапке', kind: 'place', fixes: [4], against: '«месяц листается стрелками по краям» (v1.123). Здесь стрелок нет, месяц выбирают из списка.',
      what: 'Вместо «Money Tracker» в шапке сам период: «Декабрь ▾». Рядов переключателей нет, расчёт — сразу под шапкой, вкладки — строками внизу.',
      plus: 'в списке у каждого периода уже стоит его итог: сравнить и выбрать — одно касание.',
      cut: { y: 0, h: 470 },
      dom: () => {
        const { name, icon, card, cols, period, tabs, screen } = V;
        V.sub('');
        const t = document.querySelector('.nav-heading .large-title');
        t.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;font-size:22px">${name}<span style="display:flex;opacity:.6">${icon.down}</span></span>`;
        period.style.display = 'none';
        tabs.style.display = 'none';
        cols.style.marginTop = '4px';
        card.querySelector('.fin-split')?.remove();
        cols.append(V.make(`<div class="v">${V.rest()}</div>`));
      },
      steps: [{ say: 'Коснулись «Декабрь» — периоды с итогом', do: async (page) => {
        await page.evaluate(() => {
          const { rec, reportFor, today, r, was, cur, k, name, old, next, screen, make } = V;
          const back = (n) => new Date(Date.parse(today) - n * 86400e3).toISOString().slice(0, 10);
          const one = (a, b) => reportFor(rec, a, b).result;
          const mon = back((new Date(today).getUTCDay() + 6) % 7);
          const rows = [['Сегодня', one(today, today)], ['Вчера', one(back(1), back(1))], ['Эта неделя', one(mon, today)], [next, cur.result], [name, r.result, 1], [old, was.result], ['Свои дни', null]];
          screen.append(make(`<div class="v fin" style="position:absolute;z-index:60;left:16px;right:16px;top:64px;background:var(--app-card);border-radius:22px;overflow:hidden;box-shadow:0 0 0 .5px var(--app-hairline),0 14px 44px rgba(0,0,0,.20)">${rows.map(([a, v, on]) => `<div class="v-row v-sp" style="min-height:52px;padding:0 18px;border-top:.5px solid var(--app-hairline);${on ? 'background:var(--app-fill)' : ''}"><b style="font-size:17px;font-weight:${on ? 700 : 500}">${a}</b>${v === null ? `<span class="v-dim" style="display:flex">${V.icon.go}</span>` : `<span class="v-num ${v < 0 ? 'v-red' : v ? 'v-green' : 'v-dim'}" style="font-size:17px">${k(v)}</span>`}</div>`).join('')}</div>`));
        });
      } }],
    },
    {
      name: 'Лесенка', kind: 'look', fixes: [3], against: 'лесенка наличных ушла со «Сводки» на «По дням» (v1.116). Здесь она про прибыль.',
      what: 'Расчёт полосками: пришло, съели машины, съели аренда и зарплаты, осталось. Видно, как верхняя сумма становится нижней.',
      plus: 'сколько остаётся из каждых 100 полученных.',
      dom: () => {
        const { r, m } = V;
        const all = r.received + r.oldInvoicesPaid + r.otherIncome;
        const pct = (f) => `${(f / all) * 100}%`;
        let at = 0;
        const step = (label, fils, kind) => {
          const total = kind === 'total';
          const from = total ? 0 : fils < 0 ? at + fils : at;
          at = total ? fils : at + fils;
          return `<div style="padding:9px 0;${total ? 'font-weight:700' : ''}"><div class="v-row v-sp"><span>${label}</span><span class="v-num ${total ? 'v-green' : ''}" style="${total ? 'font-size:20px;font-weight:700' : ''}">${m(fils, !total && fils > 0)}</span></div><div style="height:${total ? 16 : 12}px;margin-top:6px;border-radius:5px;background:var(--app-fill);position:relative"><s style="position:absolute;top:0;bottom:0;left:${pct(from)};width:max(3px,${pct(Math.abs(fils))});border-radius:5px;background:${total ? 'var(--mantine-color-green-8)' : fils < 0 ? 'var(--app-label-3)' : '#1c1c1e'}"></s></div></div>`;
        };
        V.sub('');
        V.body(`<div class="v-card" style="padding:8px 16px">${step('Оплачено по инвойсам', r.received)}${step('Остальной приход', r.oldInvoicesPaid + r.otherIncome)}${step('Расходы на эти машины', -r.jobCosts.total)}${step('Чистая прибыль', r.net, 'total')}${step('Общие расходы', -r.general)}${step('Итог месяца', r.result, 'total')}</div>
          <div class="v-card v-row v-sp"><span>Из каждых 100 полученных<br>остаётся</span><span class="v-big v-green">${Math.round((r.result / all) * 100)}</span></div>`, { period: true });
      },
    },
    {
      name: 'По неделям', kind: 'act', fixes: [1, 2], against: 'порядок «прибыль — общий расход — итог» (v1.116) перевёрнут: итог первым, прибыль внизу.',
      what: 'Месяц — пять недель строками, у каждой полоска и итог. Коснулись недели — раскрылись её дни, коснулись дня — его машины. Переключать «Неделя» и «День» не надо.',
      plus: 'сама показывает дни без единой оплаты: сколько их и на какой неделе.',
      cut: { y: 60, h: 560 },
      dom: () => {
        const { days, r, m, k, icon } = V;
        const weeks = [];
        for (const d of days) { const w = (new Date(d.at).getUTCDay() + 6) % 7; if (!weeks.length || w === 0) weeks.push([]); weeks.at(-1).push(d); }
        V.weeks = weeks.map((w) => ({ w, name: `${Number(w[0].at.slice(8))}–${Number(w.at(-1).at.slice(8))}`, net: w.reduce((s, d) => s + d.net, 0), sum: w.reduce((s, d) => s + d.net - d.general, 0), none: w.filter((d) => d.net <= 0).length }));
        const top = Math.max(...V.weeks.map((x) => Math.abs(x.sum)));
        V.empty = (n) => `${n} ${n === 1 ? 'день' : n < 5 ? 'дня' : 'дней'} без оплат`;
        V.week = (x, open) => `<div><div class="v-row" style="min-height:66px;padding:0 16px;border-top:.5px solid var(--app-hairline)"><div style="width:96px;flex:0 0 auto"><b style="font-size:17px">${x.name}</b>${x.none ? `<div class="v-dim" style="font-size:12px;white-space:nowrap">${V.empty(x.none)}</div>` : ''}</div><div style="flex:1;height:12px"><s style="display:block;height:12px;border-radius:5px;width:${Math.max(3, (Math.abs(x.sum) / top) * 100)}%;background:${x.sum < 0 ? 'var(--mantine-color-red-8)' : 'var(--mantine-color-green-8)'}"></s></div><span class="v-num ${x.sum < 0 ? 'v-red' : ''}" style="font-size:17px">${k(x.sum)}</span><span class="v-dim" style="display:flex">${open ? icon.up : icon.down}</span></div>${open ? `<div style="background:var(--app-fill);padding:2px 16px">${x.w.map((d) => `<div class="v-line" style="min-height:44px"><span>${['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][new Date(d.at).getUTCDay()]} ${d.at.slice(8)}</span><span class="v-num ${d.net - d.general < 0 ? 'v-red' : d.net ? '' : 'v-dim'}" style="font-weight:600">${d.net || d.general ? m(d.net - d.general) : 'нет оплат'}</span><span class="v-dim" style="display:flex">${d.net ? icon.go : ''}</span></div>`).join('')}</div>` : ''}</div>`;
        V.draw = (open) => V.body(`<div class="v-row v-sp" style="align-items:baseline;padding:0 4px"><b style="font-size:17px">Итог месяца</b><span class="v-big v-green" style="font-size:30px">${m(r.result)}</span></div><div class="v-list">${V.weeks.map((x, i) => V.week(x, i === open)).join('').replace('border-top:.5px solid var(--app-hairline)', '')}</div>
          <div class="v-list"><div class="v-line" style="padding:5px 16px;min-height:50px"><span>Чистая прибыль</span><span class="v-num">${m(r.net)}</span><span class="v-dim" style="display:flex">${icon.go}</span></div><div class="v-line" style="padding:5px 16px;min-height:50px"><span>Общие расходы</span><span class="v-num">${m(-r.general)}</span><span class="v-dim" style="display:flex">${icon.go}</span></div></div>`, { period: true });
        V.sub('');
        V.draw(-1);
      },
      steps: [{ say: 'Коснулись недели — её дни', do: async (page) => { await page.evaluate(() => V.draw(1)); } }],
    },
    {
      name: 'Месяц окупился', kind: 'look', fixes: [3], against: 'чистую прибыль вы просили главной цифрой (v1.116). Здесь вместо неё — итог месяца.',
      what: 'Самый смелый: линия месяца. Начинает с общих расходов, каждая оплаченная машина её поднимает. Видно, с какого дня вы в плюсе.',
      plus: 'сколько нужно в рабочий день, чтобы закрыть расходы.',
      dom: () => {
        const { r, days, m, k, name, gen } = V;
        let at = -r.general;
        const pts = [at, ...days.map((d) => (at += d.net))];
        const cross = pts.findIndex((v) => v >= 0);
        const W = 326, H = 250, hi = Math.max(...pts), lo = Math.min(...pts);
        const x = (i) => (i / (pts.length - 1)) * W;
        const y = (v) => 14 + ((hi - v) / (hi - lo)) * (H - 28);
        const path = (a, b) => pts.slice(a, b + 1).map((v, i) => `${i ? 'L' : 'M'}${x(a + i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
        const workdays = days.filter((d) => new Date(d.at).getUTCDay() !== 0).length;
        V.sub('');
        V.body(`<div style="padding:0 4px"><div style="font-size:25px;font-weight:700;line-height:1.25">Окупился <span class="v-green">${cross} ${gen[name]}</span></div><div style="margin-top:4px;font-size:16px" class="v-dim">Дальше — ваше</div></div>
          <div class="v-card"><div class="v-row v-sp" style="align-items:baseline;margin-bottom:6px"><span>Итог месяца</span><span class="v-big v-green" style="font-size:30px">${m(r.result)}</span></div>
            <svg viewBox="0 0 ${W} ${H + 22}" width="100%" style="display:block;overflow:visible"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--app-label-3)" stroke-width="1" stroke-dasharray="3 4"/><path d="${path(0, cross)}" fill="none" stroke="var(--app-label-2)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="${path(cross, pts.length - 1)}" fill="none" stroke="var(--mantine-color-green-8)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
              <circle cx="${x(cross)}" cy="${y(pts[cross])}" r="6" fill="var(--mantine-color-green-8)" stroke="var(--app-card)" stroke-width="3"/><text x="${x(cross) + 10}" y="${y(pts[cross]) + 20}" font-size="14" font-weight="700" fill="var(--mantine-color-green-8)">${cross}</text>
              <text x="66" y="${y(lo) + 4}" font-size="13" fill="var(--app-label-2)">общие расходы ${k(-r.general)}</text>${[1, 7, 13, 19, 25, 31].filter((d) => d < pts.length).map((d) => `<text x="${x(d)}" y="${H + 18}" font-size="12" text-anchor="${d === pts.length - 1 ? 'end' : 'middle'}" fill="var(--app-label-2)">${d}</text>`).join('')}</svg></div>
          <div class="v-card v-row v-sp"><span>Чтобы окупиться,<br>в рабочий день нужно</span><span class="v-big" style="font-size:30px">${k(Math.ceil(r.general / workdays / 100) * 100)}</span></div>`, { period: true });
      },
    },
    {
      name: 'Раскрыть на месте', kind: 'act', fixes: [3], against: '«касание цифры открывает её список отдельным экраном» (v1.118). Здесь сначала раскрывается строка, список — касанием внутри.',
      what: 'Ближе всех к нынешнему: тот же расчёт, но строка раскрывается под собой. Карточка «Общие расходы» внизу больше не нужна.',
      plus: 'в раскрытом — насколько больше или меньше, чем в прошлом месяце: сразу видно, что выросло.',
      cut: { y: 200, h: 560 },
      dom: () => {
        const { r, m, icon, line, name } = V;
        V.sub('');
        const old = r.oldInvoicesPaid + r.otherIncome;
        V.sum = (open) => {
          const arrow = (row, on) => row.replace(icon.go, on ? icon.up : icon.down);
          const prev = new Map(V.was.generalByCategory.map((c) => [c.categoryId, c.gross]));
          const inside = r.generalByCategory.map((c) => { const d = c.gross - (prev.get(c.categoryId) ?? 0); return `<div class="v-line" style="grid-template-columns:minmax(0,1fr) auto 62px;min-height:44px;font-size:15px"><span>${V.catName(c)}</span><span class="v-num" style="font-weight:600">${m(c.gross)}</span><span class="v-num ${d > 0 ? 'v-warn' : 'v-dim'}" style="font-size:14px;text-align:right;font-weight:600">${d ? V.k(d, true) : 'так же'}</span></div>`; }).join('');
          return `<div class="v-card" style="padding:14px 16px 6px"><div class="v-row v-sp" style="align-items:baseline"><b style="font-size:17px">Чистая прибыль</b><span class="v-big v-green" style="font-size:32px">${m(r.net)}</span></div><div style="height:8px"></div>
            ${arrow(line('Прибыль с инвойсов', m(r.invoicesProfit), { sub: `${m(r.received)} − ${m(r.jobCosts.total)}` }))}${arrow(line('Остальной приход', m(old, true)))}${arrow(line('Общие расходы', m(-r.general)), open)}${open ? `<div style="background:var(--app-fill);border-radius:16px;padding:8px 12px 2px;margin-bottom:8px"><div class="v-row v-sp v-dim" style="font-size:13px"><span>${name}</span><span>к ${V.old.toLowerCase().replace(/ь$/, 'ю')}</span></div>${inside}</div>` : ''}${line('Итог месяца', m(r.result), { strong: true, tone: 'v-green', go: false })}</div>`;
        };
        V.body(`<div data-v-sum>${V.sum(false)}</div><div class="v-card" data-v-days>${V.byDays.innerHTML}</div>`, { period: true, tabs: true });
      },
      steps: [{ say: 'Коснулись «Общие расходы»', do: async (page) => { await page.evaluate(() => { document.querySelector('[data-v-sum]').innerHTML = V.sum(true); }); } }],
    },
    {
      name: 'Сделать точной', kind: 'act', fixes: [5], against: 'про то, что проверить, вы говорили: «сильно выделяется, скрой под список» (v1.115). Здесь это на виду.',
      what: 'Под прибылью видно: «почти точно, 3 места», ниже — первое из них. Вписали закупку — цифра пересчиталась, пришло следующее.',
      plus: 'проверенный месяц получает отметку «точно»; изменится что-то — отметка снимется.',
      cut: { y: 60, h: 560 },
      dom: () => {
        const { r, rec, m, icon, cars, line, checks } = V;
        const no = r.jobs.filter((j) => j.noCost).sort((a, b) => a.day.localeCompare(b.day));
        const price = (j) => rec.items.filter((i) => i.orderId === j.orderId && i.kind === 'part' && !i.costPriceFils).reduce((s, i) => s + Math.round(i.unitPriceFils * i.qty * 1.05), 0);
        V.sub('');
        V.ask = (i, left, off) => { const j = no[i]; return V.body(`<div class="v-card"><div class="v-dim" style="font-size:15px">Чистая прибыль</div><div class="v-row v-sp"><span class="v-big v-green">${m(r.net - off)}</span>${off ? `<span class="v-num v-dim" style="font-size:16px">${m(-off)}</span>` : ''}</div><div class="v-row v-warn" style="gap:6px;margin-top:6px;font-weight:600">${icon.warn}Почти точно · ${left} ${left === 1 ? 'место' : 'места'}</div></div>
          <div class="v-card"><div class="v-row v-sp"><b style="font-size:18px">${cars.get(j.orderId)}</b><span class="v-dim" style="font-size:15px">${j.day.slice(8)}/${j.day.slice(5, 7)}</span></div><div style="margin:4px 0 12px">Деталь продана за ${m(price(j))}. Почём куплена?</div>
            <div class="v-row" style="background:var(--app-fill);border-radius:16px;height:60px;padding:0 16px;justify-content:flex-end"><span class="v-big" style="font-size:30px${off ? ';color:var(--app-label-3)' : ''}">${off ? '0' : '340'}</span><span class="v-dim">AED</span></div><div class="v-row" style="margin-top:12px"><button class="v-btn" style="flex:0 0 auto">Позже</button><button class="v-btn v-ink">Записать</button></div></div>
          <div class="v-card" style="padding:4px 16px">${line('Общие расходы', m(-r.general))}${line('Итог месяца', m(r.result - off), { strong: true, tone: 'v-green', go: false })}</div>`, { period: true }); };
        V.ask(0, checks, 0);
      },
      steps: [{ say: 'Вписали 340 + VAT — прибыль стала точнее', do: async (page) => { await page.evaluate(() => V.ask(1, V.checks - 1, 35700)); } }],
    },
    {
      name: 'Листать месяцы', kind: 'act', fixes: [4], against: '«месяц листается стрелками по краям» (v1.123). Здесь — пальцем.',
      what: 'Месяц — карточка, её ведут пальцем вбок. Соседние выглядывают по краям. Стрелок и даты в шапке нет.',
      plus: 'под карточкой все месяцы столбиками: видно, растёте или нет. Коснулись столбика — открылся тот месяц.',
      cut: { y: 60, h: 580 },
      dom: () => {
        const { r, was, cur, m, k, name, old, next, line, icon } = V;
        const seg = V.period.querySelector('.scroll-tabs').cloneNode(true);
        const data = [[old, was], [name, r], [next, cur]];
        const card = (x, css) => { const [w, q] = x; return `<div class="v-card" style="flex:0 0 322px;min-height:300px;${css}"><div style="font-size:20px;font-weight:700">${w}</div><div class="v-dim" style="font-size:15px;margin-top:10px">Чистая прибыль</div><div class="v-big ${q.net > 0 ? 'v-green' : ''}" style="margin-bottom:12px">${m(q.net)}</div>${line('Оплачено', m(q.received))}${line('На эти машины', m(-q.jobCosts.total))}${line('Другой приход', m(q.oldInvoicesPaid + q.otherIncome, true))}${line('Общие расходы', m(-q.general))}${line('Итог месяца', m(q.result), { strong: true, tone: q.result < 0 ? 'v-red' : 'v-green', go: false })}</div>`; };
        V.sub('');
        V.show = (i) => {
          const top = Math.max(...data.map((x) => x[1].result));
          V.body(`<div data-v-seg style="display:contents"></div><div style="margin:0 -16px;overflow:hidden"><div style="display:flex;gap:10px;transform:translateX(${34 - i * 332}px)">${data.map((x, n) => card(x, n === i ? '' : 'opacity:.55')).join('')}</div></div>
            <div class="v-card"><div style="display:flex;gap:14px;align-items:flex-end">${data.map(([w, q], n) => `<div style="flex:1;text-align:center"><div class="v-num" style="font-size:15px;margin-bottom:6px;${n === i ? '' : 'font-weight:500;color:var(--app-label-2)'}">${k(q.result)}</div><div style="height:${Math.max(4, (Math.max(0, q.result) / top) * 46)}px;border-radius:8px;background:${n === i ? 'var(--mantine-color-green-8)' : 'var(--app-label-3)'}"></div><div style="margin-top:6px;font-size:14px;${n === i ? 'font-weight:700' : 'color:var(--app-label-2)'}">${w}</div></div>`).join('')}</div></div>`);
          document.querySelector('[data-v-seg]').replaceWith(seg);
        };
        V.show(1);
      },
      steps: [{ say: 'Провели вправо — ноябрь', do: async (page) => { await page.evaluate(() => V.show(0)); } }],
    },
    {
      name: 'Период под пальцем', kind: 'place', fixes: [4],
      what: 'День, неделя, месяц и стрелки — внизу, под большим пальцем: их вы нажимаете чаще вкладок. Сверху сразу цифра и расчёт, вкладки — в конце.',
      plus: 'ушли в прошлое — рядом появляется «Сейчас»: одно касание, и снова сегодняшний день, неделя или месяц.',
      dom: () => {
        const { r, m, icon, name, line, checks, make, screen } = V;
        V.sub('');
        V.body(`<div class="v-card"><div class="v-row v-sp"><b style="font-size:17px">Чистая прибыль</b><span class="v-row v-warn" style="gap:5px;font-weight:600;font-size:15px">${icon.warn}${checks}</span></div><div class="v-big v-green" style="margin:2px 0 10px">${m(r.net)}</div>
          ${line(`Оплачено по инвойсам · ${r.jobs.filter((j) => j.received > 0).length}`, m(r.received))}${line('Расходы на эти машины', m(-r.jobCosts.total))}${line('Старые инвойсы', m(r.oldInvoicesPaid, true))}${line('Другой приход', m(r.otherIncome, true))}${line('Общие расходы', m(-r.general))}${line('Итог месяца', m(r.result), { strong: true, tone: 'v-green', go: false })}</div>
          <div class="v-list" style="opacity:1"><div class="v-line" style="padding:5px 16px;min-height:50px"><span>Не входит в прибыль</span><span></span><span class="v-dim" style="display:flex">${icon.go}</span></div></div>${V.rest()}`);
        V.cols.querySelector('.v-page').style.paddingBottom = '230px';
        const seg = V.period.querySelector('.scroll-tabs').cloneNode(true);
        seg.style.margin = '0';
        const dock = make(`<div class="v v-dock"><div class="v-row v-sp" style="margin-bottom:6px;gap:4px"><button style="width:44px;height:44px;display:grid;place-items:center">${icon.back}</button><b style="font-size:17px;flex:1;text-align:center">${name}</b><button class="v-chip">${icon.today}Сейчас</button><button style="width:44px;height:44px;display:grid;place-items:center">${icon.fwd}</button></div></div>`);
        dock.append(seg);
        // (the list does not show between the dock and the bar)
        screen.append(make('<div style="position:absolute;left:0;right:0;bottom:0;height:150px;z-index:30;background:var(--app-canvas-2,#f2f2f7)"></div>'));
        screen.append(dock);
      },
    },
  ],
};
