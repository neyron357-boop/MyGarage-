/*
 * №38 (ZIP 01/01/2027): верх «Деньги · Учёт» — карточка кассы, «Приход», «Расход», «Отчёт дня». Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-38.cjs
 * Данные — те же придуманные, что у №37, и одна деталь в кредит. Варианты образца (sample-money.cjs) и выбранные 31/12 (№11, №12, №25) не повторяются.
 */
const { seed: book } = require('./2027-01-01-37.cjs');
const TOP = '.screen[data-role="top"] .tab-panel > .mantine-Stack-root > .mantine-Stack-root:first-child';

async function seed(page) {
  await book(page);
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { addExpense } = await import('/src/services/money.ts');
    const cat = (await db.expenseCategories.toArray()).find((c) => c.code === 'parts').id;
    const day = new Date(Date.now() + 4 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    await addExpense({ date: day, categoryId: cat, amountFils: 45000, vatFils: 0, vendor: 'Sharjah Spares Market', method: 'credit', note: 'Амортизаторы', noLimit: true });
  });
}

/** The parts of every option. Figures — the demo's own, from the app's services; the rows of other days — the list's own rows. */
async function tools() {
  const { db } = await import('/src/db/db.ts');
  const { loadLedger } = await import('/src/services/ledger.ts');
  const { loadOwing } = await import('/src/services/debts.ts');
  const { moved } = await import('/src/domain/ledger.ts');
  const book = await loadLedger();
  const owing = await loadOwing();
  const cats = await db.expenseCategories.toArray();
  const { expenseCatName } = await import('/src/domain/expenseCats.ts');
  const screen = document.querySelector('.screen[data-role="top"]');
  const root = screen.querySelector('.tab-panel > .mantine-Stack-root > .mantine-Stack-root:first-child');
  const S = (d, n = 20) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;display:block">${d}</svg>`;
  const P = {
    plus: '<path d="M12 5v14M5 12h14"/>', in: '<path d="M17 7 7 17M16 17H7V8"/>', out: '<path d="M7 17 17 7M8 7h9v9"/>', go: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', ok: '<path d="m5 12 5 5L20 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    doc: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4"/>',
    cash: '<path d="M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3"/><path d="M7 10a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z"/><path d="M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/>',
    cam: '<path d="M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2"/><path d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
    man: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>', again: '<path d="M4 12V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H4M7 21l-3-3 3-3"/>', mic: '<path d="M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M8 21h8M12 17v4"/>',
    shop: '<path d="M3 21h18M3 7v1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7H3l2-4h14l2 4M5 21V11M19 21V11M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4"/>', owner: '<path d="M12 6l4 6 5-4-2 10H5L3 8l5 4z"/>',
    drop: '<path d="M7.500 19.400c2.600 2.100 6.400 2.100 9 0s3.300-5.700 1.600-8.500l-4.900-7.300a1.400 1.400 0 0 0-2.300 0L6 10.900c-1.700 2.800-1.100 6.400 1.500 8.500"/>', send: '<path d="M12 5v14M6 11l6-6 6 6"/>',
  };
  const icon = (k, n) => S(P[k], n);
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const m = (fils, sign) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : sign ? '+' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const day = (ago) => new Date(Date.now() + 4 * 3600e3 - ago * 86400e3).toISOString().slice(0, 10);
  const of = (date) => book.entries.filter((e) => e.date === date).reverse();
  const cashAt = (date) => [...book.entries].reverse().find((e) => e.purse === 'cash' && e.date <= date)?.cashAfter ?? book.cashStartFils;
  const cashMove = (date) => of(date).filter((e) => e.purse === 'cash').reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0);
  const net = (date) => of(date).filter(moved).reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0);
  const box = screen.querySelector('.day-head').parentElement.parentElement;
  const rows = [...box.querySelectorAll('.list-row')];
  const sample = { in: rows.find((r) => r.textContent.includes('+')), out: rows.find((r) => r.textContent.includes('−')) };
  const names = { service: 'Работа / ремонт', sales: 'Продажа', other: 'Прочий приход', order: 'Оплата заказа', prepayment: 'Предоплата' };
  const nameOf = (e) => names[e.category] ?? expenseCatName(cats.find((c) => c.id === e.category) ?? cats[0], 'ru');
  /** A day before this month, in the list's own look: its head and its rows. */
  const dayBox = (ago, word) => {
    const next = box.cloneNode(true);
    const list = next.querySelector('.list');
    list.replaceChildren(...of(day(ago)).map((e) => {
      const r = sample[e.kind].cloneNode(true);
      r.querySelector('.title').textContent = nameOf(e);
      r.querySelector('.title').style.cssText = 'font-weight:600;font-size:16px';
      r.querySelector('.subtitle').innerHTML = `<span style="font-size:13px">${[(e.note ?? '').split(' · ')[0], e.purse === 'cash' ? 'Наличные' : e.purse === 'credit' ? 'В кредит' : 'Карта'].filter(Boolean).join(' · ')}</span>`;
      const money = r.querySelector('.money');
      money.innerHTML = m(e.kind === 'in' ? e.amountFils : -e.amountFils, 1).replace('<i>', '<span class="frac">').replace('</i>', '</span>');
      money.parentElement.replaceChildren(money);
      return r;
    }));
    next.querySelector('.day-head').textContent = word;
    next.querySelector('.day-head').nextElementSibling.textContent = `${net(day(ago)) < 0 ? '−' : '+'}${(Math.abs(net(day(ago))) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} AED`;
    return next;
  };
  const adds = [...root.children].find((x) => x.matches('.mantine-Group-root') && x.querySelectorAll('button').length === 2);
  const V = { book, owing, screen, root, icon, make, m, day, of, cashAt, cashMove, net, box, dayBox, nameOf, adds,
    card: root.querySelector('.money-card'), report: root.querySelector('[data-day-report-open]'), month: root.querySelector('.month-field'), find: root.nextElementSibling, filters: screen.querySelector('.ledger-filters'),
    title: screen.querySelector('.nav-title'), now: book.cash };
  /** The black card with what an option puts in it. */
  V.black = (html) => { const c = make(`<div class="v v-dark">${html}</div>`); (V.at ?? V.card).replaceWith(c); V.at = c; return c; };
  window.V = V;
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.72em;opacity:.7;font-weight:600} .v button{border:0;font:inherit;color:inherit;background:none;padding:0} .v b{font-weight:650} .v .v-dim i,.v .entry-sub i{font-size:1em}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums;white-space:nowrap} .v-go{color:var(--app-label-3);display:grid}
    .v-dark{background:#1c1c1e;color:#fff;border-radius:24px;padding:16px 18px} .v-dark .v-dim{color:rgba(255,255,255,.66)} .v-light{background:var(--app-card,#fff);border-radius:24px;padding:16px 18px}
    .v-big{font-size:38px;font-weight:700;line-height:1.1;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
    .v .v-main{height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;min-width:0} .v .v-soft{background:var(--app-fill);color:inherit}
    .v .v-round{width:52px;height:52px;border-radius:26px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto}
    .v-dark .v-chip,.v-dark .v-round,.v-dark .v-half{background:rgba(255,255,255,.14)!important}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap}
    .v .v-half{flex:1;min-height:76px;border-radius:18px;padding:10px 12px 10px 14px;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:6px}
    .v-green{color:#1e7b3a}.v-orange{color:#b25e00} .v-line{border-top:.5px solid var(--app-hairline)}`;
  document.head.append(css);
}

module.exports = {
  n: 38,
  title: 'Верх «Денег»: касса и кнопки',
  page: 'Деньги · Учёт',
  route: '/money',
  screen: [390, 797],
  el: TOP,
  seed,
  tools,
  now: 'Месяц, чёрная карточка, «Приход», «Расход», «Отчёт дня» во всю ширину, поиск, чипы. Сам учёт начинается внизу экрана: видно одну операцию.',
  cut: { y: 0, h: 797 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Он на весь экран «Деньги». Чаще всего открывали строку списка: 9 раз.',
      items: [{ what: 'Расход', n: 2 }, { what: 'Отчёт дня', n: 2 }, { what: 'Прошлый месяц', n: 2 }, { what: 'Касса (остатки)', n: 1 }, { what: 'Приход', n: 0 }, { what: 'Стрелки за месяц', n: 0 }],
    },
    logic: [
      { bad: 'На карточке карандаш у «начала» месяца. А открывается другое начало: когда завели учёт. После первого закрытия кассы там и менять нечего.', fix: 'Убрать. Касса ведёт к деньгам, а не к настройке.' },
      { bad: '1-го числа всё обнуляется: вчерашние операции пропали с экрана, они за стрелкой месяца.', fix: 'Список идёт подряд, без стены между месяцами.' },
      { bad: '«Приход» и «Расход» стоят трижды: стрелками в карточке, кнопками и чипами. Стрелки считают только наличные, список под ними — ещё и карту.', fix: 'Добавлять и отбирать в одном месте.' },
      { bad: '«Отчёт дня» больше всех кнопок и не говорит, отправлен ли он уже.', fix: 'Меньше места, больше толку: видно, что ушёл.' },
      { bad: 'Смотрите чаще всего список, а до него три четверти экрана.', fix: 'Верх — в две строки.' },
    ],
    less: ['Пилюлю «начало … ✎».', 'Стрелки пришло / ушло за месяц.', 'Строку месяца, пока открыт текущий.'],
  },
  variants: [
    {
      name: 'Касса в заголовке', kind: 'place', pick: true, fixes: [1, 4, 5], against: 'нет чёрной карточки «как у банка» (v0.32), месяц — чипом, без стрелок (v1.123).',
      what: 'Вместо слова «Деньги» — сама касса. Под вкладками один ряд: расход, приход, отчёт. Операции начинаются почти сразу.',
      plus: 'под суммой видно, на сколько касса изменилась с утра. Точка на отчёте — сегодняшний ещё не ушёл.',
      dom: () => {
        const { card, adds, report, month, title, root, icon, make, m, now, cashMove, day, filters } = V;
        card.remove(); adds.remove(); report.remove(); month.remove();
        const c = cashMove(day(0));
        title.innerHTML = `<span class="v" style="display:block;line-height:1.15;letter-spacing:-.3px"><span class="v-num" style="font-size:22px;font-weight:700">${m(now)}</span><span class="v-dim v-num" style="display:block;font-size:13px;letter-spacing:0">с утра <b class="${c < 0 ? '' : 'v-green'}">${m(c, 1)}</b></span></span>`;
        root.append(make(`<div class="v v-row" style="gap:8px"><button class="v-main">${icon('out')} Расход</button><button class="v-main v-soft">${icon('in')} Приход</button><button class="v-round" aria-label="Отчёт дня" style="position:relative">${icon('doc', 22)}<span style="position:absolute;top:11px;right:12px;width:9px;height:9px;border-radius:5px;background:#e8730c;box-shadow:0 0 0 2px #ececef"></span></button></div>`));
        filters.prepend(make(`<button type="button" class="chip" style="white-space:nowrap;display:inline-flex;align-items:center;gap:4px"><span>Январь</span>${icon('down', 16)}</button>`));
      },
    },
    {
      name: 'Отчёт у своего дня', kind: 'place', fixes: [2, 4],
      what: 'Большой кнопки нет. «Отчёт» стоит в строке дня, рядом с его операциями, — у сегодня, у вчера, у любого.',
      plus: 'у каждого дня видно, ушёл ли отчёт владельцу. Пропустили день — он оранжевый, пока не отправите.',
      cut: { y: 200, h: 508 },
      dom: () => {
        const { report, box, dayBox, make, icon } = V;
        report.remove();
        const older = [dayBox(1, 'Вчера'), dayBox(2, new Date(Date.now() + 4 * 3600e3 - 2 * 86400e3).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }))];
        box.after(...older);
        const put = (b, html) => { const h = b.querySelector('.day-head').parentElement; h.style.minHeight = '48px'; h.style.marginBottom = '2px'; const sum = h.lastElementChild; sum.style.marginLeft = 'auto'; sum.style.marginRight = '10px'; h.style.paddingRight = '0'; h.append(make(`<span class="v">${html}</span>`)); };
        put(box, `<button class="v-chip" style="background:#1c1c1e;color:#fff">${icon('doc', 18)} Отчёт</button>`);
        put(older[0], `<button class="v-chip" style="background:#ffefd9;color:#b25e00">${icon('doc', 18)} Не ушёл</button>`);
        put(older[1], `<button class="v-chip v-green" style="background:#e2f6e8">${icon('ok', 18)} Ушёл</button>`);
      },
      steps: [{ say: 'Пролистали: вчерашний не ушёл, позавчерашний ушёл', do: (page) => page.evaluate(() => { const s = V.screen.querySelector('.screen-scroll'); const d = V.box.nextElementSibling; s.scrollTop += d.getBoundingClientRect().top - 206; }) }],
    },
    {
      name: 'Почти ничего', kind: 'place', fixes: [1, 2, 3, 5], against: 'карточки «как у банка» (v0.32) нет совсем. И «＋» встаёт на место камеры, а её вы просили большой кнопкой (v1.108).',
      what: 'Только поиск и операции подряд, без месяцев. Записать — круглой кнопкой «＋» внизу: расход, приход, чек, отчёт.',
      plus: 'касса стоит у каждого дня: сколько было в ящике к вечеру. Искать, когда разошлось, — глазами.',
      cut: { y: 56, h: 420 },
      dom: () => {
        const { card, adds, report, month, root, filters, box, dayBox, make, icon, m, cashAt, day } = V;
        card.remove(); adds.remove(); report.remove(); month.remove(); root.remove(); filters.remove();
        const older = [dayBox(1, 'Вчера')];
        box.after(...older);
        [box, ...older].forEach((b, i) => { const h = b.querySelector('.day-head').parentElement; h.style.alignItems = 'baseline'; h.lastElementChild.replaceWith(make(`<span class="v v-num" style="font-size:${i ? 15 : 24}px;font-weight:700"><span class="v-dim" style="margin-right:6px;font-size:14px">в кассе</span>${m(cashAt(day(i)))}</span>`)); });
        const plus = document.querySelector('.tab-plus');
        plus.innerHTML = icon('plus', 28);
        plus.style.cssText += 'display:grid;place-items:center;color:#fff';
      },
      steps: [{ say: 'Пролистали: у вчера — своя касса', do: (page) => page.evaluate(() => { const b = V.screen.querySelector('.screen-scroll'); b.scrollTop += V.box.nextElementSibling.getBoundingClientRect().top - 190; }) }],
    },
    {
      name: 'Числа и есть кнопки', kind: 'look', fixes: [1, 3, 4],
      what: 'Ближе всего к нынешнему. «Приход» и «Расход» переехали в карточку вместе со своими числами. «Отчёт дня» — значком в углу.',
      plus: 'число — за сегодня, наличные и карта вместе. Удержали половину — в списке остались только её операции.',
      dom: () => {
        const { black, adds, report, icon, m, now, of, day, filters } = V;
        adds.remove(); report.remove();
        const sum = (k) => of(day(0)).filter((e) => e.kind === k && e.purse !== 'credit').reduce((s, e) => s + e.amountFils, 0);
        black(`<div class="v-row v-sp" style="align-items:flex-start"><div><span class="v-dim" style="font-size:15px">Наличные</span><div class="v-big" style="margin-top:4px">${m(now)}</div></div><button class="v-round" style="width:48px;height:48px" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>
          <div class="v-row" style="gap:8px;margin-top:16px">${[['in', 'Приход', sum('in')], ['out', 'Расход', sum('out')]].map(([k, w, s]) => `<button class="v-half"><span><span class="v-row" style="gap:4px;font-size:16px;font-weight:600">${w}</span><span class="v-num" style="font-size:16px;opacity:.72">${m(s)}</span></span><span style="width:36px;height:36px;border-radius:18px;background:#fff;color:#1c1c1e;display:grid;place-items:center">${icon('plus')}</span></button>`).join('')}</div>`);
        [...filters.children].forEach((c) => /Приходы|Расходы/.test(c.textContent) && c.remove());
      },
    },
    {
      name: 'Последняя запись', kind: 'look', fixes: [1, 3],
      what: 'Вместо стрелок за месяц карточка показывает, что двигало кассу последним. Видно сразу, записали вы это или забыли.',
      plus: '«Ещё раз» — такой же расход сегодняшним днём. Вода, топливо, мойка — одно касание и «Отменить».',
      dom: () => {
        const { black, adds, report, icon, make, m, now, of, day, nameOf } = V;
        report.remove();
        const last = of(day(0)).find((e) => e.purse === 'cash');
        black(`<span class="v-dim v-row" style="gap:6px;font-size:15px">${icon('cash', 18)} Наличные</span><div class="v-big" style="margin:6px 0 14px">${m(now)}</div>
          <div class="v-row" style="border-top:.5px solid rgba(255,255,255,.2);padding-top:12px;gap:10px"><span style="flex:1;min-width:0"><b class="v-num" style="display:block;font-size:17px">${last.note.split(' · ')[1]} ${m(-last.amountFils)}</b><span class="v-dim">${last.note.split(' · ')[0]} · сегодня</span></span><button class="v-chip">${icon('again', 18)} Ещё раз</button></div>`);
        adds.replaceWith(make(`<div class="v v-row" style="gap:8px"><button class="v-main">${icon('out')} Расход</button><button class="v-main v-soft">${icon('in')} Приход</button><button class="v-round" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>`));
      },
    },
    {
      name: 'Сколько свободно', kind: 'look', fixes: [1, 3], against: 'чёрная карточка «как у банка» (v0.32) становится белой.',
      what: 'Крупно — не всё, что в ящике, а сколько из этого ваше: касса минус то, что обещали магазинам. Полоска показывает долю.',
      plus: 'новый счёт «свободно». Не хватает на долги — число станет оранжевым раньше, чем магазин позвонит.',
      dom: () => {
        const { card, adds, report, icon, make, m, now, owing } = V;
        report.remove();
        const free = now - owing.owe;
        card.replaceWith(make(`<div class="v v-light"><div class="v-row v-sp"><span class="v-dim" style="font-size:15px">Свободно</span><span class="v-dim" style="font-size:15px">наличные</span></div><div class="v-big" style="margin:4px 0 14px">${m(free)}</div>
          <div style="display:flex;gap:3px;height:12px"><span style="flex:${free / now};background:#1c1c1e;border-radius:6px"></span><span style="flex:${owing.owe / now};background:#f0a04b;border-radius:6px"></span></div>
          <div class="v-row v-sp" style="min-height:44px;margin-top:8px"><span>В кассе</span><b class="v-num">${m(now)}</b></div>
          <div class="v-row v-sp v-line" style="min-height:44px;margin-bottom:-8px"><span class="v-row" style="gap:8px"><span style="width:10px;height:10px;border-radius:5px;background:#f0a04b"></span>Отдать магазинам</span><span class="v-row" style="gap:6px"><b class="v-num">${m(-owing.owe)}</b><span class="v-go">${icon('go', 18)}</span></span></div></div>`));
        adds.replaceWith(make(`<div class="v v-row" style="gap:8px"><button class="v-main">${icon('out')} Расход</button><button class="v-main v-soft">${icon('in')} Приход</button><button class="v-round" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>`));
      },
    },
    {
      name: 'На что ушло', kind: 'look', fixes: [2, 3], against: 'чёрная карточка «как у банка» (v0.32) становится белой, строки месяца нет (v1.123).',
      what: 'Касса — одной строкой. Под ней, на что уходят деньги: три главных вида за 30 дней, а не с начала месяца.',
      plus: 'касание по виду оставляет в списке только его. Сколько уходит на запчасти — видно без отчётов.',
      dom: () => {
        const { card, adds, report, month, root, icon, make, m, now, book, day, nameOf } = V;
        report.remove(); month.remove();
        const by = {};
        let all = 0;
        for (const e of book.entries) if (e.source === 'expense' && e.date >= day(30)) { by[nameOf(e)] = (by[nameOf(e)] ?? 0) + e.amountFils; all += e.amountFils; }
        const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3);
        card.replaceWith(make(`<div class="v v-light" style="padding-bottom:10px"><div class="v-row v-sp" style="min-height:36px"><span>Наличные</span><b class="v-num" style="font-size:26px">${m(now)}</b></div>
          <div class="v-row v-sp v-line" style="margin-top:12px;padding-top:12px"><span class="v-dim" style="font-size:15px">Ушло за 30 дней</span><b class="v-num">${m(all)}</b></div>
          ${top.map(([w, s]) => `<button style="display:block;width:100%;min-height:48px;text-align:left;padding-top:8px"><span class="v-row v-sp" style="font-size:15px"><span>${w}</span><span class="v-num" style="font-weight:600">${m(s)}</span></span><span style="display:block;height:8px;border-radius:4px;background:#ececef;margin-top:6px"><span style="display:block;height:8px;border-radius:4px;width:${(s / all) * 100}%;background:#1c1c1e"></span></span></button>`).join('')}</div>`));
        adds.replaceWith(make(`<div class="v v-row" style="gap:8px"><button class="v-main">${icon('out')} Расход</button><button class="v-main v-soft">${icon('in')} Приход</button><button class="v-round" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>`));
      },
    },
    {
      name: 'Смахнуть кассу', kind: 'act', fixes: [3, 5], against: 'движение вбок в «Деньгах» сейчас листает вкладки. Над карточкой оно станет записью.',
      what: 'Кнопок под карточкой нет. Потянули её влево — расход, вправо — приход. Так вы уже смахиваете строку долга.',
      plus: 'сразу два пути: вписать сумму или снять чек. Потянули до конца — камера открылась сама.',
      cut: { y: 112, h: 300 },
      dom: () => {
        const { black, adds, report, icon, m, now } = V;
        adds.remove(); report.remove();
        V.slab = (w) => {
          const c = black('');
          c.style.cssText = 'background:#d9d9de;padding:0;position:relative;height:132px;overflow:hidden;border-radius:24px;color:#fff';
          const act = (ic, word, bg) => `<button style="width:88px;display:grid;justify-items:center;align-content:center;gap:6px;font-size:15px;font-weight:600;color:#1c1c1e;background:${bg}">${icon(ic, 24)}${word}</button>`;
          c.innerHTML = `${w ? `<div style="position:absolute;inset:0;display:flex;justify-content:flex-end">${act('out', 'Вписать', '#e4e4ea')}${act('cam', 'Чек', '#d9d9de')}</div>` : ''}
            <div style="position:absolute;inset:0;${w ? `right:${w}px;` : ''}background:#1c1c1e;border-radius:24px;padding:16px 18px"><div class="v-row v-sp" style="align-items:flex-start"><span><span class="v-dim" style="font-size:15px;color:rgba(255,255,255,.66)">Наличные</span><span class="v-big" style="display:block;margin-top:4px;${w ? 'font-size:28px' : ''}">${m(now)}</span></span>${w ? '' : `<button class="v-round" style="width:48px;height:48px;background:rgba(255,255,255,.14)" aria-label="Отчёт дня">${icon('doc', 22)}</button>`}</div>
            ${w ? '' : `<div class="v-row v-sp" style="margin-top:12px;font-size:15px;font-weight:600;opacity:.8"><span class="v-row" style="gap:2px">Приход ${icon('go', 18)}</span><span class="v-row" style="gap:2px">${icon('back', 18)} Расход</span></div>`}</div>`;
        };
        V.slab(0);
      },
      steps: [{ say: 'Потянули влево: вписать или снять чек', do: (page) => page.evaluate(() => V.slab(176)) }],
    },
    {
      name: 'Написать, как в чате', kind: 'act', fixes: [3, 5],
      what: 'Вместо кнопок — строка внизу, у пальца. Пишете или говорите: «90 топливо». Самый смелый вариант.',
      plus: 'приложение само разбирает сумму, вид и чем платили и показывает, что запишет. «Пришло 200» — и это приход.',
      cut: { y: 300, h: 497 },
      dom: () => {
        const { black, adds, report, icon, make, m, now, screen } = V;
        adds.remove(); report.remove();
        black(`<div class="v-row v-sp"><div><span class="v-dim" style="font-size:15px">Наличные</span><div class="v-big" style="font-size:32px;margin-top:2px">${m(now)}</div></div><button class="v-round" style="width:48px;height:48px" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>`);
        V.line = (text, card = '') => {
          screen.querySelector('.v-say')?.remove();
          screen.append(make(`<div class="v v-say" style="position:absolute;left:0;right:0;bottom:${card ? 0 : 90}px;z-index:40;padding:10px 14px ${card ? 14 : 10}px;background:var(--app-canvas-2,#f2f2f7);${card ? 'border-top:.5px solid var(--app-hairline)' : ''}">${card}<div class="v-row" style="gap:8px"><span style="flex:1;height:48px;border-radius:24px;background:#fff;border:1px solid #d8d8dc;padding:0 18px;display:flex;align-items:center;font-size:17px">${text || '<span style="color:var(--app-label-2)">90 топливо</span>'}</span><button class="v-round" style="width:48px;height:48px;background:#1c1c1e;color:#fff" aria-label="${text ? 'Записать' : 'Сказать'}">${icon(text ? 'send' : 'mic', 22)}</button></div></div>`));
        };
        V.line('');
      },
      steps: [{ say: 'Написали — видно, что запишет', do: (page) => page.evaluate(() => {
        const { icon, m, now, make } = V;
        document.querySelector('.tab-bar-wrap').style.display = 'none';
        V.line('90 топливо<span style="display:inline-block;width:2px;height:22px;background:#1c1c1e;margin-left:2px"></span>', `<div class="v-light" style="padding:12px 16px;margin-bottom:10px;border-radius:20px;border:.5px solid var(--app-hairline)"><div class="v-row v-sp"><span class="v-row"><span style="width:40px;height:40px;border-radius:20px;background:#ececef;display:grid;place-items:center">${icon('drop')}</span><span><b style="display:block">Расходники</b><span class="v-dim">топливо · наличные · сегодня</span></span></span><b class="v-num" style="font-size:20px">${m(-9000)}</b></div><div class="v-row v-sp v-line v-dim" style="margin-top:10px;padding-top:10px;font-size:15px"><span>Останется в кассе</span><b class="v-num" style="color:var(--mantine-color-text)">${m(now - 9000)}</b></div></div>`);
        const keys = [['Й', 'Ц', 'У', 'К', 'Е', 'Н', 'Г', 'Ш', 'Щ', 'З', 'Х'], ['Ф', 'Ы', 'В', 'А', 'П', 'Р', 'О', 'Л', 'Д', 'Ж', 'Э'], ['Я', 'Ч', 'С', 'М', 'И', 'Т', 'Ь', 'Б', 'Ю']];
        document.querySelector('.v-say').append(make(`<div style="margin:12px -14px -14px;padding:8px 4px 22px;background:#d3d5db;display:grid;gap:8px">${keys.map((r) => `<div style="display:flex;gap:5px;justify-content:center">${r.map((k) => `<span style="width:30px;height:40px;border-radius:6px;background:#fff;display:grid;place-items:center;font-size:20px">${k}</span>`).join('')}</div>`).join('')}</div>`));
      }) }],
    },
    {
      name: 'Одна кнопка «Записать»', kind: 'act', fixes: [3, 4, 5], against: '02/12 вы оставили аванс «через «Зарплаты»». Здесь он ещё и отсюда.',
      what: 'Вместо трёх кнопок одна. Коснулись — на её месте шесть дел словами, как вы их и называете.',
      plus: 'аванс, долг магазину и «Взял владелец» — с первого экрана, без поиска по вкладкам «Зарплаты», «Долги» и «Касса».',
      cut: { y: 112, h: 440 },
      dom: () => {
        const { black, adds, report, icon, make, m, now } = V;
        report.remove();
        black(`<div class="v-row v-sp"><div><span class="v-dim" style="font-size:15px">Наличные</span><div class="v-big" style="margin-top:2px">${m(now)}</div></div><button class="v-round" style="width:48px;height:48px" aria-label="Отчёт дня">${icon('doc', 22)}</button></div>`);
        V.one = make(`<div class="v v-row"><button class="v-main">${icon('plus', 22)} Записать</button></div>`);
        adds.replaceWith(V.one);
      },
      steps: [{ say: 'Коснулись: что случилось?', do: (page) => page.evaluate(() => {
        const { one, make, icon } = V;
        one.replaceWith(make(`<div class="v" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${[['out', 'Расход'], ['cam', 'Снять чек'], ['in', 'Приход'], ['man', 'Аванс'], ['shop', 'Долг магазину'], ['owner', 'Взял владелец']].map(([ic, w], i) => `<button style="min-height:88px;border-radius:20px;${i ? 'background:var(--app-card,#fff)' : 'background:#1c1c1e;color:#fff'};display:grid;justify-items:center;align-content:center;gap:8px;font-size:15px;line-height:1.15;font-weight:600;text-align:center;padding:0 6px">${icon(ic, 24)}<span>${w}</span></button>`).join('')}</div>`));
      }) }],
    },
  ],
};
