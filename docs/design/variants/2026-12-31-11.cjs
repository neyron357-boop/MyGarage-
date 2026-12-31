/*
 * «10 вариантов» · замечание №11 (31/12/2026): плитки «В кассе» и «Карта» в листе «Отчёт дня». Владелец: «лишнее, громко».
 * Соседнее место того же листа — №12 (низ: проверка, файлы, отправка); варианты двух файлов складываются в любой паре.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-11.cjs · данные — демо и придуманные.
 */

/** A day as busy as a real one, and a week before it: through the app's services. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { addExpense, addPayment, paySalary } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    const today = dubaiDate();
    const cat = async (c) => (await db.expenseCategories.where('code').equals(c).first()).id;
    const out = async (ago, code, amountFils, vendor, method) =>
      addExpense({ date: shiftDay(today, -ago), categoryId: await cat(code), amountFils, vatFils: 0, vendor, method, overLimitComment: 'demo' });
    const came = (ago, amountFils) => addIncome({ date: shiftDay(today, -ago), category: 'other', amountFils, method: 'cash', note: 'Demo' });
    await came(6, 90000);
    await out(6, 'consumables', 9500, 'Demo Supplies', 'cash');
    await out(5, 'consumables', 6000, 'Demo Supplies', 'card');
    await came(3, 60000);
    await out(3, 'tools', 24000, 'Ace Hardware', 'cash');
    await out(2, 'utilities', 35000, 'Demo Water', 'cash');
    await out(2, 'consumables', 4500, 'Demo Supplies', 'card');
    await came(1, 40000);
    await out(1, 'consumables', 24457, 'Demo Supplies', 'cash');
    const job = (await db.orders.toArray()).find((o) => o.number === 357);
    await addPayment(job.id, { amountFils: 145000, method: 'cash' });
    await out(0, 'tools', 8500, 'Ace Hardware', 'card');
    const men = (await db.employees.toArray()).sort((a, b) => a.name.localeCompare(b.name));
    await paySalary({ employeeId: men[0].id, month: today.slice(0, 7), kind: 'advance', amountFils: 30000, method: 'cash' });
    await paySalary({ employeeId: men[1].id, month: today.slice(0, 7), kind: 'advance', amountFils: 40000, method: 'cash' });
    await saveWaAuto('boss', { to: { chat: '971500000009@c.us', name: 'Garage Owner' }, on: false });
  });
}

/** The garage's WhatsApp played in the page (nothing goes out), the sheet opened. */
async function open(page) {
  await page.evaluate(async () => {
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    setWaTransport(async (p) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '2.3000', error: '', chats: 1, unread: 0, later: true, turns: true };
      return { chats: [], messages: [], items: [], total: 0, unread: 0, more: false };
    });
    await refreshWa();
  });
  await page.locator('[data-day-report-open]').first().click();
  await page.locator('[data-day-checks]').waitFor();
  await page.waitForTimeout(1500);
}

/** The words, icons and figures every option takes: the figures — the app's own, of the day on the screen. */
async function tools() {
  const { loadDay } = await import('/src/services/dayReport.ts');
  const { loadLedger } = await import('/src/services/ledger.ts');
  const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
  const today = dubaiDate();
  const d = await loadDay(today);
  const { cash, money } = d.r;
  const sum = (fils) => (Math.abs(fils) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
  const plain = (fils) => `${fils < 0 ? '− ' : ''}${sum(fils)}`;
  const big = (fils) => plain(fils).replace(/(\.\d\d)$/, '<i>$1</i>');
  const S = (paths, size = 20, w = 2) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" style="flex:none;display:block">${paths.split('|').map((p) => `<path d="${p}"/>`).join('')}</svg>`;
  const P = {
    go: 'M9 6l6 6l-6 6', down: 'M6 9l6 6l6 -6', up: 'M6 15l6 -6l6 6', ok: 'M5 12l5 5l10 -10', plus: 'M12 5l0 14|M5 12l14 0', minus: 'M5 12l14 0',
    pencil: 'M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4|M13.5 6.5l4 4',
    coins: 'M9 14c0 1.657 2.686 3 6 3s6 -1.343 6 -3s-2.686 -3 -6 -3s-6 1.343 -6 3|M9 14v4c0 1.656 2.686 3 6 3s6 -1.344 6 -3v-4|M3 6c0 1.072 1.144 2.062 3 2.598s4.144 .536 6 0c1.856 -.536 3 -1.526 3 -2.598c0 -1.072 -1.144 -2.062 -3 -2.598s-4.144 -.536 -6 0c-1.856 .536 -3 1.526 -3 2.598|M3 6v10c0 .888 .772 1.45 2 2|M3 11c0 .888 .772 1.45 2 2',
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html.trim();
    return t.firstElementChild;
  };
  const sheet = document.querySelector('.mantine-Modal-content');
  const stack = document.querySelector('[data-day-report]');
  const tiles = stack.querySelector('[data-day-figures]');
  // The day as it went (the hours are drawn: the demo was typed in one minute).
  const moves = [
    { t: '12:40', what: '№357 Toyota Hilux', fils: 145000 },
    { t: '17:15', what: 'Аванс · Механик 1', fils: -30000 },
    { t: '17:20', what: 'Аванс · Механик 2', fils: -40000 },
  ];
  const book = (await loadLedger()).entries;
  const days = [];
  for (let k = 6; k >= 0; k--) {
    const day = shiftDay(today, -k);
    const x = (await loadDay(day)).r;
    days.push({ day, end: x.cash.end, start: x.cash.start, inFils: x.cash.inFils, outFils: x.cash.outFils, card: x.money.out.card - x.money.in.card });
  }
  window.V = { d, cash, money, sum, plain, big, S, P, make, sheet, stack, tiles, moves, days, book, today, pill: stack.firstElementChild, field: stack.querySelector('.mantine-Textarea-root'), text: stack.querySelector('[data-day-text]'), header: sheet.querySelector('.mantine-Modal-header') };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text);font-variant-numeric:tabular-nums} .v *{box-sizing:border-box} .v button{border:0;background:none;font:inherit;color:inherit;padding:0;text-align:left} .v p{margin:0}
    .v i{font-style:normal;font-size:.68em;color:var(--app-label-2)} .v .dim{color:var(--app-label-2);font-weight:400;font-size:14px} .v b{font-weight:600}
    .v-card{background:var(--app-card);border-radius:16px;overflow:hidden} .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between}
    .v .v-line{display:flex;align-items:center;gap:10px;width:100%;min-height:54px;padding:8px 14px} .v-line + .v-line,.v .v-sep{border-top:.5px solid var(--app-hairline)}
    .v .v-pill{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;display:inline-flex;align-items:center;gap:7px;white-space:nowrap;flex:none}
    .v .v-main{height:48px;border-radius:24px;background:#1c1c1e;color:#fff;font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center;gap:8px;width:100%}
    .v-num{font-size:26px;font-weight:700;line-height:1.15;letter-spacing:-.01em} .v .warn{color:#b25e00;font-weight:600;font-size:14px} .v .grey{color:var(--app-label-3)} .v .right{margin-left:auto}`;
  document.head.append(css);
}

module.exports = {
  n: 11,
  title: 'Плитки «Отчёта дня»',
  page: 'Деньги · Учёт · лист «Отчёт дня»',
  feel: ['лишнее', 'громко'],
  route: '/money',
  el: '[data-day-figures]',
  now: 'Две плитки одного вида: сколько осталось в кассе и сколько ушло с карты. Пять чисел, красная сумма, цветные значки. Ниже сообщение говорит то же самое.',
  seed,
  open,
  tools,
  wait: 900,
  cut: { y: 12, h: 824 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало.',
      items: [
        { what: 'Все касания в «Деньгах»', n: 4 },
        { what: 'Из них «Закрыть»', n: 2 },
        { what: 'Плитки кассы и карты', n: 0 },
      ],
    },
    logic: [
      { bad: 'Касса и карта сказаны дважды подряд: в плитках и в первых строках сообщения под ними.', fix: 'Сказать один раз. Или дать в плитках то, чего нет в сообщении.' },
      { bad: 'Плитки одинаковы на вид, а смысл разный. В кассе это остаток, на карте — что ушло. И обычный расход горит красным, как беда.', fix: 'Назвать словом: «осталось» и «ушло». Красное оставить недостаче.' },
      { bad: 'Если по карте и пришло, и ушло, крупно стоит только приход. Общего итога дня в плитках нет.', fix: 'Показать пришло и ушло вместе, одним рядом.' },
      { bad: 'Единственное дело здесь, «ещё не пересчитано», написано мелко и серым. Касание по плитке ничего не делает.', fix: 'Сделать его заметным и нажимаемым.' },
    ],
    less: ['Цветные значки кассы и карты.', 'Красный и зелёный у обычных сумм.', '«Утром», «пришло», «ушло» под суммой: нужны, только когда спросили.', 'Пустую половину ряда, когда в дне одна касса.'],
  },
  variants: [
    {
      name: 'Без плиток', kind: 'place', fixes: [1],
      what: 'Плиток нет. Остаётся сообщение, а в нём и есть все числа. Карандаш открывает правку.',
      plus: 'сообщение видно так, как его получит владелец: жирным, без звёздочек, целиком и без второй прокрутки.',
      dom: () => {
        const { tiles, field, text, make, S, P } = V;
        tiles.remove();
        const lines = text.value.trim().split('\n');
        const html = lines.map((l) => (l ? `<p style="${/^[📊💵💳]/u.test(l) ? 'font-size:17px;line-height:1.45' : ''}">${l.replace(/\*(.+?)\*/g, '<b style="font-weight:700">$1</b>')}</p>` : '<p style="height:9px"></p>')).join('');
        field.replaceWith(make(`<div class="v v-card" style="padding:14px 14px 16px;position:relative"><button aria-label="Изменить" style="position:absolute;right:4px;top:2px;width:44px;height:44px;display:grid;place-items:center;color:var(--app-label-2)">${S(P.pencil)}</button><div style="font-size:16px;line-height:1.36;padding-right:0">${html}</div></div>`));
      },
    },
    {
      name: 'Сумма в шапке', kind: 'place', fixes: [2],
      cut: { y: 0, h: 400 },
      what: 'Касса стоит в заголовке листа вместо слов «Отчёт дня», день рядом. Плиток нет, карта остаётся в сообщении.',
      plus: 'сумма едет с вами: листаете к отправке, а касса на виду. Рядом, на сколько она выросла с утра.',
      say: 'Открыли отчёт',
      dom: () => {
        const { tiles, pill, header, make, cash, big, plain, S, P } = V;
        tiles.remove(); pill.remove();
        header.querySelector('h2').replaceWith(make(`<div class="v" style="flex:1;min-width:0;padding:2px 0 4px"><div class="v-num">${big(cash.end)}</div><div class="v-row" style="gap:6px;margin-top:1px;white-space:nowrap"><span class="dim">осталось</span><span class="dim">·</span><span class="dim">+ ${plain(cash.end - cash.start)} с утра</span><button class="v-row" style="gap:2px;font-weight:600;font-size:15px;padding:0 4px;height:28px">Сегодня ${S(P.down, 16)}</button></div></div>`));
      },
      steps: [{ say: 'Пролистали вниз — касса осталась на виду', do: async (page) => {
        await page.evaluate(async () => { V.sheet.scrollTo(0, 330); await new Promise((r) => setTimeout(r, 300)); });
      } }],
    },
    {
      name: 'Табличкой', kind: 'look', fixes: [2, 3],
      what: 'Одна белая карточка вместо двух: сверху утро, внизу остаток. Числа столбиком, сходятся на глаз. Без цвета.',
      plus: 'колонка «Всего»: сколько пришло и ушло за день всеми способами вместе.',
      dom: () => {
        const { tiles, make, cash, money, sum, plain } = V;
        const cardIn = money.in.card, cardOut = money.out.card;
        const cell = (v, st = '') => `<span style="text-align:right;white-space:nowrap;${st}">${v}</span>`;
        const none = '<span class="grey" style="text-align:right">—</span>';
        const row = (name, a, b, c, st = '') => `<div style="display:grid;grid-template-columns:72px 82px 72px 80px;align-items:center;min-height:36px;font-size:15px;${st}"><span class="dim" style="font-size:15px">${name}</span>${a}${b}${c}</div>`;
        const head = 'font-size:13px;color:var(--app-label-2)';
        tiles.replaceWith(make(`<div class="v v-card" style="padding:8px 14px 6px">${row('', cell('Касса', head), cell('Карта', head), cell('Всего', head), 'min-height:28px')}
          ${row('Утром', cell(plain(cash.start)), none, none)}${row('Пришло', cell(sum(cash.inFils)), cardIn ? cell(sum(cardIn)) : none, cell(sum(money.inFils)))}${row('Ушло', cell(`− ${sum(cash.outFils)}`), cell(`− ${sum(cardOut)}`), cell(`− ${sum(money.outFils)}`))}
          <div class="v-sep"></div>${row('<b style="color:var(--mantine-color-text);font-size:15px">Осталось</b>', cell(`<b style="font-size:16px;font-weight:700">${plain(cash.end)}</b>`), none, none, 'min-height:46px')}</div>`));
      },
    },
    {
      name: 'День линией', kind: 'look', fixes: [1, 2],
      what: 'Касса нарисована ступеньками: где поднялась и где упала. Под линией одна операция словами. Самый смелый вариант.',
      plus: 'коснулись ступеньки, и видно, что это было: время, машина, сумма. Коснулись строки — открылась операция.',
      dom: () => {
        const { tiles, make, cash, moves, big, sum, S, P } = V;
        const W = 306, H = 92, from = 9, to = 20;
        const x = (t) => { const [h, m] = t.split(':').map(Number); return ((h + m / 60 - from) / (to - from)) * W; };
        const top = Math.max(cash.start, cash.start + 145000);
        const y = (f) => H - 6 - (f / top) * (H - 20);
        let now = cash.start, path = `M0 ${y(now)}`;
        const dots = [];
        for (const k of moves) { path += ` H${x(k.t)}`; now += k.fils; path += ` V${y(now)}`; dots.push([x(k.t), y(now), k]); }
        path += ` H${W}`;
        const on = dots[0];
        tiles.replaceWith(make(`<div class="v v-card" style="padding:12px 14px 0"><div class="v-row v-sp" style="align-items:flex-end"><div><div class="dim">Осталось в кассе</div><div class="v-num" style="margin-top:2px">${big(cash.end)}</div></div><div class="dim" style="text-align:right">с карты ушло<br><b style="color:var(--mantine-color-text);font-size:16px">${sum(V.money.out.card)}</b></div></div>
          <svg width="${W}" height="${H + 20}" viewBox="0 0 ${W} ${H + 20}" style="display:block;margin-top:8px;overflow:visible"><path d="${path} V${H} H0 Z" fill="rgba(118,118,128,.12)"/><path d="${path}" fill="none" stroke="#1c1c1e" stroke-width="2.5" stroke-linejoin="round"/><path d="M${on[0]} ${H} V${on[1]}" stroke="#1c1c1e" stroke-width="1" stroke-dasharray="2 3"/>
            <circle cx="${on[0]}" cy="${on[1]}" r="7" fill="#1c1c1e" stroke="#fff" stroke-width="2.5"/><g fill="#8a8a8e" font-size="12" font-family="inherit"><text x="0" y="${H + 15}">09:00</text><text x="${W / 2}" y="${H + 15}" text-anchor="middle">14:30</text><text x="${W}" y="${H + 15}" text-anchor="end">20:00</text></g></svg>
          <button class="v-line v-sep" style="padding:8px 0;margin-top:8px;font-size:15px;gap:8px;white-space:nowrap"><span class="dim">${on[2].t}</span><b>${on[2].what}</b><b class="right">+ ${sum(on[2].fils)}</b><span class="grey">${S(P.go, 18)}</span></button></div>`));
      },
    },
    {
      name: 'Те же, но тише', kind: 'look', fixes: [2, 4],
      what: 'Плитки остаются на своих местах. Ушли значки, красный цвет и три мелкие строки. Подпись говорит, что это: осталось или ушло.',
      plus: '«обычно»: сколько уходит с карты в средний день недели. Необычный день видно сразу.',
      dom: () => {
        const { tiles, make, cash, money, big, sum, days, S, P } = V;
        const usual = Math.round(days.slice(0, 6).reduce((s, d) => s + d.card, 0) / 6 / 100) * 100;
        const tile = (name, v, sub, extra = '') => `<div class="v-card" style="padding:12px 14px 12px"><div class="dim" style="font-size:15px">${name}</div><div style="font-size:23px;font-weight:700;margin:2px 0 4px">${v}</div><div class="dim">${sub}</div>${extra}</div>`;
        tiles.replaceWith(make(`<div class="v" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${tile('Осталось в кассе', big(cash.end), `+ ${sum(cash.end - cash.start)} с утра`)}${tile('Ушло с карты', big(money.out.card), `обычно ${sum(usual)}`)}<button class="v-pill" style="grid-column:1/-1;justify-content:center;background:var(--app-card)">${S(P.coins)} Пересчитать кассу</button></div>`));
      },
    },
    {
      name: 'Две строки', kind: 'act', pick: true, fixes: [2, 4],
      cut: { y: 60, h: 400 },
      what: 'Вместо плиток две строки, как в «Настройках» iPhone: слово слева, сумма справа. Подробности появляются только по касанию.',
      plus: 'строка раскрывается в операции, из которых сложилась сумма. Ошибку исправляете тут же, не закрывая отчёт.',
      say: 'Открыли отчёт',
      dom: () => {
        const { tiles, make, cash, money, plain, sum, S, P } = V;
        tiles.replaceWith(make(`<div class="v v-card" data-v="rows"><button class="v-line" data-v="cash"><span><b>Осталось в кассе</b><br><span class="warn">не пересчитано</span></span><b class="right" style="font-size:20px;font-weight:700">${plain(cash.end)}</b><span class="grey">${S(P.down, 18)}</span></button><button class="v-line"><b>Ушло с карты</b><b class="right" style="font-size:17px">${sum(money.out.card)}</b><span class="grey">${S(P.down, 18)}</span></button></div>`));
      },
      steps: [{ say: 'Коснулись кассы — видно, из чего сумма', do: async (page) => {
        await page.evaluate(() => {
          const { make, cash, moves, plain, sum, S, P } = V;
          const row = document.querySelector('[data-v="cash"]');
          row.lastElementChild.innerHTML = S(P.up, 18);
          const line = (t, what, v, go) => `<button class="v-row" style="width:100%;min-height:44px;font-size:15px"><span class="dim" style="width:42px">${t}</span><span>${what}</span><span class="right">${v}</span>${go ? `<span class="grey">${S(P.go, 16)}</span>` : '<span style="width:16px"></span>'}</button>`;
          row.after(make(`<div style="padding:2px 14px 6px;background:rgba(118,118,128,.06)">${line('', 'Утром', plain(cash.start))}${moves.map((k) => line(k.t, k.what, `${k.fils > 0 ? '+' : '−'} ${sum(k.fils)}`, true)).join('')}<div class="v-row" style="min-height:52px"><button class="v-pill" style="width:100%;justify-content:center;background:var(--app-card)">${S(P.coins)} Пересчитать кассу</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Неделя сверху', kind: 'act', fixes: [2, 4],
      cut: { y: 70, h: 340 },
      what: 'Вместо даты и плиток семь дней в ряд. Коснулись дня, и отчёт, сумма и сообщение стали за этот день.',
      plus: 'оранжевая точка под днём: кассу в тот день так и не пересчитали. Пропуски видно за всю неделю.',
      say: 'Сегодня',
      dom: () => {
        const { tiles, pill, make, days, big, sum, S, P } = V;
        const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        V.week = (on) => {
          const d = days[on];
          return `<div class="v v-card" data-v="week" style="padding:8px 8px 4px"><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px">${days.map((x, i) => `<button style="height:60px;border-radius:12px;text-align:center;padding:6px 0 0;${i === on ? 'background:#1c1c1e;color:#fff' : ''}"><span style="display:block;font-size:12px;${i === on ? 'color:rgba(255,255,255,.75)' : 'color:var(--app-label-2)'}">${names[new Date(`${x.day}T12:00:00Z`).getUTCDay()]}</span><b style="font-size:17px">${Number(x.day.slice(8))}</b><span style="display:block;width:6px;height:6px;border-radius:3px;margin:1px auto 0;background:${[2, 6].includes(i) ? '#ff9500' : 'transparent'}"></span></button>`).join('')}</div>
            <div class="v-sep" style="margin:8px 6px 0;padding:10px 0 12px"><div class="v-row v-sp" style="align-items:flex-end"><div><div class="dim">Осталось в кассе</div><div class="v-num">${big(d.end)}</div></div><div class="dim" style="text-align:right">пришло ${sum(d.inFils)}<br>ушло ${sum(d.outFils)}${d.card ? `<br>с карты ушло ${sum(d.card)}` : ''}</div></div>${on === 6 ? `<div class="v-row v-sp" style="margin:6px 0 -6px"><span class="warn" style="font-size:15px">Не пересчитана</span><button class="v-pill">${S(P.coins)} Пересчитать</button></div>` : `<div class="dim v-row" style="margin-top:8px;gap:6px">${S(P.ok, 18)} Касса пересчитана</div>`}</div></div>`;
        };
        pill.remove();
        tiles.replaceWith(make(V.week(6)));
      },
      steps: [{ say: 'Коснулись вчерашнего дня', do: async (page) => {
        await page.evaluate(async () => {
          const { make, today, text } = V;
          const { loadDay, dayText } = await import('/src/services/dayReport.ts');
          const { shiftDay } = await import('/src/domain/dates.ts');
          document.querySelector('[data-v="week"]').replaceWith(make(V.week(5)));
          text.value = dayText(await loadDay(shiftDay(today, -1))).replace('— not counted', '— counted');
          document.querySelector('[data-day-checks]').replaceWith(make('<div class="v dim">Править нечего — владелец увидит чеки, подписи и пересчёт</div>'));
        });
      } }],
    },
    {
      name: 'Сосчитать купюрами', kind: 'act', fixes: [2, 4],
      cut: { y: 60, h: 470 },
      what: 'Касса одной карточкой, в ней сразу кнопка пересчёта. Карта ушла в мелкую строку.',
      plus: 'считать в уме не нужно: отмечаете, сколько каких купюр в ящике, а приложение складывает и сверяет с «Учётом».',
      say: 'Открыли отчёт',
      dom: () => {
        const { tiles, make, cash, money, big, sum, S, P } = V;
        tiles.replaceWith(make(`<div class="v v-card" data-v="box" style="padding:12px 14px"><div class="v-row v-sp"><div><div class="dim">Должно быть в кассе</div><div class="v-num" style="margin-top:2px">${big(cash.end)}</div></div><button class="v-pill">${S(P.coins)} Сосчитать</button></div><div class="dim" style="margin-top:8px">с карты ушло ${sum(money.out.card)}</div></div>`));
      },
      steps: [{ say: 'Отметили купюры — сошлось', do: async (page) => {
        await page.evaluate(() => {
          const { make, cash, big, S, P } = V;
          // The box said in notes: the biggest first.
          let left = cash.end / 100;
          const have = [500, 200, 100, 50, 20, 10].map((n) => { const k = Math.floor(left / n); left -= k * n; return [n, k]; });
          const cell = ([n, k]) => `<div style="background:var(--app-soft);border-radius:12px;padding:8px 6px 6px;text-align:center"><b style="font-size:16px;${k ? '' : 'color:var(--app-label-2)'}">${n}</b><div class="v-row" style="justify-content:space-between;gap:0;margin-top:2px"><button style="width:32px;height:44px;display:grid;place-items:center;color:var(--app-label-2)">${S(P.minus, 18)}</button><b style="font-size:19px;font-weight:700;${k ? '' : 'color:var(--app-label-3)'}">${k}</b><button style="width:32px;height:44px;display:grid;place-items:center">${S(P.plus, 18)}</button></div></div>`;
          document.querySelector('[data-v="box"]').replaceWith(make(`<div class="v v-card" style="padding:12px 14px 14px"><div class="v-row v-sp"><div><div class="dim">В ящике</div><div class="v-num" style="margin-top:2px">${big(cash.end)}</div></div><div class="v-row" style="gap:4px;color:#1e7b3a;font-weight:600">${S(P.ok)} Сошлось</div></div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0">${have.map(cell).join('')}</div><button class="v-main">Записать пересчёт</button></div>`));
          V.text.value = V.text.value.replace('— not counted', '— counted');
          document.querySelector('[data-day-check="count"]')?.remove();
        });
      } }],
    },
    {
      name: 'Одной фразой', kind: 'look', fixes: [2, 3], against: 'вы просите слов поменьше. Плиток здесь нет, зато пять строк текста.',
      what: 'Числа сказаны словами, как вы рассказали бы владельцу по телефону. Важные чёрные, остальное серое.',
      plus: 'приложение само называет причину: от чего касса выросла и что её уменьшило.',
      dom: () => {
        const { tiles, make, cash, money, sum } = V;
        const g = (s) => `<span style="color:var(--app-label-2)">${s}</span>`;
        tiles.replaceWith(make(`<div class="v" style="font-size:21px;line-height:1.34;font-weight:600;padding:2px 2px 4px">${g('В кассе')} ${sum(cash.end)}${g(', утром было')} ${sum(cash.start)}${g('. За Hilux заплатили')} ${sum(cash.inFils)}${g(', два аванса взяли')} ${sum(cash.outFils)}${g('. С карты')} ${sum(money.out.card)} ${g('на инструмент.')}</div>`));
      },
    },
    {
      name: 'Пришло и ушло', kind: 'look', fixes: [2, 3], against: 'в PDF вы просили «расход и доход не отдельно». Там порядок останется прежним, меняется только этот экран.',
      what: 'Вместо кассы и карты то, что спрашивает владелец: сколько пришло, сколько ушло, сколько осталось. Чем платили, написано мелко.',
      plus: 'полоска показывает, на что ушли деньги за день, от большего к меньшему.',
      dom: () => {
        const { tiles, make, cash, money, sum, big } = V;
        const went = [['Авансы', 70000, '#1c1c1e'], ['Инструмент', money.out.card, '#a5a5ab']];
        tiles.replaceWith(make(`<div class="v v-card" style="padding:12px 14px 12px"><div class="v-row v-sp" style="align-items:flex-start"><div><div class="dim">Пришло</div><div style="font-size:23px;font-weight:700">${big(money.inFils)}</div><div class="dim">наличными</div></div><div style="text-align:right"><div class="dim">Ушло</div><div style="font-size:23px;font-weight:700">${big(money.outFils)}</div><div class="dim">с карты ${sum(money.out.card)}</div></div></div>
          <div style="display:flex;gap:3px;height:10px;margin:12px 0 8px">${went.map((w) => `<b style="flex:${w[1]};background:${w[2]};border-radius:5px"></b>`).join('')}</div>
          <div class="v-row v-sp" style="font-size:14px">${went.map((w) => `<span class="v-row" style="gap:6px"><b style="width:9px;height:9px;border-radius:5px;background:${w[2]}"></b>${w[0]} ${sum(w[1])}</span>`).join('')}</div>
          <div class="v-row v-sp v-sep" style="margin-top:12px;padding-top:12px"><b>Осталось в кассе</b><b style="font-size:17px;font-weight:700">${sum(cash.end)}</b></div></div>`));
      },
    },
  ],
};
