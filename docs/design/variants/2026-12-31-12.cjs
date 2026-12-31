/*
 * «10 вариантов» · замечание №12 (31/12/2026): низ листа «Отчёт дня»: «Проверить перед отправкой», PDF, Excel, «Видео», «Поделиться»,
 * «В WhatsApp владельцу». Владелец ничего не объяснил. Соседнее место того же листа — №11 (плитки); варианты складываются в любой паре.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-12.cjs · данные — демо и придуманные.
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

/** The garage's WhatsApp played in the page (nothing goes out), the sheet opened and scrolled to its lower part. */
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
  await page.waitForFunction(() => document.querySelector('[data-day-wa]:not([disabled])') && document.querySelector('[data-day-excel]:not([disabled])'), undefined, { timeout: 60000 });
  await page.evaluate(() => {
    const sheet = document.querySelector('.mantine-Modal-content');
    const stack = document.querySelector('[data-day-report]');
    sheet.scrollTo(0, 5000);
    // What he drew round, as one box: from the checks to the send button.
    const a = stack.querySelector('[data-day-checks]').getBoundingClientRect();
    const b = stack.lastElementChild.getBoundingClientRect();
    const s = stack.getBoundingClientRect();
    const box = document.createElement('div');
    box.dataset.vArea = '1';
    box.style.cssText = `position:absolute;pointer-events:none;left:-6px;right:-6px;top:${a.top - s.top - 6}px;height:${b.bottom - a.top + 12}px`;
    stack.style.position = 'relative';
    stack.append(box);
  });
}

/** The words, icons and pieces every option takes. */
async function tools() {
  const S = (paths, size = 20, w = 2) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" style="flex:none;display:block">${paths.split('|').map((p) => `<path d="${p}"/>`).join('')}</svg>`;
  const P = {
    go: 'M9 6l6 6l-6 6', up: 'M6 15l6 -6l6 6', ok: 'M5 12l5 5l10 -10', plus: 'M12 5l0 14|M5 12l14 0', checks: 'M7 12l5 5l10 -10|M2 12l5 5m5 -5l5 -5', arrow: 'M12 5l0 14|M18 11l-6 -6|M6 11l6 -6',
    dots: 'M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0|M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0|M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    warn: 'M12 9v4|M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0|M12 16h.01',
    cam: 'M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2|M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    sign: 'M3 17c3.333 -3.333 5 -6 5 -8c0 -3 -1 -3 -2 -3s-2.032 1.085 -2 3c.034 2.048 1.658 4.877 2.5 6c1.5 2 2.5 2.5 3.5 1l2 -3c.333 2.667 1.333 4 3 4c.53 0 2.639 -2 3 -2c.517 0 1.517 .667 3 2',
    coins: 'M9 14c0 1.657 2.686 3 6 3s6 -1.343 6 -3s-2.686 -3 -6 -3s-6 1.343 -6 3|M9 14v4c0 1.656 2.686 3 6 3s6 -1.344 6 -3v-4|M3 6c0 1.072 1.144 2.062 3 2.598s4.144 .536 6 0c1.856 -.536 3 -1.526 3 -2.598c0 -1.072 -1.144 -2.062 -3 -2.598s-4.144 -.536 -6 0c-1.856 .536 -3 1.526 -3 2.598|M3 6v10c0 .888 .772 1.45 2 2|M3 11c0 .888 .772 1.45 2 2',
    pdf: 'M14 3v4a1 1 0 0 0 1 1h4|M5 12v-7a2 2 0 0 1 2 -2h7l5 5v4|M5 18h1.5a1.5 1.5 0 0 0 0 -3h-1.5v6|M17 18h2|M20 15h-3v6|M11 15v6h1a2 2 0 0 0 2 -2v-2a2 2 0 0 0 -2 -2h-1',
    xls: 'M14 3v4a1 1 0 0 0 1 1h4|M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2|M8 11h8v7h-8l0 -7|M8 15h8|M11 11v7',
    film: 'M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12|M8 4l0 16|M16 4l0 16|M4 8l4 0|M4 16l4 0|M4 12l16 0|M16 8l4 0|M16 16l4 0',
    share: 'M3 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0|M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0|M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0|M8.7 10.7l6.6 -3.4|M8.7 13.3l6.6 3.4',
    wa: 'M3 21l1.65 -3.8a9 9 0 1 1 3.4 2.9l-5.05 .9|M9 10a.5 .5 0 0 0 1 0v-1a.5 .5 0 0 0 -1 0v1a5 5 0 0 0 5 5h1a.5 .5 0 0 0 0 -1h-1a.5 .5 0 0 0 0 1',
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html.trim();
    return t.firstElementChild;
  };
  document.querySelector('[data-v-area]')?.remove();
  const sheet = document.querySelector('.mantine-Modal-content');
  const stack = document.querySelector('[data-day-report]');
  const checks = stack.querySelector('[data-day-checks]');
  const files = stack.querySelector('[data-day-pdf]').parentElement;
  const video = stack.querySelector('[data-owner-video]');
  const send = stack.lastElementChild;
  // The four remarks of the demo's day, in the order of the list.
  const todo = [
    { icon: 'cam', who: 'Ace Hardware', sum: '85.00', bad: 'нет фото чека', act: 'Снять чек', done: 'чек снят' },
    { icon: 'sign', who: 'Механик 1', sum: '300.00', bad: 'нет подписи', act: 'Подписать', done: 'подписано' },
    { icon: 'sign', who: 'Механик 2', sum: '400.00', bad: 'нет подписи', act: 'Подписать', done: 'подписано' },
    { icon: 'coins', who: 'Касса', sum: '1,850.00', bad: 'не пересчитана', act: 'Сосчитать', done: 'пересчитана' },
  ];
  const chip = (icon, word, st = '') => `<button class="v-pill" style="${st}">${S(P[icon], 18)}${word ? ` ${word}` : ''}</button>`;
  const round = (icon, name, st = '') => `<button class="v-round" aria-label="${name}" style="${st}">${S(P[icon])}</button>`;
  const row4 = `<div class="v-row" style="gap:8px">${chip('pdf', 'PDF', 'flex:1;padding:0 6px;justify-content:center')}${chip('xls', 'Excel', 'flex:1;padding:0 6px;justify-content:center')}${chip('film', 'Видео', 'flex:1;padding:0 6px;justify-content:center')}${round('share', 'Поделиться', 'width:44px;height:44px')}</div>`;
  const down = () => sheet.scrollTo(0, 5000);
  window.V = { S, P, make, sheet, stack, checks, files, video, send, todo, chip, round, row4, down, pill: stack.firstElementChild, field: stack.querySelector('.mantine-Textarea-root'), text: stack.querySelector('[data-day-text]'), rest: () => [files, video, send].forEach((x) => x.remove()) };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text);font-variant-numeric:tabular-nums} .v *{box-sizing:border-box} .v button{border:0;background:none;font:inherit;color:inherit;padding:0;text-align:left} .v p{margin:0}
    .v .dim{color:var(--app-label-2);font-weight:400;font-size:14px} .v b{font-weight:600} .v-card{background:var(--app-card);border-radius:16px;overflow:hidden} .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between}
    .v .v-line{display:flex;align-items:center;gap:10px;width:100%;min-height:56px;padding:6px 14px} .v-line + .v-line,.v .v-sep{border-top:.5px solid var(--app-hairline)}
    .v .v-pill{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex:none}
    .v .v-round{width:52px;height:52px;border-radius:26px;background:var(--app-fill);display:grid;place-items:center;flex:none}
    .v .v-main{min-height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;display:flex;align-items:center;justify-content:center;gap:9px;flex:1;width:100%;text-align:left} .v .v-wa{background:#1f8a39}
    .v .v-main small{display:block;font-size:13px;font-weight:400;opacity:.82;line-height:1.2} .v .grey{color:var(--app-label-3)} .v .right{margin-left:auto} .v .orange{color:#b25e00} .v .green{color:#1e7b3a} .v-tint{background:color-mix(in srgb,#ff9500 10%,transparent);border-radius:16px}`;
  document.head.append(css);
}

module.exports = {
  n: 12,
  title: 'Низ «Отчёта дня»',
  page: 'Деньги · Учёт · лист «Отчёт дня»',
  route: '/money',
  el: '[data-v-area]',
  now: 'Список замечаний, под ним пять кнопок. До «В WhatsApp владельцу» нужно пролистать весь лист. Она одинаково зелёная и с замечаниями, и без них.',
  seed,
  open,
  tools,
  wait: 700,
  cut: { y: 12, h: 824 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало.',
      items: [
        { what: '«Закрыть» на этом экране', n: 2 },
        { what: 'Строка «нет подписи»', n: 0 },
        { what: '«Открыть PDF»', n: 0 },
        { what: '«Excel»', n: 0 },
        { what: '«Видео»', n: 0 },
        { what: '«Поделиться»', n: 0 },
        { what: '«В WhatsApp владельцу»', n: 0 },
      ],
    },
    logic: [
      { bad: 'Отчёт ушёл, открыли лист снова, а он такой же. Не видно, что день уже отправлен, и легко послать второй раз.', fix: 'Показать, что ушло и когда.' },
      { bad: '«Касса не пересчитана» стоит в списке дел, но не нажимается. А ради подписи открывается весь лист аванса, и только там «Подписать».', fix: 'Исправлять прямо из строки замечания.' },
      { bad: 'Пять кнопок рядом, но PDF и Excel уходят владельцу и так, а видео уходит отдельно, из своего листа.', fix: 'Одна главная кнопка. Остальное тихо и мелко.' },
      { bad: 'Список просит проверить до отправки, но сначала виден лишь его верх. А кнопка его не слушает: зелёная и при четырёх замечаниях.', fix: 'Число замечаний на виду сразу, и кнопка о нём знает.' },
    ],
    less: ['Большую кнопку «Excel»: она скачивает файл, который и так уходит с PDF.', 'Целый ряд под «Видео».', 'Серое имя под кнопкой: ему место в самой кнопке.', 'Две строки на каждое замечание: хватит имени, суммы и дела.'],
  },
  variants: [
    {
      name: 'Одна кнопка', kind: 'look', fixes: [3],
      what: 'Внизу остаются одна строка и одна кнопка. Замечания свёрнуты в «4 замечания», файлы, видео и «Поделиться» убраны под «…».',
      plus: 'кнопка сама говорит, кому и что уйдёт. Удержали её — PDF открылся: посмотреть до отправки.',
      dom: () => {
        const { checks, rest, make, S, P, round, stack, down } = V;
        rest();
        checks.replaceWith(make(`<div class="v v-card"><button class="v-line"><span class="orange">${S(P.warn)}</span><span><b>4 замечания</b><br><span class="dim">чек, две подписи, касса</span></span><span class="right grey">${S(P.go, 18)}</span></button></div>`));
        stack.append(make(`<div class="v v-row"><button class="v-main v-wa" style="min-height:60px;border-radius:30px">${S(P.wa, 24)}<span>Отправить<small>Garage Owner · PDF и Excel</small></span></button>${round('dots', 'Ещё', 'width:60px;height:60px;border-radius:30px')}</div>`));
        down();
      },
    },
    {
      name: 'Исправить на месте', kind: 'act', fixes: [2],
      cut: { y: 330, h: 506 },
      what: 'Каждое замечание — строка со своей кнопкой: снять чек, подписать, сосчитать. Файлы стали одним тихим рядом.',
      plus: 'поле подписи раскрывается прямо в строке. Лист аванса не открывается, сделанное гаснет с галочкой.',
      say: 'Как стоит',
      dom: () => {
        const { checks, rest, make, S, P, row4, stack, todo, down } = V;
        rest();
        checks.replaceWith(make(`<div class="v v-card" data-v="list">${todo.map((x) => `<div class="v-line"><span style="min-width:0"><b>${x.who}</b> <span style="white-space:nowrap">${x.sum}</span><br><span class="orange" style="font-size:14px">${x.bad}</span></span><button class="v-pill right">${S(P[x.icon], 18)} ${x.act}</button></div>`).join('')}</div>`));
        stack.append(make(`<div class="v" style="display:grid;gap:12px">${row4}<button class="v-main v-wa">${S(P.wa, 22)} Отправить владельцу</button></div>`));
        down();
      },
      steps: [{ say: 'Чек снят, механик расписывается в строке', do: async (page) => {
        await page.evaluate(() => {
          const { make, S, P, todo, down } = V;
          const list = document.querySelector('[data-v="list"]');
          const [a, b] = list.children;
          a.replaceWith(make(`<div class="v-line" style="min-height:48px"><span class="dim" style="font-size:16px">${todo[0].who} ${todo[0].sum}</span><span class="right green v-row" style="gap:5px;font-weight:600;font-size:15px">${S(P.ok, 18)} ${todo[0].done}</span></div>`));
          b.replaceWith(make(`<div class="v-sep" style="padding:10px 14px 12px"><div class="v-row v-sp"><span><b>${todo[1].who}</b> ${todo[1].sum}</span><span class="dim">получил аванс</span></div><div style="height:104px;border-radius:12px;background:var(--app-soft);margin:8px 0;display:grid;place-items:center"><svg width="190" height="76" viewBox="0 0 190 76" fill="none" stroke="#1c1c1e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 52c14-10 30-40 24-44-7-4-16 30-14 48 1 10 8 4 14-8 4-8 9-16 12-14 4 3-6 18 0 20 7 2 11-18 17-18 5 0-3 16 3 17 8 1 12-22 19-20 5 2-7 18 0 20 8 2 14-14 20-24 4-7 10-10 11-6 1 6-12 18-9 26 3 6 16-3 24-8 12-7 22-6 42-10"/></svg></div><div class="v-row"><button class="v-pill" style="flex:1;justify-content:center">Стереть</button><button class="v-main" style="flex:2;min-height:44px;font-size:16px">Готово</button></div></div>`));
          list.children[2].classList.add('v-sep');
          down();
        });
      } }],
    },
    {
      name: 'Кнопка ведёт', kind: 'act', pick: true, fixes: [2, 3, 4],
      cut: { y: 598, h: 238 },
      what: 'Главная кнопка называет следующее дело: снять чек, подписать, сосчитать кассу. Всё готово — она становится «Отправить».',
      plus: 'дела идут одно за другим, искать их в списке не нужно. Спешите — «Отправить как есть».',
      say: 'Четыре дела до отправки',
      dom: () => {
        const { checks, rest, make, S, P, row4, stack, todo, down } = V;
        rest();
        checks.remove();
        V.guide = (done) => {
          const all = done === 4;
          const next = todo[done];
          return `<div class="v" data-v="guide" style="display:grid;gap:10px"><div><div class="v-row v-sp"><b>${all ? 'Всё готово' : done ? `Осталось ${4 - done}` : '4 дела до отправки'}</b><span class="dim">${all ? '' : done ? 'касса' : 'чек, подписи, касса'}</span></div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-top:8px">${todo.map((_, i) => `<b style="height:6px;border-radius:3px;background:${i < done ? '#1e7b3a' : 'var(--app-fill)'}"></b>`).join('')}</div></div>
            <button class="v-main ${all ? 'v-wa' : ''}" style="min-height:60px;border-radius:30px">${all ? S(P.wa, 24) : S(P[next.icon], 24)}<span>${all ? 'Отправить' : next.act === 'Сосчитать' ? 'Сосчитать кассу' : next.act}<small>${all ? 'Garage Owner · PDF и Excel' : next.act === 'Сосчитать' ? `должно быть ${next.sum}` : `${next.who} · ${next.sum}`}</small></span></button>
            ${all ? '' : '<button style="height:44px;width:100%;text-align:center;font-weight:600;font-size:15px;color:var(--app-label-2)">Отправить как есть</button>'}${row4}</div>`;
        };
        stack.append(make(V.guide(0)));
        down();
      },
      steps: [
        { say: 'Чек и подписи есть — осталась касса', do: async (page) => {
          await page.evaluate(() => { document.querySelector('[data-v="guide"]').replaceWith(V.make(V.guide(3))); V.down(); });
        } },
        { say: 'Сделано всё — теперь отправить', do: async (page) => {
          await page.evaluate(() => { document.querySelector('[data-v="guide"]').replaceWith(V.make(V.guide(4))); V.down(); });
        } },
      ],
    },
    {
      name: 'Что уйдёт', kind: 'look', fixes: [3],
      what: 'Вместо кнопок картинки самих файлов, как вложения в письме. Коснулись — открылся файл. Галочка значит «уйдёт владельцу».',
      plus: 'видео отмечается здесь же и уходит вместе с PDF и Excel, одним касанием, а не из своего листа.',
      dom: () => {
        const { rest, make, S, P, stack, round, down } = V;
        rest();
        const bar = (w, c = '#d1d1d6', h = 3) => `<b style="display:block;width:${w};height:${h}px;border-radius:2px;background:${c}"></b>`;
        const page = `<div style="padding:9px 9px 0;display:grid;gap:4px">${bar('58%', '#1c1c1e', 5)}${bar('38%')}<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:3px 0">${[1, 2].map(() => `<div style="border-radius:4px;background:#f2f2f7;padding:5px;display:grid;gap:3px">${bar('60%')}${bar('85%', '#1c1c1e', 5)}</div>`).join('')}</div>${['#1e7b3a', '#c4271c', '#c4271c'].map((c) => `<div style="display:flex;justify-content:space-between">${bar('46px')}${bar('20px', c)}</div>`).join('')}</div>`;
        const grid = `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:#d8d8dc;height:100%;padding-top:14px">${Array.from({ length: 28 }, (_, i) => `<b style="background:${i < 4 ? '#d9efe0' : '#fff'};display:grid;place-items:center">${i % 3 ? bar('62%', i < 4 ? '#1e7b3a' : '#c7c7cc') : ''}</b>`).join('')}</div>`;
        const film = `<div style="height:100%;background:#1c1c1e;color:#fff;display:grid;place-items:center"><span style="width:40px;height:40px;border-radius:20px;background:rgba(255,255,255,.18);display:grid;place-items:center"><svg width="18" height="18" viewBox="0 0 24 24" fill="#fff"><path d="M7 4v16l13 -8z"/></svg></span></div>`;
        const tile = (pic, name, sub, on) => `<button style="position:relative"><div style="height:104px;border-radius:12px;overflow:hidden;background:#fff;border:.5px solid var(--app-hairline)">${pic}</div><span style="position:absolute;top:-6px;right:-6px;width:28px;height:28px;border-radius:14px;border:2px solid var(--app-soft);display:grid;place-items:center;${on ? 'background:#1c1c1e;color:#fff' : 'background:#fff;color:#1c1c1e'}">${S(on ? P.ok : P.plus, 16, 2.6)}</span><div style="margin-top:6px;font-size:15px;font-weight:600">${name}</div><div class="dim" style="font-size:13px">${sub}</div></button>`;
        stack.append(make(`<div class="v" style="display:grid;gap:14px"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">${tile(page, 'PDF', 'весь день, чеки', true)}${tile(grid, 'Excel', 'книга денег', true)}${tile(film, 'Видео', 'добавить', false)}</div><div class="v-row"><button class="v-main v-wa">${S(P.wa, 22)} Отправить 2 файла</button>${round('share', 'Поделиться')}</div></div>`));
        down();
      },
    },
    {
      name: 'Всегда под пальцем', kind: 'place', fixes: [3, 4],
      what: '«Отправить» прикреплена к низу листа и видна сразу, как он открылся. PDF, Excel, видео и «Поделиться» стоят значками над ней.',
      plus: 'счётчик замечаний слева виден с первой секунды. Касание прокручивает к ним, а когда всё закрыто, он исчезает.',
      dom: () => {
        const { rest, make, S, P, round, sheet, stack } = V;
        rest();
        sheet.scrollTo(0, 0);
        const small = 'width:44px;height:44px';
        stack.append(make('<div style="height:112px"></div>'));
        const r = sheet.getBoundingClientRect();
        document.body.append(make(`<div class="v" style="position:fixed;z-index:9999;left:${r.left}px;width:${r.width}px;bottom:${innerHeight - r.bottom}px;padding:10px 20px 16px;background:var(--app-soft);border-top:.5px solid var(--app-hairline);border-radius:0 0 34px 34px;display:grid;gap:10px"><div class="v-row" style="gap:8px"><button class="v-pill v-tint" style="background:#fbe9d2;color:#9a4f00;margin-right:auto">${S(P.warn, 18)} 4</button>${round('pdf', 'PDF', small)}${round('xls', 'Excel', small)}${round('film', 'Видео', small)}${round('share', 'Поделиться', small)}</div><button class="v-main v-wa">${S(P.wa, 22)} Отправить владельцу</button></div>`));
      },
    },
    {
      name: 'Раньше, чем отчёт', kind: 'place', fixes: [2, 4],
      what: 'Замечания уходят из низа листа наверх, к дате. А внизу остаются только файлы и отправка.',
      plus: 'число видно ещё в «Деньгах», на кнопке «Отчёт дня». Подпись берёте, пока механик рядом, а не вечером.',
      cut: { y: 0, h: 470 },
      say: 'Экран «Деньги», днём',
      dom: async () => {
        const { S, P, make } = V;
        document.querySelectorAll('.mantine-Modal-root').forEach((x) => { x.style.visibility = 'hidden'; });
        const button = document.querySelector('.screen[data-role="top"] [data-day-report-open]') ?? document.querySelector('[data-day-report-open]');
        const label = button.querySelector('.mantine-Button-label');
        label.append(make(`<span class="v" style="display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;margin-left:8px;border-radius:13px;background:#fbe0bd;color:#8a4600;font-size:14px;font-weight:600">${S(P.warn, 15)} 4 дела</span>`));
      },
      steps: [{ say: 'Открыли отчёт — дела стоят первыми', do: async (page) => {
        await page.evaluate(() => {
          const { S, P, make, todo, checks, files, video, send, sheet, stack, pill, row4 } = V;
          document.querySelectorAll('.mantine-Modal-root').forEach((x) => { x.style.visibility = ''; });
          checks.remove(); files.remove(); video.remove(); send.remove();
          pill.append(make(`<span class="v" style="margin-left:auto"><button class="v-pill" style="background:#fbe0bd;color:#8a4600">${S(P.warn, 18)} 4 дела ${S(P.up, 16)}</button></span>`));
          pill.after(make(`<div class="v v-card">${todo.map((x) => `<button class="v-line" style="min-height:50px"><span class="orange">${S(P[x.icon])}</span><span><b>${x.act}</b></span><span class="right dim">${x.who} · ${x.sum}</span><span class="grey">${S(P.go, 18)}</span></button>`).join('')}</div>`));
          stack.append(make(`<div class="v" style="display:grid;gap:12px">${row4}<button class="v-main v-wa">${S(P.wa, 22)} Отправить владельцу</button></div>`));
          sheet.scrollTo(0, 0);
        });
      } }],
    },
    {
      name: 'Уже ушёл', kind: 'act', fixes: [1, 3],
      cut: { y: 480, h: 356 },
      what: 'После отправки низ листа отвечает: что ушло, кому и во сколько. Зелёной кнопки больше нет, второй раз случайно не послать.',
      plus: 'приложение замечает, что день изменился после отправки, и само предлагает послать новый отчёт. Отправляете вы.',
      say: 'Отправили в 20:41',
      dom: () => {
        const { checks, rest, make, S, P, row4, stack, down } = V;
        rest();
        checks.remove();
        V.gone = (more) => `<div class="v" data-v="gone" style="display:grid;gap:12px"><div class="v-card"><div class="v-line" style="min-height:66px"><span style="width:40px;height:40px;border-radius:20px;background:#e2f6e8;color:#1e7b3a;display:grid;place-items:center;flex:none">${S(P.checks, 22)}</span><span><b>Отчёт ушёл в 20:41</b><br><span class="dim">Garage Owner · прочитан</span></span></div>${more ? `<button class="v-line"><span class="orange" style="width:40px;display:grid;place-items:center">${S(P.plus)}</span><span><b>Расходники · 120.00</b><br><span class="orange" style="font-size:14px">записано в 21:05, в отчёте нет</span></span><span class="right grey">${S(P.go, 18)}</span></button>` : `<button class="v-line"><span class="orange" style="width:40px;display:grid;place-items:center">${S(P.warn)}</span><span><b>Осталось 4 дела</b></span><span class="right grey">${S(P.go, 18)}</span></button>`}</div>
          ${row4}${more ? `<button class="v-main v-wa">${S(P.wa, 22)} Отправить новый отчёт</button>` : '<button class="v-main" style="background:var(--app-fill);color:inherit">Готово</button>'}</div>`;
        stack.append(make(V.gone(false)));
        down();
      },
      steps: [{ say: 'Позже записали расход — отчёт устарел', do: async (page) => {
        await page.evaluate(() => { document.querySelector('[data-v="gone"]').replaceWith(V.make(V.gone(true))); V.down(); });
      } }],
    },
    {
      name: 'Плитками', kind: 'look', fixes: [2, 3],
      what: 'Ближе всего к нынешнему. Замечания остаются списком, но короче и все нажимаются. Файлы — четыре плитки в ряд, как в «Действиях» заказа.',
      plus: 'под каждым файлом его состояние: сколько страниц, какой размер, сделано ли видео.',
      dom: async () => {
        const { checks, rest, make, S, P, stack, todo, down } = V;
        rest();
        const { dayReportFile } = await import('/src/services/dayReport.ts');
        const { exportMoneySheet } = await import('/src/services/moneySheet.ts');
        const { dubaiDate } = await import('/src/domain/dates.ts');
        const [f, x] = await Promise.all([dayReportFile(dubaiDate()), exportMoneySheet(dubaiDate())]);
        const pages = ((await f.pdf.blob.text()).match(/\/Type\s*\/Page\b/g) ?? []).length;
        checks.replaceWith(make(`<div class="v v-tint" style="padding:12px 14px 4px"><div class="v-row" style="gap:8px"><span style="color:#ff9500">${S(P.warn)}</span><b>Проверить перед отправкой</b></div>${todo.map((t, i) => `<button class="v-row ${i ? 'v-sep' : ''}" style="width:100%;min-height:46px;font-size:15px;padding-left:28px"><span>${t.who} · ${t.bad}</span><span class="right grey">${S(P.go, 18)}</span></button>`).join('')}</div>`));
        const tile = (icon, name, sub) => `<button style="padding:12px 2px 10px;text-align:center;background:var(--app-card);border-radius:16px"><span style="width:36px;height:36px;border-radius:10px;background:var(--app-fill);display:grid;place-items:center;margin:0 auto 6px">${S(P[icon], 22)}</span><b style="display:block;font-size:14px">${name}</b><span class="dim" style="font-size:12px">${sub}</span></button>`;
        stack.append(make(`<div class="v" style="display:grid;gap:14px"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${tile('pdf', 'PDF', `${pages} стр.`)}${tile('xls', 'Excel', `${Math.round(x.size / 1024)} КБ`)}${tile('film', 'Видео', 'сделать')}${tile('share', 'Другому', 'в чат')}</div><button class="v-main v-wa">${S(P.wa, 22)} Отправить · Garage Owner</button></div>`));
        down();
      },
    },
    {
      name: 'Ответить заранее', kind: 'act', fixes: [2],
      against: 'пометку, что аванс без подписи, вы убрали из PDF владельцу (v1.97). Здесь в сообщение попадёт только то, что выберете сами.',
      cut: { y: 200, h: 460 },
      what: 'Не всё можно исправить сегодня. У каждого замечания два пути: исправить или объяснить одним касанием.',
      plus: 'готовый ответ встаёт в сообщение у нужной строки, по-английски. Владелец читает причину и не переспрашивает.',
      say: 'Коснулись «Механик 1»: подписи нет',
      dom: () => {
        const { checks, rest, make, S, P, row4, stack, todo, text, down } = V;
        rest();
        V.list = (open) => `<div class="v v-card" data-v="list">${todo.map((x, i) => `<div class="${i ? 'v-sep' : ''}"><button class="v-line" style="border:0;min-height:50px"><span class="${!open && i === 1 ? 'green' : 'orange'}">${S(!open && i === 1 ? P.ok : P[x.icon])}</span><span><b>${x.who}</b> ${x.sum}</span><span class="right dim">${!open && i === 1 ? 'подпишет завтра' : x.bad}</span></button>${open && i === 1 ? `<div style="display:flex;flex-wrap:wrap;gap:8px;padding:2px 14px 12px"><button class="v-pill" style="background:#1c1c1e;color:#fff">${S(P.sign, 18)} Подписать</button><button class="v-pill">Подпишет завтра</button><button class="v-pill">Свой ответ</button></div>` : ''}</div>`).join('')}</div>`;
        checks.replaceWith(make(V.list(true)));
        stack.append(make(`<div class="v" style="display:grid;gap:12px">${row4}<button class="v-main v-wa">${S(P.wa, 22)} Отправить владельцу</button></div>`));
        text.scrollTop = 5000;
        down();
      },
      steps: [{ say: '«Подпишет завтра» — причина уже в сообщении', do: async (page) => {
        await page.evaluate(() => {
          const { make, text, down } = V;
          text.value = text.value.replace(/(Advance · Механик 1 — 300\.00 cash)/, '$1 (signs tomorrow)');
          document.querySelector('[data-v="list"]').replaceWith(make(V.list(false)));
          text.scrollTop = 5000;
          down();
        });
      } }],
    },
    {
      name: 'Как чат', kind: 'look', fixes: [1, 3],
      what: 'Низ листа выглядит чатом с владельцем. Сообщение и файлы лежат в поле, их отправляет круглая зелёная кнопка. Самый смелый вариант.',
      plus: 'видно, прочитал ли он вчерашний отчёт и что ответил. Его вопрос перед глазами, пока готовите сегодняшний.',
      dom: () => {
        const { checks, rest, make, S, P, stack, field, down } = V;
        rest();
        checks.remove(); field.remove();
        const doc = (icon, name) => `<span class="v-row" style="gap:6px;height:44px;padding:0 12px;border-radius:12px;background:var(--app-soft);font-weight:600;font-size:15px">${S(P[icon], 19)} ${name}</span>`;
        stack.append(make(`<div class="v v-card" style="background:#efeae2"><div class="v-row" style="padding:10px 14px;background:var(--app-card)"><span style="width:36px;height:36px;border-radius:18px;background:var(--app-fill);display:grid;place-items:center;font-weight:600;font-size:14px">GO</span><b>Garage Owner</b></div>
          <div style="padding:12px 12px 14px;display:grid;gap:8px"><span style="justify-self:center;background:rgba(255,255,255,.85);border-radius:8px;padding:3px 10px;font-size:12px;color:#54656f">Вчера</span>
            <div style="justify-self:end;max-width:270px;background:#d9fdd3;border-radius:12px 12px 3px 12px;padding:9px 10px 6px"><div class="v-row" style="gap:8px;font-size:15px;font-weight:600">${S(P.pdf, 24)} Day report 30-12</div><div class="v-row" style="justify-content:flex-end;gap:4px;font-size:12px;color:#667781;margin-top:2px">20:38 <span style="color:#027eb5">${S(P.checks, 16)}</span></div></div>
            <div style="justify-self:start;max-width:270px;background:#fff;border-radius:12px 12px 12px 3px;padding:8px 10px 6px;font-size:16px">Ok. Where is the receipt for 244?<div style="text-align:right;font-size:12px;color:#667781">21:10</div></div></div>
          <div style="background:var(--app-card);padding:12px 12px 14px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px"><button class="v-row" style="min-height:44px;margin:-4px 0 -6px"><span class="orange">${S(P.warn)}</span><b class="orange" style="font-size:15px">4 замечания</b><span class="dim">чек, подписи, касса</span><span class="right grey">${S(P.go, 18)}</span></button>
            <div class="v-row" style="gap:8px">${doc('pdf', 'PDF')}${doc('xls', 'Excel')}<button class="v-pill" style="border-radius:12px;padding:0 12px">${S(P.plus, 18)} Видео</button></div>
            <div class="v-row"><button style="flex:1;min-width:0;height:48px;border-radius:24px;background:var(--app-soft);padding:0 16px;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Day report · 31/12/2026 · Cash in hand…</button><button aria-label="Отправить" style="width:48px;height:48px;border-radius:24px;background:#1f8a39;color:#fff;display:grid;place-items:center;flex:none">${S(P.arrow, 24, 2.4)}</button></div></div></div>`));
        down();
      },
    },
  ],
};
