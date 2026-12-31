/* «10 вариантов» №23 (31/12/2026): лист «Услуга» — вся карточка строки. Ряд «Кто делает» отдельно — №24. Данные — только демо. */
const base = require('./2026-12-31-22.cjs');

async function open(page) {
  await base.open(page);
  await page.waitForTimeout(900);
  await page.locator('.screen[data-role="top"] .job-lines [data-line]').first().click();
  await page.locator('.line-sheet .sheet-footer').waitFor();
}

/** The sheet's own pieces over the common ones: its groups, its title, its button. */
const sheetTools = `(${base.tools.toString()})();
  (() => {
    const sheet = document.querySelector('.line-sheet');
    const stack = sheet.querySelector('.mantine-Modal-body > .mantine-Stack-root');
    const title = (html) => { sheet.querySelector('.mantine-Modal-title').innerHTML = html; };
    const lean = (more = true) => { sheet.querySelector('.line-step')?.remove(); if (!more) sheet.querySelector('[data-line-more]')?.remove(); };
    const fill = (html, { foot = 'Сохранить', off = false } = {}) => {
      stack.classList.add('v');
      stack.innerHTML = html + (foot ? '<div class="sheet-footer" style="margin-top:4px"><button class="v-main"' + (off ? ' style="background:var(--app-fill);color:var(--app-label-3)"' : '') + '>' + foot + '</button></div>' : '');
    };
    const row = (label, value, extra = '') => '<div class="v-rw" ' + extra + '><span>' + label + '</span><span class="v-g" style="gap:6px;text-align:right">' + value + '</span></div>';
    Object.assign(V, { sheet, stack, title, lean, fill, row });
    const css = document.createElement('style');
    css.textContent = \`.v button.v-tile{background:var(--app-card);padding:14px 16px} .v button.v-card{background:var(--app-card);padding:16px} .v-rw{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:6px 16px;font-size:16px} .v-rw + .v-rw{border-top:.5px solid var(--app-hairline)} .v-rw > span:last-child{font-weight:600}
      .v-tile{background:var(--app-card);border-radius:20px;padding:14px 16px;min-height:88px;display:flex;flex-direction:column;justify-content:space-between;gap:8px} .v-tile > b{font-size:20px;line-height:1.15} .v-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .v-big{font-size:46px;font-weight:700;line-height:1.05;font-variant-numeric:tabular-nums} .v-pad{padding:16px} .v-card{background:var(--app-card);border-radius:24px}\`;
    document.head.append(css);
  })()`;

module.exports = {
  n: 23,
  title: 'Лист «Услуга»',
  page: 'Заказ · карточка строки',
  route: '/',
  seed: base.seed,
  open,
  tools: sheetTools,
  el: '.line-sheet',
  now: 'Название, описание, гарантия, три поля, три итога, VAT, скидка, кто делает, архив. Чтобы поставить одну цену, видно всё сразу.',
  cut: { y: 130, h: 714 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, это один день. Для выводов мало. В ряду «Кто делает» касаний ещё нет.',
      items: [
        { what: '«Цена · 1» внизу заказа', n: 2 },
        { what: 'Строка услуги (этот лист)', n: 1 },
        { what: '«+ Цена» в строке', n: 0 },
        { what: '«Найти» в «Кто делает»', n: 0 },
        { what: 'Чип подрядчика', n: 0 },
      ],
    },
    logic: [
      { bad: 'Строка в заказе знает больше, чем её карточка: что масло прочитано с фото и что возьмётся с полки, видно только там.', fix: 'Масло и фото — в карточке, рядом с названием.' },
      { bad: 'На одну цену два листа: этот и «+ Цена». Поля те же, но наценка 20 · 30 · 40 % и «Округлить» только во втором.', fix: 'Один лист, откуда бы вы ни зашли.' },
      { bad: '«Платим» стоит первым и у своей работы, где платить некому. А кто делает, спрашивают в самом низу.', fix: 'Сначала кто делает, потом деньги. Своя работа без «Платим».' },
      { bad: 'Пока цены нет, треть листа — нули и три прочерка.', fix: 'Показывать то, что помогает назвать цену.' },
    ],
    less: ['«Кол-во» у услуги: единица уже стоит сама.', '«В архив»: строку уже можно провести вправо.', '«За шт. · без VAT» два раза подряд.', 'VAT и скидку — в «Ещё»: VAT уже стоит сам.'],
  },
  variants: [
    {
      name: 'Сначала кто', kind: 'act', fixes: [1, 3],
      what: 'Лист задаёт один вопрос: сами или отдаём. После ответа остаются только нужные поля.',
      plus: 'приложение запоминает ответ. Услугу, которую всегда делаете сами, во второй раз не спросит.',
      say: 'Открыли лист',
      cut: { y: 420, h: 424 },
      dom: () => {
        const { title, lean, fill, ic, pic } = V;
        title('Замена масла'); lean(false);
        const pick = (i, a, b) => `<button class="v-card v-pad" style="display:grid;gap:10px;justify-items:start;text-align:left;min-height:138px;align-content:space-between"><span class="v-round">${ic(i, 22)}</span><span><b style="font-size:18px">${a}</b><br><span class="v-dim" style="font-size:14px">${b}</span></span></button>`;
        fill(`<div class="v-g" style="gap:12px"><img class="v-photo" src="${pic(true)}"><div><b>GEAR OIL CHANGE</b><div class="v-dim" style="font-size:15px">ATF WS · 7 л</div></div></div><div style="font-size:22px;font-weight:700;margin-top:6px">Кто делает?</div><div class="v-grid" style="margin-bottom:8px">${pick('wrench', 'Мы сами', 'спросим про масло')}${pick('shop', 'Отдаём', 'спросим, кому и за сколько')}</div>`, { foot: '' });
      },
      steps: [{ say: 'Коснулись «Мы сами»: «Платим» пропало', do: (page) => page.evaluate(() => {
        const { fill, row, ic, pic, m } = V;
        fill(`<div class="v-g" style="gap:12px"><img class="v-photo" src="${pic(true)}"><div style="flex:1"><b>GEAR OIL CHANGE</b><div class="v-dim" style="font-size:15px">ATF WS · 7 л</div></div><button class="v-chip" style="background:var(--app-card)">${ic('wrench', 17)} Сами</button></div>
          <div class="v-card">${row('Масло, за литр', '<span class="v-field" style="width:120px;justify-content:flex-end">22<i>.00</i></span>')}${row('Цена клиенту', '<span class="v-field" style="width:120px;justify-content:flex-end;box-shadow:inset 0 0 0 1.500px #1c1c1e">300<b class="v-caret"></b></span>')}${row('Останется с VAT', `<span class="v-green" style="font-size:18px">+${m(153.3)}</span>`)}</div>`);
      }) }],
    },
    {
      name: 'Одна цифра', kind: 'look', fixes: [2, 4], against: 'вся карточка на одном экране (v1.44). Здесь на виду цена, остальное в «Ещё».',
      what: 'Убрано почти всё: цена, которую вы скажете клиенту, и одна кнопка. «+ Цена» открывает этот же лист.',
      plus: 'кнопка сразу ведёт дальше: сохраняет и показывает смету на весь заказ. Отправляете вы.',
      css: '.line-sheet { margin-bottom: 262px !important }',
      dom: () => {
        const { title, lean, fill, ic, m, keys } = V;
        title('Замена масла'); lean(false);
        fill(`<div style="text-align:center;padding:18px 0 10px"><div class="v-dim" style="font-size:15px">Клиенту с VAT</div><div class="v-big" style="font-size:56px;margin:6px 0">${m(315)}</div><div class="v-dim" style="font-size:15px">без VAT 300.00 · останется <b class="v-green">153.30</b></div></div>
          <div class="v-g" style="justify-content:center;gap:8px;padding-bottom:6px"><button class="v-chip" style="background:var(--app-card)">Ещё ${ic('down', 16)}</button></div>`, { foot: `Сохранить и к смете · ${m(441)}` });
        V.stack.querySelector('.v-main i').style.color = 'rgba(255,255,255,.7)';
        document.body.append(keys());
      },
    },
    {
      name: 'Как увидит клиент', kind: 'look', fixes: [2, 4],
      what: 'Вместо полей — кусок сметы. Строка стоит так, как придёт клиенту. Касание любого слова его меняет.',
      plus: 'ошибку в названии или сумме видно до отправки, а не в готовом PDF.',
      dom: () => {
        const { title, lean, fill, ic, m, row } = V;
        title('Строка сметы'); lean();
        const e = (t, s = '') => `<span style="border-bottom:1.500px dashed var(--app-label-3);padding-bottom:1px;${s}">${t}</span>`;
        const l = (a, b, s = '') => `<div class="v-g v-sp" style="padding:7px 0;font-size:15px;${s}"><span>${a}</span><span style="font-variant-numeric:tabular-nums">${b}</span></div>`;
        fill(`<div style="background:#fff;border-radius:6px;padding:20px 18px 14px;box-shadow:0 1px 6px rgba(0,0,0,.12)"><div class="v-g v-sp" style="padding-bottom:10px;border-bottom:1.500px solid #1c1c1e;font-size:13px;font-weight:700"><span>DESCRIPTION</span><span>AMOUNT, AED</span></div>
          <div class="v-g v-sp" style="align-items:flex-start;padding:14px 0 18px"><div style="display:grid;gap:9px;justify-items:start"><b style="font-size:17px">${e('GEAR OIL CHANGE')}</b><span style="font-size:15px">${e('7 LTR ATF WS')}</span><span style="font-size:15px;color:var(--app-label-2)">${e('Warranty 3 months')}</span></div><b style="font-size:17px">${e('300.00')}</b></div>
          <div class="v-hr" style="padding-top:6px">${l('VAT 5 %', '15.00', 'color:var(--app-label-2)')}${l('<b>Total</b>', '<b>315.00</b>')}</div></div>
          <div class="v-dim" style="font-size:14px;padding:6px 4px 0">Клиент этого не видит</div><div class="v-card">${row(`<span class="v-g">${ic('wrench', 19)} Делаем сами</span>`, `масло ${m(161.7)}`)}${row('Останется', `<span class="v-green">+${m(153.3)}</span>`)}</div>`);
      },
    },
    {
      name: 'Окно, соседи по бокам', kind: 'place', fixes: [2, 3],
      what: 'Не лист снизу, а окно по центру. Справа выглядывает следующая позиция, её ведут пальцем.',
      plus: '«Дальше» ведёт не только туда, где нет цены, но и туда, где нет масла или исполнителя. Точки — сколько таких осталось.',
      css: '.line-sheet { position: absolute !important; left: 16px !important; width: 316px !important; bottom: auto !important; top: 176px !important; border-radius: 28px !important; margin: 0 !important; max-height: none !important }',
      dom: () => {
        const { title, lean, fill, ic, m, row, make, sheet } = V;
        title('GEAR OIL CHANGE'); lean(false);
        fill(`<div class="v-dim" style="font-size:15px">ATF WS · 7 л</div><div class="v-seg"><b class="on">${ic('wrench', 17)} Сами</b><b>${ic('shop', 17)} Отдаём</b></div>
          <div class="v-card">${row('Масло', m(161.7))}${row('Клиенту', '<span class="v-field" style="width:118px;justify-content:flex-end">300<i>.00</i></span>')}${row('Останется', `<span class="v-green">+${m(153.3)}</span>`)}</div>`, { foot: 'Дальше' });
        // (where it comes to, not where it still is on its way there)
        const r = { left: 16, right: 332, top: 176, height: sheet.offsetHeight, bottom: 176 + sheet.offsetHeight };
        document.body.append(make(`<div class="v" style="position:fixed;z-index:9998;left:${r.right + 12}px;top:${r.top + 14}px;width:316px;height:${r.height - 28}px;border-radius:24px;background:var(--app-canvas);padding:24px 16px;font-size:17px;font-weight:700;opacity:.86">WHEEL ALIGNMENT</div>`),
          make(`<div class="v v-g" style="position:fixed;z-index:9998;left:0;right:0;top:${r.bottom + 18}px;justify-content:center;gap:8px"><b style="width:22px;height:8px;border-radius:4px;background:#fff"></b><b style="width:8px;height:8px;border-radius:4px;background:rgba(255,255,255,.55)"></b></div>`));
      },
    },
    {
      name: 'Тот же лист, другой порядок', kind: 'place', pick: true, fixes: [1, 3, 4],
      what: 'Близко к нынешнему, но сверху вниз по делу: что, кто, деньги. Редкое сложено в одну строку «Ещё».',
      plus: 'своё масло считается в расход строки. Видно, сколько останется на самом деле, ещё до сметы.',
      dom: () => {
        const { title, fill, ic, m, row, pic } = V;
        title('Услуга');
        const cell = (a, b) => `<div style="flex:1"><div class="v-dim">${a}</div><div style="font-size:18px;font-weight:600;margin-top:3px">${b}</div></div>`;
        fill(`<div class="v-card"><div class="v-g" style="padding:12px 16px 12px 12px;gap:12px"><img class="v-photo" src="${pic(true)}"><div><div style="font-size:17px;font-weight:600">GEAR OIL CHANGE</div><div class="v-dim" style="font-size:15px">7LTR ATF WS</div></div></div></div>
          <div class="v-seg" style="height:48px;border-radius:24px"><b class="on" style="border-radius:21px">${ic('wrench', 18)} Мы сами</b><b>${ic('shop', 18)} На стороне</b></div>
          <div class="v-card">${row(`<span>Масло ATF WS<br><span class="v-dim v-warn" style="color:var(--mantine-color-orange-7)">на полке нет, купить</span></span>`, `7 л × <span class="v-field" style="width:96px;justify-content:flex-end">22<i>.00</i></span>`, 'style="min-height:64px"')}${row('Цена клиенту', '<span class="v-field" style="width:132px;justify-content:flex-end;font-size:21px">300<i>.00</i></span>', 'style="min-height:64px"')}
          <div class="v-g" style="margin:0 8px 8px;padding:12px 10px;border-radius:14px;background:color-mix(in srgb,var(--app-fill) 55%,transparent)">${cell('Масло с VAT', m(161.7))}${cell('Клиенту с VAT', m(315))}${cell('Останется', `<span class="v-green">+${m(153.3)}</span>`)}</div></div>
          <div class="v-card">${row('Ещё', `<span class="v-dim" style="font-size:15px">гарантия, VAT, скидка</span>${ic('down', 18)}`)}</div>`);
      },
    },
    {
      name: 'Линейка цены', kind: 'act', fixes: [2, 4],
      what: 'Самый смелый. Цену не набирают, а ведут пальцем. Серое — наш расход, зелёное — что останется.',
      plus: 'видно, до какой цены можно уступить клиенту, и сколько брали за эту услугу раньше.',
      say: 'Обычная цена',
      cut: { y: 420, h: 424 },
      dom: () => {
        const { title, lean, fill, m } = V;
        title('GEAR OIL CHANGE'); lean(false);
        window.V.scale = (price, left, x) => {
          fill(`<div class="v-card v-pad"><div class="v-g v-sp" style="align-items:flex-end"><div><div class="v-dim" style="font-size:14px">Клиенту с VAT</div><div class="v-big">${m(price)}</div></div><div style="text-align:right"><div class="v-dim" style="font-size:14px">Останется</div><div class="v-green" style="font-size:24px;font-weight:700">+${m(left)}</div></div></div>
            <div style="position:relative;height:36px;margin:26px 0 8px"><div style="position:absolute;inset:0;border-radius:18px;background:var(--app-fill)"></div><div style="position:absolute;left:0;top:0;bottom:0;width:40.400%;border-radius:18px 0 0 18px;background:#aeaeb2"></div><div style="position:absolute;left:40.400%;top:0;bottom:0;width:${x - 40.4}%;background:#1e7b3a"></div><div style="position:absolute;left:calc(${x}% - 24px);top:-6px;width:48px;height:48px;border-radius:24px;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25)"></div></div>
            <div style="position:relative;height:38px;font-size:13px;color:var(--app-label-2)"><span style="position:absolute;left:0;top:6px">расход <b>161.70</b></span><span style="position:absolute;left:73.500%;width:10.500%;top:2px;height:5px;border:1.500px solid var(--app-label-3);border-top:0"></span><span style="position:absolute;left:78.750%;top:13px;transform:translateX(-50%);white-space:nowrap">раньше <b>294–336</b></span></div></div>
            <div class="v-g"><button class="v-round" style="background:var(--app-card);font-size:22px">−</button><div class="v-dim" style="flex:1;text-align:center;font-size:15px">по 5 дирхам</div><button class="v-round" style="background:var(--app-card);font-size:22px">+</button></div>`);
        };
        window.V.scale(315, 153.3, 78.75);
      },
      steps: [{ say: 'Клиент торгуется: повели влево до 262.50', do: (page) => page.evaluate(() => window.V.scale(262.5, 100.8, 65.6)) }],
    },
    {
      name: 'Сказать одной фразой', kind: 'act', fixes: [2, 4],
      what: 'Вместо полей одна строка внизу: пишете или говорите, как сказали бы человеку. Поля заполняются сами.',
      plus: 'одна фраза ставит всё сразу: кто делает, сколько платим, цену и гарантию. Сохраняете вы.',
      say: 'Открыли лист',
      cut: { y: 380, h: 464 },
      dom: () => {
        const { title, lean, fill, ic, pic } = V;
        title('Замена масла'); lean(false);
        fill(`<div class="v-g" style="gap:12px"><img class="v-photo" src="${pic(true)}"><div><b>GEAR OIL CHANGE</b><div class="v-dim" style="font-size:15px">ATF WS · 7 л</div></div></div><div style="color:var(--app-label-2);font-size:20px;line-height:1.4;padding:14px 0 18px"><span class="v-dim" style="font-size:15px">Например</span><br>«Дейра за 180, клиенту 240, гарантия шесть месяцев»</div>
          <div class="v-g" style="background:var(--app-card);border-radius:28px;padding:6px 6px 6px 18px;min-height:56px;margin-bottom:8px"><span style="flex:1;color:var(--app-label-2);font-size:17px">Скажите или напишите</span><button class="v-round" style="background:#1c1c1e;color:#fff">${ic('mic', 20)}</button></div>`, { foot: '' });
      },
      steps: [{ say: 'Сказали: поля встали, проверьте', do: (page) => page.evaluate(() => {
        const { fill, row, m, ic } = V;
        fill(`<div class="v-g" style="font-size:15px;color:var(--app-label-2);gap:8px">${ic('mic', 18)}<span>Дейра за 180, клиенту 240, гарантия шесть месяцев</span></div><div class="v-card">${row('Делает', `Deira Gearbox Centre`)}${row('Платим', m(180))}${row('Клиенту', m(240))}${row('Гарантия', '6 мес.')}${row('Останется с VAT', `<span class="v-green">+${m(63)}</span>`)}</div>`);
      }) }],
    },
    {
      name: 'Шесть плиток', kind: 'look', fixes: [1, 3, 4],
      what: 'Вся услуга в шести крупных плитках. Каждая говорит одно и открывает своё. Прочерков нет.',
      plus: 'плитка «Готово к»: у отдельной услуги появляется свой срок, и он напомнит о себе в «Сегодня».',
      dom: () => {
        const { title, lean, fill, ic, m, pic } = V;
        title('GEAR OIL CHANGE'); lean();
        const t = (i, a, b, s = '') => `<button class="v-tile" style="text-align:left;${s}"><span class="v-g v-dim" style="gap:6px;font-size:14px">${i}${a}</span><b>${b}</b></button>`;
        fill(`<div class="v-grid">${t(ic('tag', 17), 'Клиенту с VAT', m(315), 'background:#1c1c1e;color:#fff')}${t('', 'Останется', `<span class="v-green">+${m(153.3)}</span>`)}${t(ic('wrench', 17), 'Делает', 'Мы сами')}${t(ic('drop', 17), 'Масло', '<span style="font-size:17px">ATF WS · 7 л</span><br><span class="v-warn" style="font-size:14px">на полке нет</span>')}${t(ic('day', 17), 'Готово к', 'сегодня 18:00')}${t(ic('ok', 17), 'Гарантия', '3 мес.')}</div>
          <img src="${pic()}" style="width:100%;height:112px;object-fit:cover;border-radius:20px;display:block"><div class="v-g" style="gap:8px"><button class="v-chip" style="background:var(--app-card)">${ic('pen', 17)} Название</button><button class="v-chip" style="background:var(--app-card)">VAT, скидка</button></div>`);
        for (const e of V.stack.querySelectorAll('.v-tile:first-child .v-dim, .v-tile:first-child i')) e.style.color = 'rgba(255,255,255,.7)';
      },
    },
    {
      name: 'Клиенту и себе', kind: 'place', fixes: [1, 3],
      what: 'Две стороны одной строки. «Клиенту»: что в смете и цена. «Себе»: кто делает, масло и что останется.',
      plus: 'цену можно менять при клиенте: на его стороне нет ни закупки, ни прибыли. Сейчас ему показывают только готовый заказ.',
      say: 'Сторона клиента',
      cut: { y: 410, h: 434 },
      dom: () => {
        const { title, lean, fill, row, m } = V;
        title('GEAR OIL CHANGE'); lean(false);
        V.side = (own, body) => fill(`<div class="v-seg" style="height:48px;border-radius:24px"><b class="${own ? '' : 'on'}" style="border-radius:21px">Клиенту</b><b class="${own ? 'on' : ''}" style="border-radius:21px">Себе</b></div><div class="v-card" style="min-height:212px">${body}</div>`);
        V.side(false, `${row('Описание', '7LTR ATF WS')}${row('Гарантия', '3 мес.')}${row('Цена', '<span class="v-field" style="width:128px;justify-content:flex-end">300<i>.00</i></span>')}${row('С VAT', `<span style="font-size:20px">${m(315)}</span>`)}`);
      },
      steps: [{ say: 'Коснулись «Себе»', do: (page) => page.evaluate(() => {
        const { row, m, ic } = V;
        V.side(true, `${row('Делаем', `${ic('wrench', 18)} сами`)}${row('Масло ATF WS', `7 л × ${m(22)}`)}${row('Расход с VAT', m(161.7))}${row('Останется', `<span class="v-green" style="font-size:20px">+${m(153.3)}</span>`)}`);
      }) }],
    },
    {
      name: 'Как в прошлый раз', kind: 'act', fixes: [2, 4],
      what: 'Вместо пустых полей — эта же услуга на других машинах. Касание берёт её целиком.',
      plus: 'из старого заказа переносится всё сразу: кто делал, сколько платили, цена и гарантия.',
      say: 'Открыли лист',
      cut: { y: 390, h: 454 },
      dom: () => {
        const { title, lean, fill, ic, m } = V;
        title('GEAR OIL CHANGE'); lean(false);
        const past = (car, who, day, sum) => `<div class="v-g" style="min-height:66px;padding:8px 16px;gap:12px"><div style="flex:1"><b>${car}</b><div class="v-dim" style="font-size:14px">${who} · ${day}</div></div><span class="v-sum">${m(sum)}</span><span style="color:var(--app-label-3)">${ic('go', 18)}</span></div>`;
        fill(`<div class="v-card">${[past('Nissan Qashqai', 'Мы сами', '17 дн. назад', 294), past('Toyota RAV4', 'Deira Gearbox', '31 дн. назад', 315), past('Honda CR-V', 'Deira Gearbox', '52 дн. назад', 336)].join('<div class="v-hr" style="margin-left:16px"></div>')}</div><button class="v-chip" style="width:100%;height:52px;border-radius:26px;background:var(--app-card);margin-bottom:6px">${ic('pen', 18)} Поставить свою цену</button>`, { foot: '' });
      },
      steps: [{ say: 'Коснулись RAV4: осталось сохранить', do: (page) => page.evaluate(() => {
        const { fill, row, m, ic } = V;
        fill(`<div class="v-g" style="gap:8px;font-size:15px;color:var(--app-label-2)">${ic('ok', 18)} Как у Toyota RAV4, 31 дн. назад</div><div class="v-card">${row('Делает', 'Deira Gearbox Centre')}${row('Платим', m(180))}${row('Клиенту с VAT', m(315))}${row('Гарантия', '3 мес.')}${row('Останется', `<span class="v-green">+${m(126)}</span>`)}</div>`);
      }) }],
    },
  ],
};
