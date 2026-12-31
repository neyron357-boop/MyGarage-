/* «10 вариантов» №24 (31/12/2026): ряд «Кто делает» в карточке услуги — «Найти» и чипы подрядчиков. Данные — только демо. */
const sheet = require('./2026-12-31-23.cjs');

/** Over the sheet's pieces: the row itself. The rest of the card stays as it is. */
const rowTools = `${sheet.tools};
  (() => {
    const chips = V.sheet.querySelector('.supplier-chip-row');
    const group = chips.closest('.ios-group');
    group.classList.add('v');
    const toolbar = V.sheet.querySelector('.line-tools');
    const price = V.sheet.querySelector('.price-block');
    /** What we pay and the customer's price, put as a tap would put them. */
    const set = (cost, sale, inAll, total, left, pct) => {
      const put = (label, v) => { const e = price.querySelector('[aria-label="' + label + '"]'); if (e) { e.style.display = 'none'; e.insertAdjacentHTML('afterend', '<span style="display:flex;align-items:center;height:38px;border-radius:12px;background:var(--app-fill);padding:0 8px;font-size:17px;font-weight:600">' + v.toFixed(2) + '</span>'); } };
      put('Платим за шт.', cost); put('Цена клиенту за шт.', sale);
      const r = price.querySelectorAll('.pb-res-value'); const n = price.querySelectorAll('.pb-results .line-sum-note');
      r[0].innerHTML = '<span class="v">' + V.m(inAll) + '</span>'; r[1].innerHTML = '<span class="v">' + V.m(total) + '</span>'; r[2].innerHTML = '<span class="v v-green">+' + V.m(left) + '</span>'; r.forEach((e) => { e.firstChild.style.fontSize = '16px'; });
      n[0].textContent = 'VAT ' + (inAll - cost).toFixed(2); n[1].textContent = 'VAT ' + (total - sale).toFixed(2); n[2].textContent = 'маржа ' + pct + ' %';
    };
    const face = (a, dark) => '<span style="width:40px;height:40px;border-radius:12px;flex-shrink:0;display:grid;place-items:center;font-size:15px;font-weight:700;background:' + (dark ? '#1c1c1e;color:#fff' : 'var(--app-fill)') + '">' + a + '</span>';
    Object.assign(V, { chips, group, toolbar, price, set, face });
  })()`;

module.exports = {
  n: 24,
  title: 'Ряд «Кто делает»',
  page: 'Заказ · лист «Услуга»',
  route: '/',
  seed: sheet.seed,
  open: sheet.open,
  tools: rowTools,
  el: '.line-sheet .ios-group:has(.supplier-chip-row)',
  now: 'Слова, «Найти» и чипы в одну строку. Видно одно имя и край второго. Больше про подрядчика ничего.',
  cut: { y: 370, h: 474 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, это один день. Для выводов мало: в этом ряду касаний ещё нет.',
      items: [
        { what: '«Найти»', n: 0 },
        { what: 'Чипы подрядчиков', n: 0 },
        { what: '× в листах заказа, для сравнения', n: 10 },
      ],
    },
    logic: [
      { bad: '«Мы сами» выбрать нельзя. Пустой ряд значит и «делаем сами», и «ещё не решили».', fix: 'Свой ответ для своей работы.' },
      { bad: 'Чипы не смотрят, какая услуга. На замену масла предлагают шиномонтаж на выезде и радиаторы.', fix: 'Первыми те, кто такую работу уже делал.' },
      { bad: 'Рядом с именем нет ни цены, ни телефона. Карточка подрядчика открывается, только если подержать чип.', fix: 'Прошлая цена и звонок на виду.' },
      { bad: 'Выбрали подрядчика, а «Платим» так и осталось пустым, хотя он уже делал эту работу.', fix: 'Касание по имени ставит прошлую цену.' },
      { bad: 'Когда вернут, не спросили. У «Работы» день возврата есть, у «Услуги» нет.', fix: 'Спросить день сразу после имени.' },
    ],
    less: ['Чипы тех, кто такой работы не делал.', 'Весь ряд, пока работа своя.', '«Найти» первой кнопкой: поиск нужен, когда своих не хватило.'],
  },
  variants: [
    {
      name: 'Мы или они', kind: 'act', fixes: [1, 2],
      what: 'Вместо чипов два слова. «Мы сами» стоит сразу. Имена появляются, только когда выбрали «На стороне».',
      plus: 'тут же отмечают механика. Сейчас так можно только у «Работы», а кто делал услугу, в заказе не остаётся.',
      say: 'Своя работа, механик отмечен',
      dom: () => {
        const { group, ic } = V;
        V.who = (out, rest) => { group.innerHTML = `<div style="padding:12px 16px 14px"><div class="v-seg"><b class="${out ? '' : 'on'}">${ic('wrench', 17)} Мы сами</b><b class="${out ? 'on' : ''}">${ic('shop', 17)} На стороне</b></div><div class="v-g" style="gap:8px;margin-top:10px">${rest}</div></div>`; };
        V.who(false, `<button class="v-chip v-on">${ic('ok', 16)} Механик 1</button><button class="v-chip">Механик 2</button>`);
      },
      steps: [{ say: 'Коснулись «На стороне»', do: (page) => page.evaluate(() => V.who(true, `<button class="v-chip">Deira Gearbox</button><button class="v-chip">Другой ${V.ic('go', 16)}</button>`)) }],
    },
    {
      name: 'Один, кто подходит', kind: 'look', fixes: [2, 3],
      what: 'Почти всё убрано. В ряду один подрядчик: тот, кто уже делал именно это. Остальные за стрелкой.',
      plus: 'приложение само находит его по прошлым заказам и пишет, сколько он взял и когда.',
      dom: () => {
        const { group, ic, face, m } = V;
        group.innerHTML = `<div class="v-g" style="padding:10px 8px 10px 12px;gap:12px">${face('DG')}<div class="v-body"><div style="font-weight:600">Deira Gearbox</div><div class="v-dim" style="font-size:14px;white-space:nowrap">${m(180)} · 31 дн.</div></div><button class="v-chip">Отдать</button><button style="width:32px;height:44px;display:grid;place-items:center;color:var(--app-label-2)">${ic('down', 20)}</button></div>`;
      },
    },
    {
      name: 'Табличка', kind: 'look', fixes: [1, 2, 3], against: 'вся карточка на одном экране (v1.44). Чтобы лист влез, убрана плитка «В архив».',
      what: 'Вместо ленты вбок три строки: мы сами, тот, кто это уже делал, и поиск другого. Цены стоят столбиком.',
      plus: 'видно, во что обойдётся каждый ответ: своё масло или чужая работа целиком.',
      css: '.line-sheet .line-tools { display: none !important }',
      dom: () => {
        const { group, ic, m, title } = V;
        const l = (on, a, b, c) => `<div class="v-g" style="min-height:56px;padding:6px 16px;gap:12px"><span style="width:24px;height:24px;border-radius:12px;display:grid;place-items:center;flex-shrink:0;${on ? 'background:#1c1c1e;color:#fff' : 'box-shadow:inset 0 0 0 1.500px var(--app-label-3)'}">${on ? ic('ok', 15) : ''}</span><div class="v-body"><b style="font-weight:600">${a}</b><div class="v-dim" style="font-size:14px">${b}</div></div><span class="v-sum">${c}</span></div>`;
        group.innerHTML = [l(true, 'Мы сами', 'масло 7 л × 22', m(154)), l(false, 'Deira Gearbox Centre', 'делал 2 раза, 31 дн. назад', m(180)), l(false, 'Другой подрядчик', 'найти или добавить', `<span style="color:var(--app-label-3)">${ic('find', 20)}</span>`)].join('<div class="v-hr" style="margin-left:52px"></div>');
      },
    },
    {
      name: 'Спросить нескольких', kind: 'act', fixes: [4],
      what: 'Касание не выбирает, а отмечает. Отметили двух или трёх — появилась кнопка «Спросить».',
      plus: 'запрос цены подрядчикам, как у запчастей. Текст готов, уходит только после вашей проверки.',
      cut: { y: 370, h: 474 },
      say: 'Отметили двоих',
      dom: () => {
        const { group, ic } = V;
        group.innerHTML = `<div style="padding:12px 16px 14px"><div class="v-g v-sp" style="margin-bottom:10px"><span style="font-size:17px">Кто делает</span><button class="v-chip">${ic('send', 17)} Спросить · 2</button></div><div class="v-g" style="gap:8px;overflow:hidden;margin-right:-16px"><button class="v-chip" style="box-shadow:inset 0 0 0 1.500px #1c1c1e">${ic('ok', 16)} Deira Gearbox</button><button class="v-chip" style="box-shadow:inset 0 0 0 1.500px #1c1c1e">${ic('ok', 16)} Rashid Diesel</button><button class="v-chip">Creek Radiator</button></div></div>`;
      },
      steps: [{ say: '«Спросить»: сначала проверка', do: (page) => page.evaluate(() => {
        const { title, lean, fill, ic, face } = V;
        title('Проверить и отправить'); lean(false);
        const to = (a, n) => `<div class="v-g" style="min-height:58px;padding:6px 16px;gap:12px">${face(a)}<b style="font-weight:600;flex:1">${n}</b><span style="color:var(--app-label-3)">${ic('x', 18)}</span></div>`;
        fill(`<div class="v-card v-pad" style="font-size:16px;line-height:1.45">Hello, how much for GEAR OIL CHANGE?<br>Nissan X-Trail 2019<br>ATF WS, 7 LTR</div><div class="v-card">${to('DG', 'Deira Gearbox Centre')}<div class="v-hr" style="margin-left:68px"></div>${to('RD', 'Rashid Diesel Works')}</div>`, { foot: `${ic('send', 19)} Отправить двоим` });
      }) }],
    },
    {
      name: 'Рядом с названием', kind: 'place', fixes: [3],
      what: 'Ряда внизу нет. Кто делает, написано прямо под названием услуги: это её часть, а не приписка.',
      plus: 'звонок и чат с подрядчиком тут же. Не надо держать чип, чтобы открыть его карточку.',
      cut: { y: 200, h: 420 },
      dom: () => {
        const { group, sheet, make, ic, face } = V;
        group.remove();
        sheet.querySelector('.detail-row').after(make(`<div class="v v-g" style="padding:10px 16px 12px;gap:10px;border-top:.5px solid var(--app-hairline)">${face('DG')}<div class="v-body"><b style="font-weight:600">Deira Gearbox</b><div class="v-dim" style="font-size:14px">на стороне</div></div><button class="v-round">${ic('chat', 20)}</button><button class="v-round">${ic('call', 20)}</button><span style="color:var(--app-label-3)">${ic('down', 20)}</span></div>`));
      },
    },
    {
      name: 'Прямо в «Платим»', kind: 'place', pick: true, fixes: [2, 3, 4],
      what: 'Кому и сколько платим — один вопрос. Имена стоят над полем «Платим», вместе с прошлой ценой. Отдельного ряда нет.',
      plus: 'касание по имени ставит и подрядчика, и его прошлую цену, и цену клиенту с вашей наценкой.',
      cut: { y: 370, h: 474 },
      say: 'Денежный блок: имена сверху',
      dom: () => {
        const { group, price, make, ic, m } = V;
        group.remove();
        V.top = (on) => { price.querySelector('.v-top')?.remove(); price.prepend(make(`<div class="v v-g v-top" style="padding:12px 0 4px 16px;gap:8px;overflow:hidden"><button class="v-chip ${on ? '' : 'v-on'}">Сами</button><button class="v-chip ${on ? 'v-on' : ''}">${on ? ic('ok', 16) : ''} Deira Gearbox <span style="font-weight:500;opacity:.7">180</span></button><button class="v-chip">${ic('find', 17)}</button></div>`)); };
        V.top(false);
      },
      steps: [{ say: 'Коснулись Deira: 180 и 234 встали сами', do: (page) => page.evaluate(() => { V.top(true); V.set(180, 234, 189, 245.7, 56.7, 23); }) }],
    },
    {
      name: 'Визитки', kind: 'look', fixes: [2, 3],
      what: 'Самый смелый. Вместо чипов крупные карточки, их листают вбок. На каждой всё, чтобы решить. Плитка «В архив» ушла: строку проводят вправо.',
      plus: 'за сколько дней он обычно возвращает машину. Считается по вашим прошлым заказам.',
      css: '.line-sheet .line-tools { display: none !important }',
      dom: () => {
        const { group, ic, face, m } = V;
        group.style.cssText = 'background:none;border-radius:0;overflow:visible';
        const card = (a, n, sub, p, d) => `<div class="v-card" style="width:264px;flex-shrink:0;padding:14px"><div class="v-g" style="gap:10px">${face(a)}<div class="v-body"><b style="font-size:16px;white-space:nowrap">${n}</b><div class="v-dim" style="font-size:14px">${sub}</div></div></div><div class="v-g" style="margin:12px 0;gap:0"><div style="flex:1"><div class="v-dim">Взял</div><b style="font-size:18px">${p}</b></div><div style="flex:1"><div class="v-dim">Возвращает</div><b style="font-size:18px">${d}</b></div></div><div class="v-g" style="gap:8px"><button class="v-chip" style="flex:1">Отдать</button><button class="v-round">${ic('chat', 20)}</button><button class="v-round">${ic('call', 20)}</button></div></div>`;
        group.innerHTML = `<div class="v-g" style="gap:10px;margin-right:-20px;overflow:hidden">${card('DG', 'Deira Gearbox Centre', 'масло АКПП, 2 раза', m(180), 'за 1 день')}${card('RD', 'Rashid Diesel Works', 'не делал', '—', '—')}</div>`;
      },
    },
    {
      name: 'Ряда нет', kind: 'place', fixes: [1, 2],
      what: 'Своя работа — ряда просто нет. Отдаёте — касаетесь плитки «На стороне» внизу, как у «Работы».',
      plus: 'коснулись плитки — уже стоит тот, кому вы отдавали эту работу в прошлый раз.',
      cut: { y: 370, h: 474 },
      dom: () => {
        const { group, toolbar, make, ic } = V;
        group.remove();
        const t = toolbar.querySelector('.line-tool');
        const out = t.cloneNode(true);
        out.querySelector('.line-tool-icon').innerHTML = ic('shop', 21);
        out.querySelector('.line-tool-label').textContent = 'На стороне';
        toolbar.prepend(out);
      },
      say: 'Делаем сами: ряда нет',
      steps: [{ say: 'Коснулись «На стороне»', do: (page) => page.evaluate(() => {
        const { toolbar, make, ic, face, m } = V;
        toolbar.firstElementChild.style.cssText = 'background:#1c1c1e;color:#fff';
        toolbar.after(make(`<div class="v v-card v-g" style="padding:8px 8px 8px 12px;gap:12px">${face('DG')}<div class="v-body"><b style="font-weight:600">Deira Gearbox</b><div class="v-dim" style="font-size:14px">раньше взял ${m(180)}</div></div><button class="v-chip">Другой ${ic('go', 16)}</button></div>`));
      }) }],
    },
    {
      name: 'Запомнить', kind: 'act', fixes: [2, 4],
      what: 'Ближе всего к нынешнему: те же чипы, но с прошлой ценой, и подходящие стоят первыми.',
      plus: 'выбрали — приложение предлагает запомнить. Дальше эта услуга сразу идёт к нему, без вопросов.',
      say: 'Чипы с прошлой ценой',
      dom: () => {
        const { chips, ic } = V;
        chips.innerHTML = `<button class="v-chip">Deira Gearbox <span style="font-weight:500;color:var(--app-label-2)">180</span></button><button class="v-chip">Rashid Diesel</button>`;
        V.group.querySelector('.label').style.minWidth = '0';
      },
      steps: [{ say: 'Выбрали Deira', do: (page) => page.evaluate(() => {
        const { chips, group, ic, make, set } = V;
        set(180, 234, 189, 245.7, 56.7, 23);
        chips.innerHTML = `<button class="v-chip v-on">${ic('ok', 16)} Deira Gearbox</button><button class="v-chip">${ic('find', 17)}</button>`;
        group.append(make(`<div class="v-g v-sp" style="padding:8px 12px 10px 16px;border-top:.5px solid var(--app-hairline)"><span style="font-size:15px">Всегда отдавать сюда?</span><span class="v-g" style="gap:6px"><button class="v-chip">Да</button><button style="width:40px;height:44px;display:grid;place-items:center;color:var(--app-label-2)">${ic('x', 18)}</button></span></div>`));
      }) }],
    },
    {
      name: 'Отдать до дня', kind: 'act', fixes: [5],
      what: 'Выбрали, кому, — ряд сразу спрашивает, когда вернут. Потом одна строка: кто и к какому дню.',
      plus: 'снимок машины перед отдачей. Вернулась с царапиной — видно, что было до.',
      say: 'Выбрали Deira: когда вернут?',
      dom: () => {
        const { group, ic, face } = V;
        group.innerHTML = `<div style="padding:12px 16px 14px"><div class="v-g" style="gap:12px;margin-bottom:12px">${face('DG')}<b style="flex:1;font-weight:600">Deira Gearbox Centre</b><span style="color:var(--app-label-2)">${ic('x', 18)}</span></div><div class="v-g" style="gap:8px"><button class="v-chip" style="flex:1">Сегодня</button><button class="v-chip" style="flex:1">Завтра</button><button class="v-chip" style="flex:1">2 дня</button><button class="v-round">${ic('day', 19)}</button></div></div>`;
      },
      steps: [{ say: 'Коснулись «Завтра»', do: (page) => page.evaluate(() => {
        const { group, ic, face } = V;
        group.innerHTML = `<div class="v-g" style="padding:10px 12px;gap:12px">${face('DG')}<div class="v-body"><b style="font-weight:600;white-space:nowrap">Deira Gearbox</b><div class="v-dim v-g" style="font-size:14px;gap:5px">${ic('bell', 15)} вернут завтра</div></div><button class="v-chip">${ic('cam', 18)} Фото до</button></div>`;
      }) }],
    },
  ],
};
