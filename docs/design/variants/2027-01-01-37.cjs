/*
 * №37 (ZIP 01/01/2027): лист операции «Оплата заказа» из книги «Деньги · Учёт». Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-37.cjs
 * Данные — демо и придуманные (seed): за машину заплатили дважды — вчера 100 наличными, сейчас 299 переводом; из этих денег ещё ничего не ушло.
 */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { addPayment, addExpense } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const day = (ago) => new Date(Date.now() + 4 * 3600e3 - ago * 86400e3).toISOString().slice(0, 10);
    // A moment of a day; today's — never after now.
    const at = (ago, hm, fn) => runAt(new Date(Math.min(new Date(`${day(ago)}T${hm}:00+04:00`).getTime(), Date.now() - 60e3)).toISOString(), fn);
    const cats = await db.expenseCategories.toArray();
    const cat = (code) => (cats.find((c) => c.code === code) ?? cats[0]).id;
    const jobs = await db.orders.toArray();
    const job = (n) => jobs.find((o) => o.number === n).id;
    const spend = (ago, hm, code, fils, vendor, note, more = {}) => at(ago, hm, () => addExpense({ date: day(ago), categoryId: cat(code), amountFils: fils, vatFils: 0, vendor, method: 'cash', note, noLimit: true, ...more }));
    const take = (ago, hm, category, fils, note) => at(ago, hm, () => addIncome({ date: day(ago), category, amountFils: fils, method: 'cash', note }));
    await take(3, '11:20', 'service', 65000, 'Замена ремня');
    await spend(3, '16:05', 'parts', 18000, 'Sharjah Spares Market', 'Ремень и ролик');
    await take(2, '12:40', 'sales', 30000, 'Старый аккумулятор');
    await spend(2, '15:30', 'consumables', 7500, 'Ace Hardware', 'Хомуты');
    await take(1, '10:10', 'other', 100000, 'От владельца');
    await at(1, '12:30', () => addPayment(job(354), { kind: 'prepayment', method: 'card', amountFils: 50000 }));
    await spend(1, '17:10', 'parts', 32000, 'Sharjah Spares Market', 'Стойка', { method: 'card', orderId: job(354) });
    await at(1, '18:20', () => addPayment(job(352), { kind: 'prepayment', method: 'cash', amountFils: 10000 }));
    await at(0, '09:15', () => addPayment(job(351), { kind: 'payment', method: 'cash', amountFils: 26250 }));
    await spend(0, '09:40', 'consumables', 9000, 'ADNOC', 'Топливо');
    await spend(0, '10:05', 'utilities', 2400, 'Mai Dubai', 'Вода');
    await addPayment(job(352), { kind: 'payment', method: 'transfer', amountFils: 29900 });
  });
}

/** The book, and the payment just taken — by a tap on its row. */
async function open(page) {
  await page.locator('.screen[data-role="top"] .money-card').waitFor();
  await page.waitForTimeout(600);
  const row = page.locator('.screen[data-role="top"] .list-row', { hasText: '№352' }).first();
  await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await row.tap();
  await page.locator('[data-trail-pdf]:not([disabled])').waitFor();
}

/** The parts of every option. Figures — the demo's own, from the app's services; a row — the app's own (`entry-line`). */
async function tools() {
  const { db } = await import('/src/db/db.ts');
  const { loadLedger } = await import('/src/services/ledger.ts');
  const { mediaBlob } = await import('/src/services/media.ts');
  const book = await loadLedger();
  const order = (await db.orders.toArray()).find((o) => o.number === 352);
  const pays = (await db.payments.where('orderId').equals(order.id).toArray()).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  const pay = pays.at(-1);
  const items = await db.items.where('orderId').equals(order.id).toArray();
  const local = (at) => new Date(new Date(at).getTime() + 4 * 3600e3).toISOString();
  const S = (d, n = 20) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;display:block">${d}</svg>`;
  const P = {
    bank: '<path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3"/>',
    cash: '<path d="M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3"/><path d="M7 10a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z"/><path d="M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/>',
    card: '<path d="M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM3 10h18M7 15h.01M11 15h2"/>',
    man: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>',
    cal: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16"/>',
    car: '<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5"/>',
    path: '<path d="M7 7h10l-3-3M17 17H7l3 3"/>',
    cam: '<path d="M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2"/><path d="M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
    note: '<path d="M4 20h4L18.500 9.500a2.828 2.828 0 1 0-4-4L4 16zM13.500 6.500l4 4"/>',
    rcpt: '<path d="M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2z"/><path d="M9 8h6M9 12h6"/>',
    wa: '<path d="M3 21l1.650 -3.800a9 9 0 1 1 3.400 2.900z"/><path d="M9 10a.5 .5 0 0 0 1 0v-1a.5 .5 0 0 0 -1 0v1a5 5 0 0 0 5 5h1a.5 .5 0 0 0 0 -1h-1a.5 .5 0 0 0 0 1"/>',
    dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>', go: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>', ok: '<path d="m5 12 5 5L20 7"/>', down: '<path d="m6 9 6 6 6-6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
    tool: '<path d="M7 10h3v-3l-3.500-3.500a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z"/>',
    fuel: '<path d="M14 11h1a2 2 0 0 1 2 2v3a1.500 1.500 0 0 0 3 0v-7l-3-3M4 20V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v14M3 20h12M4 11h10"/>',
    part: '<path d="M12 3l8 4.500v9l-8 4.500-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500"/>',
    share: '<path d="M8 9H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1M12 14V3M9 6l3-3 3 3"/>',
  };
  const icon = (k, n) => S(P[k], n);
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const m = (fils, sign) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : sign ? '+' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const sheet = document.querySelector('.mantine-Modal-content');
  const body = sheet.querySelector('.mantine-Modal-body');
  const plate = document.querySelector('[data-entry-who] > :first-child').outerHTML;
  const { coverOf } = await import('/src/services/cover.ts');
  const { stockCarSrc } = await import('/src/ui/StockCar.tsx');
  const cover = await coverOf(order.vehicleId, order);
  const blob = cover && (await mediaBlob(cover));
  const pic = blob ? URL.createObjectURL(blob) : stockCarSrc('Lexus', 'RX 350');
  const time = local(pay.receivedAt).slice(11, 16);
  /** A row of the sheet, as the app's own in «Новая запись». */
  const row = (ic, name, sub = '', right = `<span class="v-go">${icon('go', 18)}</span>`, on) =>
    `<div class="entry-line"><span class="entry-ic" ${on ? 'data-on="true"' : ''}>${icon(ic)}</span><span class="entry-words"><span class="entry-name">${name}</span>${sub ? `<span class="entry-sub">${sub}</span>` : ''}</span>${right}</div>`;
  const big = (fils, size = 34) => `<span class="v-num v-green" style="font-size:${size}px;font-weight:700;line-height:1.1;letter-spacing:-.5px">${m(fils, 1)}</span>`;
  const foot = (word = 'Квитанция', ic = 'rcpt') => `<div class="v-row" style="gap:8px;margin-top:16px"><button class="v-main">${icon(ic)} ${word}</button><button class="v-round" aria-label="Ещё">${icon('dots')}</button></div>`;
  const put = (html, title) => {
    const next = make(`<div class="v">${html}</div>`);
    body.replaceChildren(next);
    if (title !== undefined) sheet.querySelector('.mantine-Modal-title').innerHTML = title;
    return next;
  };
  const cost = items.reduce((s, x) => s + (x.costPriceFils ?? 0) * (x.qty ?? 1), 0);
  const net = items.reduce((s, x) => s + x.unitPriceFils * (x.qty ?? 1), 0);
  window.V = { book, pays, pay, m, icon, make, sheet, body, plate, pic, time, row, big, foot, put, local, left: net - cost, total: pays.reduce((s, p) => s + p.amountFils, 0), today: book.entries.filter((e) => e.date === local(pay.receivedAt).slice(0, 10)).reverse() };
  const css = document.createElement('style');
  // (the sheet stands still: its own rise, caught half-way on a busy machine, left an empty picture)
  css.textContent = `.mantine-Modal-content{transform:none!important;opacity:1!important;transition:none!important;animation:none!important} .v{font-size:16px;line-height:1.3;color:var(--mantine-color-text);padding-bottom:4px} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.72em;opacity:.7;font-weight:600} .v button{border:0;font:inherit;color:inherit;background:none;padding:0}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums;white-space:nowrap} .v b{font-weight:650} .v .v-dim i,.v .entry-sub i{font-size:1em} .v-go{color:var(--app-label-3);display:grid;padding-right:4px}
    .v .v-main{height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;min-width:0} .v .v-soft{background:var(--app-fill);color:inherit}
    .v .v-round{width:52px;height:52px;border-radius:26px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap} .v .v-chip.v-ink{background:#1c1c1e;color:#fff}
    .v-green{color:#1e7b3a}.v-red{color:#c4271c}.v-orange{color:#b25e00} .v-box{background:#f2f2f7;border-radius:20px;padding:14px 16px} .v-line{border-top:.5px solid var(--app-hairline)} .v .entry-sub{font-size:14px} .v .entry-line .entry-act{height:44px;padding:0 20px;background:var(--app-fill);font-weight:600}
    .v-tick{width:24px;height:24px;border-radius:12px;background:#e2f6e8;color:#1e7b3a;display:grid;place-items:center;flex:0 0 auto} .v .entry-lines{margin-top:0}`;
  document.head.append(css);
}

module.exports = {
  n: 37,
  title: 'Лист «Оплата заказа»',
  page: 'Деньги · Учёт · касание по строке',
  route: '/money',
  screen: [390, 797],
  el: '.mantine-Modal-content',
  seed,
  open,
  tools,
  now: 'Сумма, дата, машина, блок «Куда ушли эти деньги», фото, четыре способа, заметка. «Квитанция» — у самого края, «Открыть заказ» и «Удалить» — ниже него.',
  cut: { y: 0, h: 797 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Он на весь экран «Деньги»: что нажимали внутри листа, отдельно не видно.',
      items: [{ what: 'Строка «Оплата заказа»', n: 9 }, { what: 'Money Tracker', n: 3 }, { what: 'Отчёт дня', n: 2 }, { what: 'Расход', n: 2 }],
    },
    logic: [
      { bad: '«Владельцу» стоит дважды. Верхняя готовит отчёт. Нижняя переписывает деньги: будто оплату забрал владелец.', fix: 'Нижнюю назвать «Забрал владелец».' },
      { bad: 'Деньги только что пришли, а четверть экрана говорит: ушло 0.00, осталось всё.', fix: 'Одна строка, пока ничего не ушло.' },
      { bad: '«Скачать PDF» и «Видео» есть и внутри «Владельцу». Всего пять кнопок про отправку, и не сказано, какая клиенту.', fix: 'Клиенту — одна, владельцу — одна.' },
      { bad: 'Машина и номер заказа вверху не нажимаются. «Открыть заказ» спрятан ниже края экрана.', fix: 'Касание по машине открывает заказ.' },
      { bad: 'Способ оплаты всегда раскрыт. Задели чип — деньги перешли в кассу или из неё.', fix: 'Показать один, менять отдельно.' },
    ],
    less: ['«Скачать PDF» и «Видео»: они уже внутри «Владельцу».', 'Три способа, которыми не платили.', 'Отдельную строку «Записано …», если день тот же: время встанет рядом с днём и останется неизменным, как вы просили (v1.115).'],
  },
  variants: [
    {
      name: 'Почти всё убрано', kind: 'look', fixes: [2, 3, 5],
      what: 'Сумма стоит в заголовке. Ниже машина и одна кнопка. Всё редкое — под «⋯».',
      plus: 'видно, закрыт ли заказ: «Оплачен полностью» или сколько клиент ещё должен.',
      cut: { y: 380, h: 417 },
      dom: () => {
        const { put, big, pay, plate, icon, foot, time } = V;
        V.head = `<span class="v" style="display:block;padding:0">${big(pay.amountFils, 30)}<span class="v-dim" style="display:block;margin-top:3px;letter-spacing:0">Перевод · сегодня, ${time}</span></span>`;
        V.car = `<div class="v-box v-row" style="min-height:64px"><span style="min-width:0;flex:1"><b style="display:block">Lexus RX 350</b><span class="v-row" style="gap:8px;margin-top:4px">${plate}<span class="v-dim">№352</span></span></span><span class="v-go">${icon('go', 18)}</span></div>
          <div class="v-row" style="gap:8px;margin:14px 2px 2px;font-weight:600"><span class="v-tick">${icon('ok', 16)}</span>Оплачен полностью</div>`;
        put(V.car + foot(), V.head);
      },
      steps: [{ say: '«⋯» — остальное, по словам', do: (page) => page.evaluate(() => {
        const { put, row } = V;
        put(`<div class="entry-lines">${row('note', 'Изменить', 'сумма, день, чем платили')}${row('path', 'Куда ушли деньги', 'пока ничего не ушло')}${row('cam', 'Фото', '', '')}${row('wa', 'Отчёт владельцу', '', '')}<div style="color:#d70015">${row('trash', '<span style="color:#d70015">Удалить</span>', '', '')}</div></div>`, V.head);
      }) }],
    },
    {
      name: 'Как в банке', kind: 'look', pick: true, fixes: [1, 2, 3, 4, 5],
      what: 'Сумма и спокойные строки, как в новой записи. Коснулись строки — она раскрылась на месте. Внизу одна кнопка.',
      plus: 'перевод спрашивает: «Пришёл на счёт?» Пока не нажали «Да», он помечен в «Учёте» — обещанное не спутать с пришедшим.',
      cut: { y: 272, h: 525 },
      dom: () => {
        const { put, big, pay, plate, row, time } = V;
        V.bank = (wayOpen) => put(`<div style="margin:-4px 0 8px">${big(pay.amountFils)}</div><div class="entry-lines">
          ${row('bank', 'Перевод', wayOpen ? '' : '<span class="v-orange" style="font-weight:600">пришёл на счёт?</span>', wayOpen ? `<span class="v-go" style="transform:rotate(-90deg)">${V.icon('go', 18)}</span>` : '<button class="entry-act">Да</button>', true)}
          ${wayOpen ? `<div style="border:0;padding:0 0 12px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><button class="v-chip" style="padding:0">Наличные</button><button class="v-chip" style="padding:0">Карта</button><button class="v-chip v-ink" style="padding:0">Перевод</button><button class="v-chip" style="grid-column:span 2">${V.icon('man', 18)} Забрал владелец</button></div>` : ''}
          ${row('cal', 'Сегодня', `записано в ${time}`)}
          ${row('car', '№352 · Lexus RX 350', `<span class="v-row" style="gap:8px;padding-top:2px">${plate} Fatima Hassan</span>`)}
          ${row('path', 'Куда ушли деньги', 'пока ничего не ушло')}</div>
          <div class="v-row" style="gap:8px;margin-top:12px"><button class="v-main">${V.icon('rcpt')} Квитанция</button><button class="v-round" aria-label="Фото">${V.icon('cam')}</button><button class="v-round" aria-label="Ещё">${V.icon('dots')}</button></div>`);
        V.bank(false);
      },
      steps: [{ say: 'Коснулись «Перевод» — способы тут же', do: (page) => page.evaluate(() => V.bank(true)) }],
    },
    {
      name: 'Сначала машина', kind: 'place', fixes: [2, 4],
      what: 'Вверху машина с фото: касание открывает заказ. Под ней все оплаты этого заказа, эта — выделена.',
      plus: 'видно весь счёт клиента: сколько стоило, что заплатил раньше, сколько осталось. Квитанция — сразу за обе оплаты.',
      against: '«куда эти деньги ушли» вы просили в листе любого прихода (v1.141). Здесь это под «⋯».',
      dom: () => {
        const { put, pays, m, icon, plate, pic, foot, total } = V;
        put(`<div class="v-box" style="padding:6px 16px">
            <div class="v-row v-sp" style="min-height:48px"><span>Заказ</span><b class="v-num">${m(total)}</b></div>
            ${[...pays].reverse().map((p, i) => `<div class="v-line v-row v-sp" style="min-height:58px;${i ? '' : 'margin:0 -16px;padding:0 16px;background:#e4e4ea'}"><span><b style="display:block;${i ? 'font-weight:400' : ''}">${i ? 'Вчера' : 'Сегодня'}</b><span class="v-dim">${i ? 'Наличные' : 'Перевод'}</span></span><span class="v-row"><b class="v-num v-green" style="font-size:${i ? 16 : 20}px">${m(p.amountFils, 1)}</b><span class="v-go" style="padding:0">${icon('go', 18)}</span></span></div>`).join('')}
            <div class="v-line v-row v-sp" style="min-height:50px"><b>Осталось</b><b class="v-num">${m(0)}</b></div></div>
          ${foot('Квитанция за обе')}`,
        `<span class="v v-row" style="gap:12px;padding:0"><img src="${pic}" alt="" style="width:88px;height:60px;border-radius:10px;object-fit:cover;flex-shrink:0"><span style="min-width:0"><span class="v-row" style="gap:4px;font-size:17px;font-weight:700;letter-spacing:0">Lexus RX 350 <span class="v-go">${icon('go', 18)}</span></span><span class="v-row" style="gap:8px;margin-top:5px;font-weight:400">${plate}<span class="v-dim">№352</span></span></span></span>`);
      },
    },
    {
      name: 'Панель у пальца', kind: 'place', fixes: [3, 4, 5],
      what: 'Все дела — одним рядом внизу, как под снимком в «Фото». Выше только то, что читают: сумма, чем платили, машина.',
      plus: 'сняли экран перевода — приложение сверит сумму с записью. Сейчас оно читает такой снимок только в чате клиента.',
      against: '«куда эти деньги ушли» вы просили в листе любого прихода (v1.141). Здесь это за кнопкой «Отчёт».',
      cut: { y: 330, h: 467 },
      dom: () => {
        const { put, big, pay, plate, icon, time } = V;
        V.bar = (shot) => put(`<div style="margin:-4px 0 4px">${big(pay.amountFils)}</div><div class="v-dim" style="font-size:15px">Перевод · сегодня, ${time}</div>
          <div class="v-row" style="gap:8px;margin:10px 0 16px">${plate}<span style="font-size:15px">№352 · Lexus RX 350</span></div>
          <div class="v-box v-row" style="gap:14px;min-height:96px">${shot ? `<span style="width:58px;height:84px;border-radius:9px;background:#fff;border:1px solid #d8d8dc;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;flex-shrink:0"><span class="v-tick" style="width:20px;height:20px">${icon('ok', 13)}</span><b style="font-size:11px">299.00</b><span style="width:34px;height:3px;border-radius:2px;background:#d1d1d6"></span><span style="width:24px;height:3px;border-radius:2px;background:#d1d1d6"></span></span><span><b class="v-row" style="gap:6px"><span class="v-green">${icon('ok', 18)}</span>Сумма сходится</b><span class="v-dim" style="display:block;margin-top:3px">на снимке 299.00</span></span>` : `<span class="entry-ic" style="background:#fff;width:52px;height:52px">${icon('cam', 24)}</span><span><b>Снимок перевода</b><span class="v-dim" style="display:block;margin-top:2px">проверю сумму</span></span>`}</div>
          <div class="v-row" style="gap:0;margin:16px -8px 0;padding-top:6px;border-top:.5px solid var(--app-hairline)">${[['rcpt', 'Квитанция'], ['car', 'Заказ'], ['note', 'Изменить'], ['wa', 'Отчёт'], ['trash', 'Удалить']].map(([ic, w], i) => `<button style="flex:1;min-height:60px;display:grid;justify-items:center;align-content:center;gap:5px;font-size:12.5px;font-weight:600;${i === 4 ? 'color:#d70015' : ''}">${icon(ic, 24)}${w}</button>`).join('')}</div>`);
        V.bar(false);
      },
      steps: [{ say: 'Сняли экран банка — сумма проверена', do: (page) => page.evaluate(() => V.bar(true)) }],
    },
    {
      name: 'Клиенту и владельцу', kind: 'look', fixes: [1, 2, 3],
      what: 'Вместо пяти кнопок две карточки: что клиенту и что владельцу. Сумма, день и способ — одной строкой, правка под карандашом.',
      plus: 'карточка помнит, что ушло и когда. Появились новые траты — сама предложит свежий отчёт. Отправляете вы.',
      cut: { y: 330, h: 467 },
      dom: () => {
        const { put, big, pay, icon, m, time } = V;
        V.two = (later) => {
          const card = (ic, who, sub, act, ink) => `<div class="v-box v-row" style="margin-top:10px;min-height:84px;gap:12px"><span class="entry-ic" style="background:#fff">${icon(ic)}</span><span style="flex:1;min-width:0"><b style="display:block;font-size:17px">${who}</b><span class="v-dim">${sub}</span></span><button class="v-chip ${ink ? 'v-ink' : ''}" style="${ink ? '' : 'background:#e4e4ea'}">${act}</button></div>`;
          const sent = `<span class="v-green" style="font-weight:600">ушла сегодня, ${time}</span>`;
          put(`<div class="v-row v-sp" style="margin:-4px 0 6px"><span>${big(pay.amountFils)}<span class="v-dim" style="display:block;margin-top:4px;font-size:15px">Перевод · ${later ? 'вчера' : 'сегодня'}, ${time}</span></span><button class="v-round" aria-label="Изменить">${icon('note')}</button></div>
            <div class="v-dim" style="font-size:15px;margin-bottom:16px">№352 · Lexus RX 350 · Fatima Hassan</div>
            ${card('man', 'Клиенту', later ? sent.replace('сегодня', 'вчера') : 'квитанция', later ? 'Ещё раз' : 'Отправить', !later)}
            ${card('wa', 'Владельцу', later ? `ещё ушло <b class="v-num" style="color:var(--mantine-color-text)">${m(9000)}</b>` : 'трат ещё не было', later ? 'Новый отчёт' : 'Отчёт', later)}`);
        };
        V.two(false);
      },
      steps: [{ say: 'Назавтра: видно, что ушло и чего не хватает', do: (page) => page.evaluate(() => V.two(true)) }],
    },
    {
      name: 'Листать операции', kind: 'act', fixes: [2, 5],
      what: 'Провели по листу вбок — следующая операция дня. Закрывать, искать строку и открывать снова не нужно.',
      plus: 'главная кнопка сама меняется: у оплаты «Квитанция», у расхода без чека «Снять чек». Точками видно, сколько ещё без чека.',
      cut: { y: 400, h: 397 },
      dom: () => {
        const { put, icon, m, plate, today, time } = V;
        V.flip = (n) => {
          const e = today[n];
          const isIn = e.kind === 'in';
          const dots = today.map((x, i) => `<b style="width:${i === n ? 20 : 8}px;height:8px;border-radius:4px;background:${i === n ? '#1c1c1e' : x.kind === 'out' ? '#f0a04b' : '#c7c7cc'}"></b>`).join('');
          put(`<div style="min-height:128px"><div class="v-num ${isIn ? 'v-green' : ''}" style="font-size:34px;font-weight:700;line-height:1.1;margin:-4px 0 6px">${m(isIn ? e.amountFils : -e.amountFils, 1)}</div><div class="v-dim" style="font-size:15px">${isIn ? `Перевод · сегодня, ${time}` : 'Карта · сегодня'}</div>
            <div class="v-row" style="gap:8px;margin-top:10px;min-height:44px">${isIn ? `${plate}<span>№352 · Lexus RX 350</span>` : `<span class="entry-ic">${icon('tool')}</span><span><b style="display:block">${e.note.split(' · ')[1]}</b><span class="v-dim">${e.vendor}</span></span>`}</div>
            ${isIn ? `<div class="v-row v-sp" style="min-height:44px;font-size:15px"><span>Куда ушли деньги</span><span class="v-row" style="gap:4px"><span class="v-dim" style="font-size:15px">пока никуда</span><span class="v-go" style="padding:0">${icon('go', 18)}</span></span></div>` : '<div class="v-orange v-row" style="font-weight:600;min-height:44px;font-size:15px">Чека нет</div>'}</div>
            <div class="v-row" style="justify-content:center;gap:6px;margin:14px 0 2px">${dots}</div>
            <div class="v-row" style="gap:8px;margin-top:14px"><button class="v-round" aria-label="Раньше" style="${n ? '' : 'opacity:.35'}">${icon('back')}</button><button class="v-main">${icon(isIn ? 'rcpt' : 'cam')} ${isIn ? 'Квитанция' : 'Снять чек'}</button><button class="v-round" aria-label="Дальше">${icon('go')}</button></div>`, isIn ? 'Оплата заказа' : 'Инструмент');
        };
        V.flip(0);
      },
      steps: [{ say: 'Провели влево — следующая, без чека', do: (page) => page.evaluate(() => V.flip(V.today.findIndex((e) => e.kind === 'out' && /·/.test(e.note ?? '')))) }],
    },
    {
      name: 'Раскрыть в списке', kind: 'act', fixes: [2, 4, 5],
      what: 'Листа нет. Строка раскрывается прямо в «Учёте», остальные стоят рядом. Ещё касание — закрылась.',
      plus: 'под оплатой видно, сколько с этой машины остаётся мастерской после деталей, без VAT.',
      cut: { y: 180, h: 420 },
      dom: () => {
        document.querySelectorAll('.mantine-Modal-root').forEach((x) => { x.style.display = 'none'; });
        const scr = document.querySelector('.screen[data-role="top"]');
        V.line = [...scr.querySelectorAll('.list-row')].find((x) => x.textContent.includes('№352'));
        const box = scr.querySelector('.screen-scroll');
        box.scrollTop += V.line.getBoundingClientRect().top - 262;
      },
      steps: [{ say: 'Коснулись оплаты — всё здесь же', do: (page) => page.evaluate(() => {
        const { line, make, icon, m, left } = V;
        line.style.borderBottom = '0';
        line.after(make(`<div class="v" style="padding:2px 16px 16px;background:var(--app-card);border-bottom:.5px solid var(--app-hairline)">
          <div class="v-row v-sp" style="min-height:40px;font-size:15px"><span class="v-dim" style="font-size:15px">После деталей</span><b class="v-num" style="font-size:17px">${m(left)}</b></div>
          <div class="v-row v-sp" style="min-height:40px;font-size:15px"><span class="v-dim" style="font-size:15px">Оплата</span><b>полностью</b></div>
          <div class="v-row v-sp" style="min-height:44px;font-size:15px;margin-bottom:10px"><span class="v-dim" style="font-size:15px">Куда ушли деньги</span><span class="v-row" style="gap:4px"><b>пока никуда</b><span class="v-go" style="padding:0">${icon('go', 18)}</span></span></div>
          <div class="v-row" style="gap:8px"><button class="v-main" style="height:48px;font-size:16px">${icon('rcpt')} Квитанция</button><button class="v-round" style="width:48px;height:48px" aria-label="Заказ">${icon('car')}</button><button class="v-round" style="width:48px;height:48px" aria-label="Изменить">${icon('note')}</button><button class="v-round" style="width:48px;height:48px" aria-label="Ещё">${icon('dots')}</button></div></div>`));
      }) }],
    },
    {
      name: 'Квитанция и есть лист', kind: 'look', fixes: [1, 3, 5],
      what: 'Сразу видна бумага, которую получит клиент. Править день и способ — касанием прямо на ней. Самый смелый.',
      plus: 'квитанция уходит в чат клиента отсюда, через «Проверить и отправить». Сейчас её пересылают вручную.',
      against: '«куда эти деньги ушли» вы просили в листе любого прихода (v1.141). Здесь это под «⋯».',
      dom: () => {
        const { put, pay, icon, sheet, local } = V;
        sheet.style.background = '#e9e9ee';
        const d = local(pay.receivedAt);
        const pen = `<span style="color:#8e8e93;display:inline-block;vertical-align:-2px;margin-left:6px">${icon('note', 15)}</span>`;
        const ln = (a, b, edit) => `<div class="v-row v-sp" style="min-height:46px;border-top:.5px solid #d8d8dc"><span class="v-dim">${a}</span><span style="font-size:15px;font-weight:600;text-align:right">${b}${edit ? pen : ''}</span></div>`;
        put(`<div style="background:#fff;border-radius:6px;padding:20px 18px 10px;box-shadow:0 1px 4px rgba(0,0,0,.1)">
            <div class="v-row v-sp" style="font-size:13px;font-weight:700;letter-spacing:.3px;background:#ececef;padding:8px 10px;border-radius:3px"><span>PAYMENT RECEIPT</span><span dir="rtl" style="font-size:14px">إيصال استلام دفعة</span></div>
            <div class="v-num" style="font-size:36px;font-weight:700;text-align:center;margin:20px 0 4px">AED 299.00</div><div class="v-dim" style="text-align:center;margin-bottom:18px">Two Hundred Ninety Nine Dirhams</div>
            ${ln('Receipt No.', pay.receiptNumber)}${ln('Date', `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`, 1)}${ln('Method', 'Bank transfer', 1)}${ln('From', 'Fatima Hassan')}${ln('For', 'Job 352 · Lexus RX 350')}</div>
          <div class="v-row" style="gap:8px;margin-top:16px"><button class="v-main">${icon('wa')} Клиенту</button><button class="v-round" aria-label="Поделиться" style="background:#fff">${icon('share')}</button><button class="v-round" aria-label="Ещё" style="background:#fff">${icon('dots')}</button></div>`, 'Оплата заказа');
        sheet.querySelector('.mantine-Modal-header').style.background = '#e9e9ee';
      },
    },
    {
      name: 'Смотреть или править', kind: 'act', fixes: [1, 5],
      what: 'Лист только показывает: случайно ничего не изменить. «Изменить» открывает все поля разом, «Сохранить» — одно на всё.',
      plus: 'до сохранения видно, что станет с кассой. И одно «Отменить» на все правки сразу.',
      cut: { y: 270, h: 527 },
      dom: () => {
        const { put, big, pay, icon, plate, time } = V;
        const ln = (a, b) => `<div class="v-row v-sp v-line" style="min-height:50px"><span class="v-dim" style="font-size:15px">${a}</span><span class="v-row" style="gap:8px;font-weight:600">${b}</span></div>`;
        put(`<div style="margin:-4px 0 14px">${big(pay.amountFils)}</div>${ln('Чем платили', 'Перевод')}${ln('День', `Сегодня, ${time}`)}${ln('Машина', `${plate} №352 <span class="v-go">${icon('go', 18)}</span>`)}${ln('Ушло из этих денег', 'ничего')}
          <div class="v-row" style="gap:8px;margin-top:14px"><button class="v-main v-soft">${icon('note')} Изменить</button><button class="v-main">${icon('rcpt')} Квитанция</button></div>`);
      },
      steps: [{ say: '«Изменить»: выбрали «Наличные» — касса вырастет', do: (page) => page.evaluate(() => {
        const { put, icon, m, book, pay } = V;
        put(`<div class="v-row" style="gap:8px;margin-bottom:14px"><span class="v-box v-num" style="flex:1;height:56px;padding:0 16px;display:flex;align-items:center;font-size:24px;font-weight:700">${m(pay.amountFils)}</span><button class="v-chip" style="height:56px;border-radius:20px">${icon('cal', 18)} Сегодня</button></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${[['cash', 'Наличные'], ['card', 'Карта'], ['bank', 'Перевод'], ['man', 'Забрал владелец']].map(([ic, w], i) => `<button class="v-chip ${i ? '' : 'v-ink'}" style="height:48px;border-radius:24px;padding:0 8px">${icon(ic, 18)} ${w}</button>`).join('')}</div>
          <div class="v-box v-row v-sp" style="margin-top:14px;min-height:60px"><span>В кассе станет<span class="v-dim" style="display:block">сейчас ${m(book.cash)}</span></span><b class="v-num v-green" style="font-size:20px">${m(book.cash + pay.amountFils)}</b></div>
          <div class="v-row" style="gap:8px;margin-top:16px"><button class="v-main v-soft">Не менять</button><button class="v-main">${icon('ok')} Сохранить</button></div>`, 'Изменить оплату');
      }) }],
    },
    {
      name: 'Путь денег', kind: 'look', fixes: [2, 3],
      what: 'Оплата нарисована дорогой: кто заплатил, что потрачено после, сколько осталось. Читается сверху вниз.',
      plus: 'каждая трата с остатком после неё и снимком чека. Сейчас это только в PDF и видео. Касание по трате открывает её.',
      cut: { y: 368, h: 429 },
      dom: () => {
        const { put, icon, m, pay, time } = V;
        V.road = (later) => {
          const dot = (ic, name, sub, right, last, ink) => `<div class="v-row" style="align-items:flex-start;gap:12px"><span style="display:grid;justify-items:center;align-self:stretch;grid-template-rows:auto 1fr"><span class="entry-ic" style="${ink ? 'background:#1c1c1e;color:#fff' : 'background:#ececef'}">${icon(ic)}</span>${last ? '' : '<span style="width:2px;min-height:18px;height:100%;background:#d1d1d6"></span>'}</span>
            <span style="flex:1;min-width:0;padding:1px 0 ${last ? 0 : 16}px"><span class="v-row v-sp" style="align-items:flex-start"><span><b style="display:block">${name}</b><span class="v-dim">${sub}</span></span><span style="text-align:right">${right}</span></span></span></div>`;
          const slip = '<span style="display:inline-grid;gap:2px;width:18px;height:22px;padding:4px 3px;background:#fff;border:1px solid #c7c7cc;border-radius:3px;flex-shrink:0"><span style="height:1.500px;background:#8e8e93"></span><span style="height:1.500px;background:#8e8e93"></span><span style="height:1.500px;background:#8e8e93;width:60%"></span></span>';
          const sum = (f, left) => `<b class="v-num" style="font-size:17px">${m(f, 1)}</b>${left === undefined ? '' : `<span class="v-dim v-num" style="display:block">${m(left)}</span>`}`;
          const steps = later ? [['part', `Фильтр масла`, `<span class="v-row" style="gap:6px;margin-top:3px">${slip}Sharjah Spares</span>`, -12000], ['fuel', 'Топливо', `<span class="v-row" style="gap:6px;margin-top:3px">${slip}ADNOC</span>`, -9000]] : [];
          let left = pay.amountFils;
          put(`${dot('man', 'Fatima Hassan', `оплатила ${later ? 'вчера' : 'сегодня'}, ${time}`, `<b class="v-num v-green" style="font-size:${later ? 19 : 24}px">${m(pay.amountFils, 1)}</b>`)}
            ${steps.map(([ic, a, b, f]) => { left += f; return dot(ic, a, b, sum(f, left)); }).join('')}
            ${dot('bank', 'Осталось', later ? 'считая от этой оплаты' : 'пока ничего не ушло', `<b class="v-num" style="font-size:24px">${m(left)}</b>`, true, true)}
            <div class="v-row" style="gap:8px;margin-top:22px"><button class="v-main">${icon('wa')} Отчёт владельцу</button><button class="v-round" aria-label="Квитанция">${icon('rcpt')}</button><button class="v-round" aria-label="Ещё">${icon('dots')}</button></div>`);
        };
        V.road(false);
      },
      steps: [{ say: 'Назавтра: что купили и сколько осталось', do: (page) => page.evaluate(() => V.road(true)) }],
    },
  ],
};
