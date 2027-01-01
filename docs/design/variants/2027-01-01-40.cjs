/* «10 вариантов» №40 (01/01/2027): лист «Предложения» — цены магазинов на одну деталь. Машина, магазины и цены — из №39, придуманные. Данные — только демо. */
const part = require('./2027-01-01-39.cjs');

async function open(page) {
  await part.open(page);
  await page.waitForTimeout(500);
  // the answers are three days old, as a part waits for the customer: the whole date stands in the table
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { addDays, nowIso } = await import('/src/domain/dates.ts');
    const id = localStorage.getItem('v.job');
    const o = await db.orders.get(id);
    const day = addDays(nowIso(), -3).slice(0, 10);
    if (o.asks[0].replies[0].at.startsWith(day)) return;
    await db.orders.update(id, { asks: o.asks.map((a) => ({ ...a, replies: a.replies.map((r) => ({ ...r, at: day + r.at.slice(10) })) })) });
  });
  await page.waitForTimeout(500);
  await page.locator('[data-line-tool="offers"]').click();
  await page.locator('.offers-table').waitFor();
}

/** Over №39's pieces: the offers' own screen — its title, its body; a row of a shop; back to the card. */
const tools = `${part.tools};
  (() => {
    const { ic, m, make, by, plus } = V;
    const screen40 = document.querySelector('.offers-screen');
    const body = screen40.querySelector('.line-offers');
    const title = (html) => { screen40.querySelector('.mantine-Modal-title').innerHTML = html; };
    const put = (html) => { body.classList.add('v'); body.innerHTML = html; };
    const days = { creek: '3 дня назад', falcon: '3 дня назад', union: '3 дня назад' };
    const say = { creek: 'Копия · на месте', falcon: 'Б/у · через час', union: 'Копия · Korea' };
    const wa = '<span class="v-wa" aria-label="WhatsApp">' + ic('chat', 20) + '</span>';
    /** A shop's row: who, what it is; what it asks, what the customer pays. */
    const line = (k, { on, right, lead = '', chat = true } = {}) => { const s = by[k]; return '<div class="v-ofr' + (on ? ' on' : '') + '">' + lead + '<div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:600;display:flex;align-items:center;gap:6px;white-space:nowrap">' + s.name + (on ? '<span class="v-green">' + ic('ok', 20) + '</span>' : '') + '</div><div class="v-dim" style="font-size:14px">' + say[k] + '</div></div>' + (right ?? '<div style="text-align:right"><div style="font-size:18px;font-weight:600">' + m(s.buy) + '</div><div class="v-dim" style="font-size:14px">клиенту ' + m(s.client) + '</div></div>') + (chat ? wa : '') + '</div>'; };
    const hush = document.createElement('style');
    hush.textContent = \`.v-ofr{display:flex;align-items:center;gap:12px;min-height:72px;padding:10px 0;border-bottom:.5px solid var(--app-hairline)} .v-ofr:last-child{border-bottom:0} .v-wa{width:44px;height:44px;margin-right:-10px;display:grid;place-items:center;color:var(--mantine-color-green-7);flex-shrink:0}
      .v-tick{width:28px;height:28px;border-radius:14px;box-shadow:inset 0 0 0 1.500px var(--app-label-3);display:grid;place-items:center;flex-shrink:0;color:#fff} .v-tick.on{background:#1c1c1e;box-shadow:none} .line-offers.v > .v-main{flex:none} .v-box{border-radius:22px;background:var(--app-canvas-2,#f2f2f7);padding:16px}\`;
    document.head.append(hush);
    /** The offers' screen away: the card of the part as it is under it. */
    const toCard = () => { screen40.closest('.mantine-Modal-root, [data-portal]')?.style.setProperty('display', 'none'); for (const o of document.querySelectorAll('.mantine-Modal-overlay')) if (o.compareDocumentPosition(screen40) & 4 && [...document.querySelectorAll('.mantine-Modal-overlay')].indexOf(o) > 0) o.style.display = 'none'; screen40.style.display = 'none'; };
    Object.assign(V, { screen40, body, title40: title, put40: put, line, wa, say40: say, toCard });
  })()`;

/** As tall as its words, at the thumb — not a screen with a half of it empty. */
const low = '.offers-screen{min-height:0!important;height:auto!important;margin-top:auto!important;align-self:flex-end}';

module.exports = {
  n: 40,
  title: 'Лист «Предложения»',
  page: 'Заказ · карточка детали · цены магазинов',
  route: '/',
  seed: part.seed,
  open,
  tools,
  el: '.offers-screen',
  now: 'Две вкладки, «Вариант», «Клиенту» и таблица из шести колонок. Тесно: дата заезжает под крестик. Ниже пусто.',
  cut: { y: 264, h: 580 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня: для выводов мало. Это весь экран заказа, сам лист отдельно не считался.',
      items: [
        { what: 'Строка позиции', n: 6 },
        { what: '«Заказать»', n: 2 },
        { what: '«Поставщики»', n: 2 },
        { what: '«Изменить цену»', n: 1 },
      ],
    },
    logic: [
      { bad: 'Колонки налезают: дата — на крестик, по-английски вид детали — на цену. «Тип детали» сдвинут от своей колонки.', fix: 'Две строки вместо шести колонок.' },
      { bad: 'Строки одинаковые, а касание разное. В «Истории» оно берёт цену, а «Из чатов» уводит в WhatsApp, и несохранённое в карточке пропадает без вопроса. Переход в чат вы просили в v1.93.', fix: 'Касание делает одно и то же. Чат — своей кнопкой.' },
      { bad: 'Крестик убирает ответ сразу, без «Отменить». Он мелкий.', fix: 'Убирать жестом, с «Отменить».' },
      { bad: 'Взяли цену, и ничего не сказано: надо закрыть и сохранить. А «Б/у» в описание детали не переходит.', fix: 'Видно, что стало. Вид идёт вместе с ценой.' },
      { bad: '«Клиенту» собирает все цены подряд: два «Aftermarket» за разные деньги, и не сказано почему.', fix: 'Отметить, что показать, и назвать марку.' },
    ],
    less: ['Шапку таблицы и кружок.', 'Полную дату: «3 дня назад» короче.', 'Вкладку «История»: покупки остаются, но ниже в том же списке.'],
  },
  variants: [
    {
      name: 'Касание берёт', kind: 'act', pick: true, fixes: [1, 2, 4], against: '«экран с таблицей… по нажатию на предложение переход к исходному сообщению WhatsApp» (v1.93). Здесь касание берёт цену, а в чат ведёт значок.',
      what: 'Один список без таблицы. Коснулись магазина — лист закрылся, цена уже в карточке. Чат открывает зелёный значок.',
      plus: 'вид детали приходит вместе с ценой: было AFTERMARKET, стало USED. Вернуть всё сразу — «Отменить» внизу.',
      say: 'Открыли «Предложения»', cut: { y: 22, h: 496 },
      dom: () => {
        const { title40, put40, line, m, ic } = V;
        title40('Предложения');
        put40(`<div>${line('falcon')}${line('creek', { on: true })}${line('union')}</div><div class="v-h" style="padding:4px 0 0;margin-bottom:-6px;font-size:14px">Раньше брали</div><div>${[['Creek', '24/11, X-Trail', 240], ['Marina', '02/09, X-Trail', 280]].map(([a, b, n]) => `<div class="v-ofr" style="min-height:50px;padding:4px 0"><b style="font-size:17px;font-weight:600">${a}</b><span class="v-dim" style="flex:1;font-size:14px">${b}</span><span style="font-size:18px;font-weight:600">${m(n)}</span></div>`).join('')}</div><div class="v-g" style="gap:8px"><button class="v-chip" style="flex:1;height:48px;border-radius:24px">${ic('plus', 18)} Своя цена</button><button class="v-chip" style="flex:1;height:48px;border-radius:24px">${ic('send', 18)} Клиенту</button></div>`);
      },
      steps: [{ say: 'Коснулись Falcon Used: карточка с его ценой', do: async (page) => {
        await page.evaluate(() => { V.toCard(); });
        await page.evaluate(async () => {
          const { sheet, toast } = V;
          const set = (el, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
          [...sheet.querySelectorAll('.supplier-row .chip-supplier')].find((x) => /Falcon/.test(x.textContent)).click();
          set(sheet.querySelector('textarea'), 'USED');
          set(sheet.querySelector('[data-sum="cost"] input'), '180.00');
          await new Promise((r) => setTimeout(r, 900));
          toast('Falcon Used · 180.00');
        });
      } }],
    },
    {
      name: 'Один ответ', kind: 'look', fixes: [1, 4], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Убрано почти всё. Приложение показывает одну цену, которую стоит взять, и кнопку. Остальные за одной строкой.',
      plus: 'говорит, почему она: копию сравнивает с копиями, а б/у — отдельно.',
      css: low,
      dom: () => {
        const { title40, put40, m, ic, wa } = V;
        title40('ALTERNATOR');
        put40(`<div style="padding:10px 0 4px"><div class="v-g v-sp"><div><div style="font-size:22px;font-weight:700">Creek</div><div class="v-dim" style="font-size:16px">Копия · есть на месте</div></div>${wa}</div>
          <div class="v-big" style="font-size:54px;margin:18px 0 6px">${m(250)}</div><div style="font-size:16px"><b class="v-green">Дешевле из двух копий.</b> Клиенту ${m(288.75)}</div></div>
          <button class="v-g v-sp" style="width:100%;min-height:52px;border-top:.5px solid var(--app-hairline);font-size:16px;margin-top:8px"><span>Ещё два ответа</span><span class="v-g v-dim" style="font-size:16px">б/у 180 · копия 310 ${ic('go', 18)}</span></button>
          <button class="v-main" style="margin:4px 0 14px">Взять 250.00</button>`);
      },
    },
    {
      name: 'Окно над карточкой', kind: 'place', fixes: [1, 2, 4], against: '«вместо раскрытия карточки снизу открывать полноценный отдельный экран с таблицей» (v1.93). Здесь снова маленькое окно.',
      what: 'Не экран, а окно по центру: три цены и карточка под ним. Коснулись цены — окно закрылось.',
      plus: 'под ценами видно, кто молчит (сейчас это в «Поставщиках»). Касание готовит напоминание.',
      css: '.offers-screen{position:fixed!important;left:24px!important;right:24px!important;top:210px!important;bottom:auto!important;width:auto!important;min-height:0!important;height:auto!important;border-radius:28px!important}',
      dom: () => {
        const { title40, put40, line, ic } = V;
        title40('Кто почём');
        put40(`<div>${line('falcon', { chat: false })}${line('creek', { chat: false, on: true })}${line('union', { chat: false })}</div><div class="v-g v-sp" style="margin:4px 0 14px;padding:10px 10px 10px 16px;border-radius:20px;background:var(--app-fill)"><div><b style="font-size:16px">Marina</b><div class="v-dim" style="font-size:14px">молчит, 3 дня</div></div><button class="v-chip" style="background:var(--app-card)">${ic('bell', 17)} Напомнить</button></div>`);
      },
    },
    {
      name: 'По видам', kind: 'look', fixes: [1, 4], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Не магазины, а выбор: оригинал, копия, б/у. В каждом крупно лучшая цена, касание берёт её.',
      plus: 'разница сказана словами: насколько один вид дешевле другого для клиента.',
      css: low,
      dom: () => {
        const { title40, put40, m, ic } = V;
        title40('ALTERNATOR');
        const g = (name, k, more, extra, on) => { const s = V.by[k]; return `<div class="v-box" style="${on ? 'box-shadow:inset 0 0 0 2px #1c1c1e;background:var(--app-card)' : ''}"><div class="v-g v-sp"><b style="font-size:18px">${name}</b>${on ? `<span class="v-g" style="font-size:15px;gap:4px">${ic('ok', 17)} взято</span>` : ''}</div><div class="v-g v-sp" style="align-items:flex-end;margin-top:8px"><div><div style="font-size:30px;font-weight:700;line-height:1.1">${m(s.client)}</div><div class="v-dim" style="font-size:14px">клиенту с VAT</div></div><div style="text-align:right"><b style="font-size:16px">${s.name}</b><div class="v-dim" style="font-size:14px">закупка ${m(s.buy)}</div></div></div>${more}${extra}</div>`; };
        put40(`<div class="v-g v-sp" style="min-height:56px;padding:0 16px;border-radius:22px;background:var(--app-fill)"><b style="font-size:18px">Оригинал</b><span class="v-g" style="font-size:16px;font-weight:600;gap:6px">${ic('send', 18)} Спросить</span></div>
          ${g('Копия', 'creek', `<div class="v-g v-sp" style="margin-top:12px;padding-top:12px;border-top:.5px solid var(--app-hairline);font-size:16px"><span>Union, Korea</span><span class="v-g">${m(357)}${ic('go', 17)}</span></div>`, '', true)}
          ${g('Б/у', 'falcon', '', `<div style="margin-top:12px;font-size:15px"><b class="v-green">Клиенту дешевле на ${m(63)}</b></div>`)}`);
      },
    },
    {
      name: 'Шкала цен', kind: 'look', fixes: [1, 4], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Самый смелый. Цены стоят на одной линии: слева дёшево, справа дорого. Касание точки показывает магазин.',
      plus: 'серая полоса — почём эту деталь брали раньше. Сразу видно, кто просит лишнее.',
      css: low,
      dom: () => {
        const { title40, put40, m, wa, plus } = V;
        title40('ALTERNATOR');
        const x = (n) => ((n - 160) / (330 - 160)) * 100;
        const dot = (n, name, on, up) => `<div style="position:absolute;left:${x(n)}%;top:50%;transform:translate(-50%,-50%);width:${on ? 34 : 26}px;height:${on ? 34 : 26}px;border-radius:20px;background:${on ? '#1c1c1e' : 'var(--app-card)'};box-shadow:${on ? '0 0 0 5px var(--app-card)' : 'inset 0 0 0 3px #1c1c1e'}"></div><div style="position:absolute;left:${x(n)}%;${up ? 'bottom:calc(50% + 30px)' : 'top:calc(50% + 30px)'};transform:translateX(-50%);text-align:center;white-space:nowrap"><div style="font-size:18px;font-weight:700">${n}</div><div class="v-dim" style="font-size:14px">${name}</div></div>`;
        put40(`<div class="v-box" style="padding:10px 18px 14px"><div style="position:relative;height:210px"><div style="position:absolute;left:0;right:0;top:50%;height:4px;margin-top:-2px;border-radius:2px;background:var(--app-label-3)"></div><div style="position:absolute;left:${x(230)}%;width:${x(280) - x(230)}%;top:50%;height:30px;margin-top:-15px;border-radius:15px;background:#c9ccd3"></div>${dot(180, 'Falcon, б/у')}${dot(250, 'Creek', true, true)}${dot(310, 'Union')}</div><div class="v-g" style="font-size:15px;gap:8px"><b style="width:22px;height:14px;border-radius:7px;background:#c9ccd3"></b><span>раньше брали за 230–280</span></div></div>
          <div class="v-ofr" style="border:0;min-height:64px"><div style="flex:1"><div style="font-size:22px;font-weight:700">Creek</div><div class="v-dim" style="font-size:15px">Копия · есть на месте</div></div>${wa}</div>
          <div class="v-g v-sp" style="font-size:17px;padding-bottom:12px"><span>Клиенту <b>${m(288.75)}</b></span><span>Останется <b>${plus(26.25)}</b></span></div><button class="v-main">Взять 250.00</button>`);
      },
    },
    {
      name: 'Отметить для клиента', kind: 'act', fixes: [1, 5], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Отметили галочкой, что показать клиенту. Внизу — сколько выбрано. Остальные цены останутся у вас.',
      plus: 'одну можно пометить «советуем», а у копий назвать марку. Клиент видит разницу, а не два «Aftermarket».',
      say: 'Отметили две', cut: { y: 404, h: 440 },
      css: low,
      dom: () => {
        const { title40, put40, line, ic } = V;
        title40('Предложения');
        const t = (on) => `<span class="v-tick${on ? ' on' : ''}">${on ? ic('ok', 17) : ''}</span>`;
        put40(`<div>${line('falcon', { lead: t(false) })}${line('creek', { lead: t(true) })}${line('union', { lead: t(true) })}</div><button class="v-main" style="margin-top:6px">${ic('send', 19)} Показать клиенту · 2</button>`);
      },
      steps: [{ say: 'Клиент получит вот что. Отправляете вы', do: (page) => page.evaluate(() => {
        const { title40, put40, m, ic } = V;
        title40('Клиенту');
        const o = (n, a, b, sum, star) => `<div class="v-g" style="padding:12px 0;gap:12px;align-items:flex-start;${n > 1 ? 'border-top:.5px solid rgba(0,0,0,.12)' : ''}"><b style="font-size:17px">${n}</b><div style="flex:1"><b style="font-size:17px">${a}</b><div style="font-size:15px;opacity:.7">${b}</div>${star ? `<span class="v-g" style="display:inline-flex;gap:4px;margin-top:6px;font-size:14px;font-weight:600">${ic('star', 15)} We recommend</span>` : ''}</div><b style="font-size:17px">${m(sum)}</b></div>`;
        put40(`<div style="border-radius:20px;padding:14px 16px 6px;background:color-mix(in srgb,var(--mantine-color-green-6) 11%,var(--app-card))"><div style="font-size:16px;padding-bottom:4px">ALTERNATOR, Nissan X-Trail:</div>${o(1, 'Aftermarket', 'In stock', 288.75, true)}${o(2, 'Aftermarket, Korea', 'Another brand', 357)}</div><button class="v-main" style="margin-top:10px">${ic('eye', 19)} Проверить и отправить</button>`);
      }) }],
    },
    {
      name: 'Смахнуть', kind: 'act', fixes: [1, 2, 3], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Ни кружков, ни крестиков. Строку ведут вправо — взять, влево — убрать. Касание просто открывает слова магазина.',
      plus: 'убранные не пропадают: они внизу одной строкой, и их можно вернуть.',
      say: 'Ведёте Union влево', cut: { y: 404, h: 440 },
      css: low,
      dom: () => {
        const { title40, put40, line, ic } = V;
        title40('Предложения');
        put40(`<div>${line('falcon', { chat: false })}${line('creek', { chat: false, on: true })}<div style="position:relative;margin:0 -16px;overflow:hidden;background:#48484a;min-height:72px"><span class="v-g" style="position:absolute;right:18px;top:0;bottom:0;color:#fff;font-weight:600;font-size:16px">${ic('x', 19)} Убрать</span><div style="position:relative;transform:translateX(-112px);background:var(--app-card);padding:0 16px">${line('union', { chat: false })}</div></div></div>`);
      },
      steps: [{ say: 'Отпустили: строка внизу, есть «Отменить»', do: (page) => page.evaluate(() => {
        const { put40, line, ic } = V;
        put40(`<div>${line('falcon', { chat: false })}${line('creek', { chat: false, on: true })}<div class="v-g v-sp" style="min-height:56px;font-size:16px;border-top:.5px solid var(--app-hairline);margin-top:-1px"><span class="v-dim" style="font-size:16px">Убранные · 1</span><span class="v-dim">${ic('down', 18)}</span></div></div><div style="height:58px"></div>`);
        V.toast('Union убран');
      }) }],
    },
    {
      name: 'Сторговаться', kind: 'act', fixes: [1, 2], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Касание строки берёт цену. Кнопка «Дешевле?» готовит магазину вопрос с суммой, отправляете вы.',
      plus: 'сумма готова сама: почём этот магазин продавал раньше, а если не продавал — чуть ниже названной.',
      say: 'Открыли «Предложения»', cut: { y: 404, h: 440 },
      css: low,
      dom: () => {
        const { title40, put40, by, m, say40 } = V;
        title40('Предложения');
        const r = (k) => `<div class="v-ofr" style="min-height:86px"><div style="flex:1"><div class="v-g" style="gap:10px"><b style="font-size:17px">${by[k].name}</b></div><div class="v-dim" style="font-size:14px">${say40[k]}</div></div><div style="font-size:19px;font-weight:600">${m(by[k].buy)}</div><button class="v-chip" style="padding:0 13px">Дешевле?</button></div>`;
        put40(`<div>${r('falcon')}${r('creek')}${r('union')}</div>`);
      },
      steps: [{ say: 'Коснулись «Дешевле?» у Creek', do: (page) => page.evaluate(() => {
        const { title40, put40, m, ic } = V;
        title40('Creek · 250.00');
        put40(`<div class="v-g" style="gap:8px">${[['240', 'как раньше', 1], ['235', '−6 %'], ['225', '−10 %']].map(([a, b, on]) => `<button style="flex:1;height:68px;border-radius:18px;${on ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-fill)'}"><b style="font-size:20px">${a}</b><br><span style="font-size:13px;opacity:.8">${b}</span></button>`).join('')}</div>
          <div style="margin:8px 0;padding:14px 16px;border-radius:20px 20px 4px 20px;background:color-mix(in srgb,var(--mantine-color-green-6) 11%,var(--app-card));font-size:17px;line-height:1.4">ALTERNATOR, Nissan X-Trail 2019.<br>Last time it was 240 from you. Can you do <b>240</b> now?</div>
          <div class="v-g v-sp" style="font-size:16px;padding:4px 4px 10px"><span>Сэкономите с VAT</span><b class="v-green">${m(10.5)}</b></div><button class="v-main">${ic('eye', 19)} Проверить и отправить</button>`);
      }) }],
    },
    {
      name: 'Примерить', kind: 'place', fixes: [1, 2, 4], against: '«отдельный экран с таблицей» (v1.93). Здесь лист снизу и без таблицы.',
      what: 'Сверху — деньги детали, внизу у пальца — магазины. Коснулись магазина, и верх пересчитался. Кнопка одна.',
      plus: 'видно, как выбор изменит весь заказ, ещё до того, как цену взяли.',
      css: low,
      dom: () => {
        const { title40, put40, line, m, ic, by } = V;
        title40('ALTERNATOR');
        const s = by.falcon;
        const was = (a, b, c, big) => `<div class="v-g v-sp" style="min-height:${big ? 56 : 46}px;font-size:17px"><span>${a}</span><span class="v-g" style="gap:8px"><span class="v-dim" style="font-size:16px">${b}</span><span class="v-dim">${ic('go', 16)}</span><b style="font-size:${big ? 24 : 19}px;min-width:${big ? 104 : 84}px;text-align:right">${c}</b></span></div>`;
        const r = (k) => line(k, { chat: true, lead: `<span class="v-tick${k === 'falcon' ? ' on' : ''}">${k === 'falcon' ? ic('ok', 17) : ''}</span>` });
        put40(`<div class="v-box">${was('Закупка', m(250), m(s.buy))}${was('Клиенту с VAT', m(288.75), m(s.client))}${was('Останется', m(26.25), V.plus(s.left))}<div class="v-hr" style="margin:6px 0"></div>${was('Весь заказ', m(598.5), m(535.5), true)}</div><div>${r('falcon')}${r('creek')}${r('union')}</div><button class="v-main" style="flex:none">Взять Falcon Used · 180.00</button>`);
      },
    },
    {
      name: 'Та же таблица, ровно', kind: 'look', fixes: [1, 3],
      what: 'Близко к нынешнему: три колонки вместо шести, ничего не налезает. Марка рядом с видом. Убирают удержанием строки.',
      plus: 'рядом с ценой видно, почём тот же магазин продавал эту деталь раньше: дороже стало или нет.',
      dom: () => {
        const { title40, put40, by, m, ic, wa } = V;
        title40('Предложения');
        const r = (k, name, kind, old) => `<div class="v-tb${k === 'creek' ? ' on' : ''}"><div><b>${by[k].name}</b><span>3 дня назад</span></div><div><em>${name}</em><span>${kind}</span></div><div style="text-align:right"><b>${m(by[k].buy)}</b>${old}</div>${wa}</div>`;
        put40(`<div class="v-tb v-th"><div>Магазин</div><div>Деталь</div><div style="text-align:right">Закупка</div><span></span></div>${r('falcon', 'Б/у', 'через час', '<span>не брали</span>')}${r('creek', 'Копия', 'на месте', '<span style="color:var(--mantine-color-orange-7)">было 240, +10</span>')}${r('union', 'Копия', 'Korea', '<span>не брали</span>')}
          <div class="v-g" style="gap:8px;margin-top:12px"><button class="v-chip" style="flex:1;height:50px;border-radius:25px">${ic('plus', 18)} Своя цена</button><button class="v-chip v-on" style="flex:1;height:50px;border-radius:25px">${ic('send', 18)} Клиенту</button></div>`);
      },
      css: low + '.v-tb{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr) minmax(0,1.15fr) 40px;gap:8px;align-items:center;min-height:68px;padding:8px 0 8px 12px;margin:0 -12px;border-bottom:.5px solid var(--app-hairline)} .v-tb b{font-size:16px;font-weight:600;display:block;white-space:nowrap} .v-tb b .v-n{display:inline;font-size:18px;color:inherit} .v-tb em{font-style:normal;font-size:16px;display:block} .v-tb span{font-size:13px;color:var(--app-label-2);display:block;white-space:nowrap} .v-tb .v-wa{display:grid;color:var(--mantine-color-green-7);margin:0} .v-tb.on{background:color-mix(in srgb,var(--mantine-color-green-6) 9%,transparent);border-radius:16px} .v-th{min-height:36px;font-size:14px;font-weight:600;color:var(--app-label-2)}',
    },
  ],
};
