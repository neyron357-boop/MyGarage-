/*
 * №33 — заказ, лист «Заказать»: детали, кому, когда, оплата, «да» механика, клиента и владельца.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-33.cjs   Машина, клиент, магазины и суммы — придуманные.
 * Нужно соседнее описание 2027-01-01-32.cjs: из него заказ, WhatsApp и общие части.
 */
const { madeJob, playWa, kit } = require('./2027-01-01-32.cjs');
let job = '';

async function open(page) {
  await page.locator('.screen[data-role="top"] .job-lines').first().waitFor();
  await playWa(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { const r = document.querySelector('.screen[data-role="top"]'); (r.querySelector('.add-extras [aria-label="Заказать"]') ?? r.querySelector('[data-part-act="buy"]')).click(); });
  await page.locator('.buy-sheet [data-buy-steps]').waitFor();
}

/** The sheet's own parts: who has said «да», a row «word · value ›». Written after the shared kit. */
const tools = `(${kit.toString()})(); (${(() => {
  const { icon, tick } = window.V;
  const dot = (s) => (s === 'ok' ? `<span class="v-tick" style="background:#34c759;border-color:#34c759;color:#fff">${icon.ok.replace(/18/g, '14')}</span>` : s === 'wait' ? `<span style="color:#f08c00;width:22px;height:22px;display:grid;place-items:center;flex-shrink:0">${icon.clock.replace(/"20"/g, '"24"')}</span>` : tick(0));
  const step = (s, name, sub, right = '') => `<div class="v-r" style="--v-in:50px;min-height:60px">${dot(s)}<span class="v-b"><span class="v-t" style="display:block${s === 'no' ? ';color:var(--app-label-2);font-weight:500' : ''}">${name}</span><span class="v-s" style="display:block;white-space:nowrap">${sub}</span></span>${right}</div>`;
  const pick = (word, value, more = '') => `<button class="v-r" style="--v-in:16px;min-height:52px;${more}"><span class="v-b" style="font-size:16px">${word}</span><span class="v-d v-f" style="gap:6px;font-size:16px;white-space:nowrap">${value}<span style="opacity:.6;display:inline-flex">${icon.go}</span></span></button>`;
  const trio = (client = 'wait', owner = 'no') => step('ok', 'Механик', 'можно заказывать') + step(client, 'Клиент', client === 'ok' ? `устно · ${window.V.at(0)}` : 'смета уже 4 ч, молчит') + step(owner, 'Владелец', owner === 'ok' ? `да · ${window.V.at(0)}` : owner === 'wait' ? `спросили в ${window.V.at(0)}` : 'после клиента');
  Object.assign(window.V, { dot, step, pick, trio });
}).toString()})()`;

const Q = (f) => async (page) => { await page.evaluate(f); };

module.exports = {
  n: 33,
  title: 'Лист «Заказать»',
  page: 'Заказ · закупка деталей у магазинов',
  get route() { return `/orders/${job || 'new'}`; },
  el: '.buy-sheet',
  seed: async (page) => {
    job = await madeJob(page, 'buy');
    await page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); const now = new Date().toISOString(); await db.partChecks.put({ id: 'setup', since: now, updatedAt: now }); });
  },
  open,
  tools,
  now: 'Клиент ещё не согласен, но это в самом низу. Сверху — магазины, когда и оплата.',
  wait: 3000,
  cut: { y: 8, h: 828 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Считали весь экран заказа, нажатия внутри листа отдельно не видны.',
      items: [
        { what: 'Строка детали', n: 6 },
        { what: 'Открыли «Поставщики»', n: 2 },
        { what: 'Открыли «Заказать»', n: 2 },
      ],
    },
    logic: [
      { bad: 'Чёрная кнопка «Клиент согласен?» ничего не отмечает, только мигает строкой «Клиент». Настоящие кнопки — «Скрин» и «Устно».', fix: 'Главная кнопка сама делает следующий шаг.' },
      { bad: 'Без «да» клиента заказать нельзя, а эта строка в самом низу, после магазинов, срока и оплаты.', fix: 'Чего не хватает до заказа — видно первым.' },
      { bad: 'Механик, когда он включён, стоит первым, а проверяется последним: «Запросить подтверждение» внизу — только после «да» владельца.', fix: 'Механик — первый и на экране, и на деле.' },
      { bad: 'Оплата одна на оба магазина. В кассе 249.57: на 189.00 хватает, но «Наличные» закрыты для всего.', fix: 'Оплата и срок — у каждого магазина свои.' },
    ],
    less: ['«Ни одной» у деталей: одно касание снимает строку.', 'Чипы всех магазинов: «Кто предложил» уже выбран, остальные — за касанием.', '«за шт. · без VAT» в заголовке: внизу и так сумма с VAT.'],
  },
  variants: [
    {
      name: 'Сначала «да»', kind: 'look', fixes: [1, 2, 3],
      what: 'Тот же лист, порядок обратный. Сверху, кто должен сказать «да»: механик, клиент, владелец. Детали, срок и оплата — строками ниже.',
      plus: 'говорит, до какого часа надо заказать, чтобы детали были сегодня.',
      dom: () => {
        const { sheet, trio, pick, m } = V;
        const p = (a, b, s) => `<div class="v-r" style="--v-in:16px;min-height:56px"><span class="v-b"><span class="v-t" style="display:block">${a}</span><span class="v-s">${b}</span></span>${m(s)}</div>`;
        sheet('', `<div class="v-card">${trio()}</div><div class="v-h">2 магазина <span>с VAT</span></div><div class="v-card">${p('Crescent Korean', 'FRONT LOWER ARM, STABILIZER LINK × 2', 325.5)}${p('Pearl Coast', 'ENGINE MOUNTING', 189)}</div>
          <div class="v-card">${pick('Когда', 'Сегодня 17:00')}${pick('Оплата', 'Карта')}</div><div class="v-s v-o" style="text-align:center;font-size:15px;margin-top:14px">Чтобы успеть сегодня — до 16:30</div>`,
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
      },
    },
    {
      name: 'Одна фраза', kind: 'look', fixes: [1, 2],
      what: 'Почти всё убрано. Закупка — одно предложение. Чёрные слова меняются касанием: детали, магазины, когда, чем платим.',
      plus: 'помнит ваши слова: если обычно платите картой и забираете в 17:00, фраза уже такая.',
      dom: () => {
        const { sheet, dot } = V;
        const w = (t) => `<button style="font-weight:700;border-bottom:2px solid var(--app-label-3)!important;line-height:1.15">${t}</button>`;
        const who = (s, n) => `<span style="flex:1;display:flex;flex-direction:column;align-items:center;gap:7px;font-size:14px;${s === 'no' ? 'color:var(--app-label-2)' : 'font-weight:600'}">${dot(s)}${n}</span>`;
        sheet('', `<div class="v-card" style="padding:22px 20px 24px;font-size:23px;line-height:1.75;color:var(--app-label-2);letter-spacing:-.01em">Купить <span style="color:var(--mantine-color-text)">${w('3 детали')}</span> у <span style="color:var(--mantine-color-text)">${w('Crescent Korean')}</span> и <span style="color:var(--mantine-color-text)">${w('Pearl Coast')}</span>, забрать <span style="color:var(--mantine-color-text)">${w('сегодня в 17:00')}</span>, заплатить <span style="color:var(--mantine-color-text)">${w('картой')}</span> <b style="color:var(--mantine-color-text);white-space:nowrap">514.50</b> с VAT.</div>
          <div class="v-card" style="padding:16px 8px;display:flex">${who('ok', 'Механик')}${who('wait', 'Клиент · 4 ч')}${who('no', 'Владелец')}</div>`,
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
      },
    },
    {
      name: 'Как в банке', kind: 'look', pick: true, fixes: [1, 2, 3],
      what: 'Сверху сумма закупки, крупно. Под ней сразу, чьё «да» есть и чьего нет. Остальное — тихие строки.',
      plus: '«Маршрут» открывает в картах сразу оба магазина по порядку, если у них записан адрес.',
      dom: () => {
        const { sheet, trio, pick, m } = V;
        sheet('', `<div style="text-align:center;padding:4px 0 20px"><div style="font-size:46px;font-weight:700;letter-spacing:-.02em;line-height:1.1">${m(514.5)}</div><div class="v-s" style="font-size:15px;margin-top:4px">3 детали · с VAT</div></div>
          <div class="v-card">${trio()}</div><div class="v-card">${pick('Магазины', 'Crescent, Pearl Coast')}${pick('Забрать', 'Сегодня 17:00')}${pick('Оплата', 'Карта')}${pick('Маршрут', '2 адреса')}</div>`,
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
      },
    },
    {
      name: 'Три разговора', kind: 'look', fixes: [1, 2],
      what: 'Клиент, владелец и магазины — как три чата по порядку. В каждом видно, что ушло или что уйдёт. Следующий чат открыт, дальние бледные.',
      plus: 'когда владелец ответит «да» в WhatsApp, его слова встанут сюда сами. Вам останется подтвердить.',
      dom: () => {
        const { sheet, face, icon, at } = V;
        const bub = (t, when, dim) => `<div style="background:${dim ? '#eceef0' : '#d9fdd3'};border-radius:16px 16px 4px 16px;padding:10px 13px;margin:8px 0 0 30px;font-size:15px;line-height:1.4;${dim ? 'color:#55555a' : ''}">${t}<span style="display:block;text-align:right;color:#667781;font-size:12px;margin-top:2px">${when}</span></div>`;
        const talk = (av, name, st, body, dim) => `<div class="v-card" style="padding:14px 16px 16px;${dim ? 'background:#fafafc' : ''}"><div class="v-f" style="gap:10px">${av}<span class="v-t v-b" style="${dim ? 'color:var(--app-label-2)' : ''}">${name}</span>${st}</div>${body}</div>`;
        const av = (i) => `<span class="v-i" style="border-radius:18px">${i}</span>`;
        sheet('', talk(av(icon.user), 'Клиент', '<span class="v-o" style="font-size:14px;font-weight:600">молчит 4 ч</span>', bub('Quotation · <b>1,155.00</b> AED', at(-240)))
          + talk(av(icon.owner), 'Владелец', '<span class="v-d" style="font-size:14px">потом</span>', bub('Parts for <b>514.50</b> AED, by card.<br>Cash box has 249.57. OK to buy?', 'уйдёт вторым', 1), 1)
          + talk(`<span style="display:flex">${face('ck', 36)}<span style="margin-left:-8px">${face('pc', 36)}</span></span>`, 'Магазины', '<span class="v-d" style="font-size:14px">потом</span>', bub('Order confirmed. Pick up today at 17:00', 'уйдёт третьим', 1), 1),
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
      },
    },
    {
      name: 'Талон', kind: 'look', fixes: [1, 2, 3],
      what: 'Самый смелый. Закупка — чёрный талон: сумма, магазины, время. Внизу три печати. Пока все не стоят, заказать нельзя.',
      plus: 'готовый талон можно послать картинкой водителю: адреса магазинов, детали, сколько платить.',
      dom: () => {
        const { sheet, m, S } = V;
        const row = (a, b, c) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:9px 0"><span style="min-width:0"><b style="display:block;font-size:17px;font-weight:600">${a}</b><span style="font-size:13px;color:#a1a1a8">${b}</span></span><span style="font-size:17px;font-weight:600;white-space:nowrap">${c}</span></div>`;
        const ok = S('<path d="m5 12 5 5L20 7"/>', 24, 2.6);
        const st = (on, name, sub) => `<span style="flex:1;text-align:center"><span style="width:58px;height:58px;border-radius:29px;display:inline-grid;vertical-align:top;place-items:center;${on === 1 ? 'background:#34c759;color:#06210d' : on === 2 ? 'border:2px solid #ffb340;color:#ffb340;font-weight:700;font-size:16px' : 'border:2px dashed #55555a'}">${on === 1 ? ok : on === 2 ? '4 ч' : ''}</span><b style="display:block;font-size:14px;font-weight:600;margin-top:8px;${on ? '' : 'color:#a1a1a8'}">${name}</b><span style="font-size:12px;color:#a1a1a8">${sub}</span></span>`;
        const n = sheet('', `<div style="background:#1c1c1e;color:#fff;border-radius:26px;padding:22px 20px 20px;position:relative"><div style="display:flex;justify-content:space-between;align-items:flex-end"><span style="font-size:38px;font-weight:700;letter-spacing:-.02em;line-height:1">${m(514.5)}</span><span style="text-align:right;font-size:13px;color:#a1a1a8;line-height:1.35">сегодня<b style="display:block;color:#fff;font-size:20px;font-weight:600;line-height:1.1">17:00</b></span></div><div style="font-size:14px;color:#a1a1a8;margin:6px 0 12px">с VAT · карта</div>
          ${row('Crescent Korean', 'FRONT LOWER ARM, STABILIZER LINK × 2', m(325.5))}${row('Pearl Coast', 'ENGINE MOUNTING', m(189))}
          <div style="position:relative;margin:14px -20px 20px;border-top:2px dashed #48484c"><span style="position:absolute;left:-11px;top:-12px;width:22px;height:22px;border-radius:11px;background:#f2f2f7"></span><span style="position:absolute;right:-11px;top:-12px;width:22px;height:22px;border-radius:11px;background:#f2f2f7"></span></div>
          <div style="display:flex">${st(1, 'Механик', 'можно')}${st(2, 'Клиент', 'молчит')}${st(0, 'Владелец', 'потом')}</div></div>`,
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
        for (const i of n.querySelectorAll('.v-n i')) i.style.color = '#a1a1a8';
      },
    },
    {
      name: 'По магазинам', kind: 'place', fixes: [1, 4],
      what: 'Вместо общих «Когда» и «Оплата» — карточка на каждый магазин: детали, сумма, свой срок и своя оплата.',
      plus: 'касса делится сама: 189.00 наличными проходит, остальное картой. Видно, сколько останется в кассе.', against: 'не хватает наличных на все детали — «возможна только оплата картой» (v1.111).',
      dom: () => {
        const { sheet, face, m, icon, dot } = V;
        const opt = (i, t) => `<button class="v-pill" style="flex:1;padding:0 10px">${t}<span class="v-d" style="display:inline-flex">${icon.down}</span></button>`;
        const shop = (k, name, parts, sum, a, b, note) => `<div class="v-card" style="padding:14px 16px 16px"><div class="v-f" style="gap:12px">${face(k, 40)}<span class="v-b v-t" style="font-size:17px">${name}</span><b style="font-size:19px">${m(sum)}</b></div>${parts.map(([x, y]) => `<div style="display:flex;justify-content:space-between;font-size:15px;padding-top:9px"><span>${x}</span>${m(y)}</div>`).join('')}<div class="v-f" style="margin-top:14px">${opt('', a)}${opt('', b)}</div>${note ? `<div class="v-s" style="margin-top:9px">${note}</div>` : ''}</div>`;
        sheet('', shop('ck', 'Crescent Korean', [['FRONT LOWER ARM', 252], ['STABILIZER LINK × 2', 73.5]], 325.5, 'Сегодня 17:00', 'Карта') + shop('pc', 'Pearl Coast', [['ENGINE MOUNTING', 189]], 189, 'Сейчас', 'Наличные', 'в кассе останется 60.57')
          + `<div style="display:flex;justify-content:space-between;padding:16px 4px 0;font-size:14px;font-weight:600">${[['ok', 'Механик'], ['wait', 'Клиент · 4 ч'], ['no', 'Владелец']].map(([s, n]) => `<span class="v-f" style="gap:6px;${s === 'no' ? 'color:var(--app-label-2);font-weight:400' : ''}">${dot(s)}${n}</span>`).join('')}</div>`,
          '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
      },
    },
    {
      name: 'Прямо в списке', kind: 'place', fixes: [1, 2],
      what: 'Листа нет. «Заказать» ставит галочки прямо у строк заказа, цены меняются на закупочные. Внизу — сумма, три «да» и кнопка.',
      plus: 'под глазом — сколько останется с отмеченных деталей. Сейчас это видно у одной строки или на весь заказ.',
      dom: () => {
        const { bare, scr, box, make, m, tick, dot, S, icon } = V;
        bare();
        const buy = [['FRONT LOWER ARM', 'Crescent Korean', 252], ['STABILIZER LINK', '× 2 · Crescent Korean', 73.5], ['ENGINE MOUNTING', 'Pearl Coast', 189]];
        const list = scr.querySelector('.job-lines');
        for (const x of [...scr.querySelectorAll('.job-panel .part-head, .job-panel .add-extras, .job-panel .fade-row, .job-sums-box')]) x.style.display = 'none';
        list.replaceWith(make(`<div class="v v-card">${buy.map(([a, b, c]) => `<div class="v-r" style="--v-in:54px;min-height:66px">${tick(1)}<span class="v-b"><span class="v-t" style="display:block">${a}</span><span class="v-s">${b}</span></span>${m(c, 'font-weight:600;font-size:17px')}</div>`).join('')}<div class="v-r" style="--v-in:54px;min-height:60px;opacity:.45"><span style="width:22px;display:grid;place-items:center">${icon.wrench}</span><span class="v-b v-t">LABOUR CHARGE</span><span class="v-s">не покупаем</span></div></div>`));
        const eye = S('<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/><path d="M21 12c-2.4 4-5.4 6-9 6s-6.6-2-9-6c2.4-4 5.4-6 9-6s6.6 2 9 6"/>', 20, 1.8);
        box.style.paddingBottom = '250px';
        scr.querySelector('.screen-bottom').style.visibility = 'hidden';
        document.querySelectorAll('.tab-plus').forEach((x) => { x.style.display = 'none'; });
        scr.append(make(`<div class="v" style="position:absolute;left:0;right:0;bottom:0;z-index:30;background:var(--app-card);border-radius:28px 28px 0 0;padding:18px 20px 20px;box-shadow:0 -6px 24px rgba(0,0,0,.09)"><div style="display:flex;justify-content:space-between;align-items:center"><span><b style="font-size:28px;line-height:1.1">${m(514.5)}</b><span class="v-s" style="display:block">3 детали · с VAT</span></span><span class="v-f v-d" style="gap:6px;font-size:15px">${eye} останется •••</span></div>
          <div class="v-f" style="margin:14px 0"><button class="v-pill" style="flex:1">Сегодня 17:00</button><button class="v-pill" style="flex:1">Карта</button></div><div style="display:flex;justify-content:space-between;font-size:14px;font-weight:600;margin-bottom:16px">${[['ok', 'Механик'], ['wait', 'Клиент · 4 ч'], ['no', 'Владелец']].map(([s, n]) => `<span class="v-f" style="gap:6px;${s === 'no' ? 'color:var(--app-label-2);font-weight:400' : ''}">${dot(s)}${n}</span>`).join('')}</div>
          <div class="v-f"><button class="v-round">${icon.x}</button><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div></div>`));
      },
    },
    {
      name: 'Владелец жмёт сам', kind: 'act', fixes: [1, 3], cut: { y: 258, h: 586 }, say: 'Клиент согласен, очередь владельца', against: '«загрузить скрин переписки» (v1.111). Скрин и «Устно» останутся запасными.',
      what: 'Владельцу уходит ссылка: что покупаем, на сколько, чем платим. Он нажимает «Да», и у вас это видно сразу. Скрин не нужен.',
      plus: 'кнопка «Да» у владельца. Сейчас его согласие отмечаете вы сами: скрином или со слов.',
      dom: () => {
        V.scr.querySelector('.job-panel .part-head')?.style.setProperty('display', 'none');
        const w = document.createTreeWalker(V.scr, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) { if (/Ждём ответа/.test(t.data)) t.data = 'Заказать детали'; else if (/^\s*·?\s*4 ч$/.test(t.data)) t.data = ''; }
        window.V8 = (done) => {
          const { sheet, step, icon, m, at, pick } = V;
          const card = `<div><div style="background:#fff;border-radius:22px;padding:16px;margin-top:10px"><div class="v-s">Закупка · Kia Sportage</div><div style="font-size:28px;font-weight:700;margin:2px 0 4px">${m(514.5)}</div><div class="v-s" style="font-size:14px">3 детали · 2 магазина · карта<br>наличных в кассе 249.57</div><div class="v-f" style="margin-top:14px"><span class="v-pill v-ink" style="flex:1">Да</span><span class="v-pill" style="flex:1">Позвоните</span></div></div></div>`;
          const head = `<div class="v-card">${step('ok', 'Механик', 'можно заказывать')}${step('ok', 'Клиент', `устно · ${at(-3)}`)}${done ? step('ok', 'Владелец', `нажал «Да» сам · ${at(0)}`) : step('no', 'Владелец', 'ещё не спросили', '<button class="v-pill">Устно</button>')}</div>`;
          if (done) sheet('', `${head}<div class="v-card">${pick('Магазины', 'Crescent, Pearl Coast')}${pick('Забрать', 'Сегодня 17:00')}${pick('Оплата', 'Карта')}</div>`, `<button class="v-main">${icon.cart} Заказать · 514.50</button>`);
          else sheet('', `${head}<div class="v-h" style="margin-top:14px">Что увидит Hamid</div>${card.replace('margin-top:10px', 'margin-top:0')}`, `<button class="v-main">${icon.send} Отправить Hamid</button>`);
        };
        V8(0);
      },
      steps: [{ say: 'Hamid нажал «Да» — можно заказывать', do: Q(() => V8(1)) }],
    },
    {
      name: 'Заранее', kind: 'act', fixes: [1, 2, 3], cut: { y: 330, h: 514 }, against: '«сначала клиент, потом владелец» (v1.111). Отправка в том же порядке, раньше только сборка.',
      what: 'Закупку собираете, пока клиент думает. Сказал «да» — письмо владельцу уже готово, потом магазинам.',
      plus: 'собранная закупка ждёт и сама показывает следующий шаг.',
      dom: () => {
        const { sheet, icon, step } = V;
        const q = (n, name, sub) => `<div class="v-r" style="--v-in:54px;min-height:60px"><span class="v-tick" style="width:26px;height:26px;border-radius:13px;border:0;background:var(--app-fill);font-weight:700;font-size:13px">${n}</span><span class="v-b"><span class="v-t" style="display:block">${name}</span><span class="v-s">${sub}</span></span><span class="v-d" style="font-size:14px">ждёт «да»</span></div>`;
        sheet('Закупка · 514.50', `<div class="v-card">${step('ok', 'Механик', 'можно заказывать')}${step('wait', 'Клиент', 'смета уже 4 ч, молчит')}</div><div class="v-h">Уйдёт потом, по вашему касанию</div><div class="v-card">${q(1, 'Hamid', 'после «да» клиента')}${q(2, 'Crescent Korean', 'после «да» владельца')}${q(3, 'Pearl Coast', 'после «да» владельца')}</div>`,
          `<div class="v-f"><button class="v-two">Клиент согласен</button><button class="v-main">${icon.ok} Готово</button></div>`);
      },
      steps: [{ say: 'Клиент согласился — шаг уже готов в заказе', do: Q(() => {
        const { bare, scr, make, icon, S } = V;
        bare();
        const ph = scr.querySelector('.job-panel .part-head'); if (ph) ph.style.display = 'none';
        const bar = scr.querySelector('.screen-bottom .sticky-bar');
        for (const x of bar.children) x.style.display = 'none';
        bar.style.paddingInline = '12px'; bar.style.maxWidth = 'none';
        document.querySelectorAll('.tab-plus').forEach((x) => { x.style.display = 'none'; });
        const walk = document.createTreeWalker(scr, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) { if (/Ждём ответа/.test(t.data)) t.data = 'Заказать детали'; else if (/^\s*·?\s*4 ч$/.test(t.data)) t.data = ''; }
        bar.append(make(`<div class="v" style="position:fixed;left:12px;right:12px;bottom:12px;background:var(--app-card);border-radius:26px;padding:16px;box-shadow:0 2px 18px rgba(0,0,0,.1)"><div class="v-f" style="gap:12px;margin-bottom:14px"><span class="v-i" style="width:44px;height:44px;border-radius:22px">${icon.owner}</span><span class="v-b"><span class="v-t" style="display:block;font-size:17px">Закупка, 3 детали</span><span class="v-s">клиент согласен · картой</span></span><span class="v-f v-d" style="gap:6px;font-size:15px">${S('<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/><path d="M21 12c-2.4 4-5.4 6-9 6s-6.6-2-9-6c2.4-4 5.4-6 9-6s6.6 2 9 6"/>', 20, 1.8)}•••</span></div><div class="v-f"><button class="v-main">${icon.send} Отправить Hamid</button><button class="v-round">${icon.x}</button></div></div>`));
      }) }],
    },
    {
      name: 'Две корзины', kind: 'act', fixes: [1], cut: { y: 290, h: 554 },
      what: 'Вместо выбора магазина у каждой детали — две готовые закупки: дешевле или за один выезд. Касаетесь одной.',
      plus: 'считает, сколько стоит второй выезд: здесь всего 31.50, и ехать в два места может не стоить.',
      dom: () => {
        window.V10 = (one) => {
          const { sheet, face, m, tick, pick, dot } = V;
          const card = (on, name, sub, sum, ks, diff) => `<button class="v-card" style="display:block;width:100%;text-align:left;padding:16px;background:var(--app-card);border-radius:22px;${on ? 'box-shadow:inset 0 0 0 2px #1c1c1e' : ''}"><div class="v-f" style="gap:12px">${tick(on)}<span class="v-b"><span class="v-t" style="display:block;font-size:17px">${name}</span><span class="v-s">${sub}</span></span><span style="text-align:right"><b style="font-size:21px">${m(sum)}</b><span class="v-s" style="display:block">${diff}</span></span></div><div style="display:flex;gap:6px;margin:12px 0 0 34px;align-items:center;font-size:15px">${ks.map((k) => face(k, 30)).join('')}<span class="v-d" style="margin-left:4px">${ks.length > 1 ? 'Crescent, Pearl Coast' : 'Crescent Korean'}</span></div></button>`;
          sheet('', `${card(!one, 'Дешевле', '2 магазина', 514.5, ['ck', 'pc'], 'с VAT')}<div style="height:10px"></div>${card(one, 'Один выезд', '1 магазин', 546, ['ck'], '+31.50')}
            <div class="v-card" style="margin-top:12px">${pick('Забрать', one ? 'Завтра 9:00' : 'Сегодня 17:00')}${pick('Оплата', one ? 'В долг' : 'Карта')}</div><div style="display:flex;justify-content:space-between;padding:16px 4px 0;font-size:14px;font-weight:600">${[['ok', 'Механик'], ['wait', 'Клиент · 4 ч'], ['no', 'Владелец']].map(([s, n]) => `<span class="v-f" style="gap:6px;${s === 'no' ? 'color:var(--app-label-2);font-weight:400' : ''}">${dot(s)}${n}</span>`).join('')}</div>`,
            '<div class="v-f"><button class="v-two">Скрин</button><button class="v-main">Клиент согласен</button></div>');
        };
        V10(0);
      },
      steps: [{ say: '«Один выезд»: срок и оплата — как обычно там', do: Q(() => V10(1)) }],
    },
  ],
};
