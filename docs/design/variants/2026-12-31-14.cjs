/*
 * «10 вариантов», №14 (31/12/2026): день, «Фото чека» и чем платили в листе «Новая запись». Лист, данные и общие части — из №13.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-14.cjs. Имена и суммы — придуманные.
 */
const base = require('./2026-12-31-13.cjs');

/** The common parts of №13, and what this place needs beside them: a small receipt, a row of the sheet. */
async function more() {
  const { icon, make, chip } = V;
  /** A printed receipt, small: made up. */
  V.paper = (sum, w = 56, h = 64, shop = 'ENOC') => `<span style="width:${w}px;height:${h}px;border-radius:10px;background:#d9d9de;display:grid;place-items:center;flex-shrink:0;overflow:hidden"><span style="width:${w * 0.62}px;height:${h * 0.84}px;background:#fff;padding:${w * 0.05}px;display:flex;flex-direction:column;gap:${h * 0.045}px;align-items:center;font-weight:700;text-align:center;color:#1c1c1e;font-size:${w * 0.13}px;line-height:1">${shop}${[1, 0.8, 0.9, 0.6].map((x) => `<i style="width:${x * 100}%;height:${Math.max(1, h * 0.02)}px;background:#c7c7cc"></i>`).join('')}<b style="font-size:${w * 0.17}px">${sum}</b></span></span>`;
  V.line = (ic, name, value, attr = '', sub = '') => `<button class="v-line" ${attr}><span class="v-ic">${icon(ic)}</span><span class="v-grow"><span style="display:block">${name}</span>${sub ? `<span class="v-dim tn">${sub}</span>` : ''}</span>${value}</button>`;
  V.go = `<span style="color:var(--app-label-3);display:grid">${icon('go', 18)}</span>`;
  V.put = (el, html) => { const x = make(html); el.before(x); return x; };
  V.chips = (list, on) => list.map(([ic, name]) => chip(`${ic ? icon(ic, 17) : ''} ${name}`, name === on)).join('');
  const css = document.createElement('style');
  css.textContent = '.v-seg{display:flex;padding:3px;border-radius:999px;background:var(--app-fill)} .v .v-seg button{flex:1;height:44px;border-radius:999px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:15px;font-weight:600} .v .v-seg .on{background:#1c1c1e;color:#fff} .chip{transition:none!important}';
  document.head.append(css);
}
const tools = async (page) => { await page.evaluate(base.tools); await page.evaluate(more); };

module.exports = {
  n: 14,
  title: 'День, чек и чем платили',
  page: 'Деньги · Учёт · Новая запись',
  route: '/money',
  el: '#mg-place',
  seed: base.seed,
  /** The place is three blocks of the sheet: a frame round them (it holds nothing and catches no tap). */
  open: async (page) => {
    await base.sheet(page);
    await tools(page);
    await page.evaluate(() => {
      V.top();
      const a = V.day.getBoundingClientRect();
      const b = V.ways.getBoundingClientRect();
      const x = document.createElement('div');
      x.id = 'mg-place';
      x.style.cssText = `position:fixed;pointer-events:none;left:${a.x - 6}px;top:${a.y - 6}px;width:${a.width + 12}px;height:${b.bottom - a.y + 12}px`;
      document.body.append(x);
    });
  },
  now: 'Восемь похожих кнопок в четыре ряда. День, чек и чем платили выглядят одинаково, хотя это три разных вопроса.',
  cut: { y: 0, h: 844 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день. Для выводов мало.',
      items: [
        { what: 'Все касания экрана', n: 4 },
        { what: '«Закрыть» без записи', n: 2 },
        { what: 'Поле ввода', n: 1 },
        { what: 'День, Фото чека', n: 0 },
        { what: 'Все шесть «чем платили»', n: 0 },
      ],
    },
    logic: [
      { bad: '«Фото чека» здесь только прикрепляет снимок. Сумму, день и магазин с него не берёт, хотя чек через «＋» приложение читает.', fix: 'Снял, и всё вписалось само.' },
      { bad: 'Шесть чипов отвечают на разное: чем платили, платили ли вообще, чьи деньги. «Частями» зажигает сразу три.', fix: 'Наличные, карта, перевод отдельно. Редкое отдельно.' },
      { bad: 'Ради «вчера» открывается календарь на весь месяц.', fix: 'Последние дни одним касанием.' },
      { bad: 'Наличные выбраны всегда, а сколько их в кассе, не видно. Записали больше, чем есть: «Касса в минусе» узнаёте только потом.', fix: 'Показать остаток до записи.' },
      { bad: 'Прикреплённый чек не посмотреть и не убрать: касание снова зовёт камеру.', fix: 'Маленький снимок вместо слов «Чек прикреплён».' },
    ],
    less: ['«Сегодня», пока это и правда сегодня.', '«Частями», «В кредит», «Не из кассы»: это не способ оплаты, им хватит одной кнопки.', 'Слово «Банковский»: хватит «Перевод».'],
  },
  variants: [
    {
      name: 'Как в банке', kind: 'look', pick: true, fixes: [2, 4, 5], cut: { y: 205, h: 340 },
      what: 'Вместо восьми кнопок три спокойные строки: день, чем платили, чек. Коснулись, и строка раскрылась на месте.',
      plus: 'видно, сколько останется в кассе после записи. Не хватает: число станет оранжевым ещё до кнопки.',
      say: 'Как открылось',
      dom: () => {
        const { day, ways, hide, put, line, go, m, box } = V;
        hide(day, ways);
        put(day, `<div class="v" data-bank style="margin-top:-6px">${line('cal', 'Сегодня', go)}${line('cash', 'Наличные', go, 'data-way-row', `в кассе останется ${m(box - 6000)}`)}${line('rcpt', 'Чек', '<span class="v-chip">Снять</span>')}</div>`);
      },
      steps: [{ say: 'Коснулись «Наличные»; чек уже снят', do: async (page) => {
        await page.evaluate(() => {
          const { put, line, go, m, box, chips, paper, icon } = V;
          document.querySelector('[data-bank]').remove();
          put(V.day, `<div class="v" style="margin-top:-6px">${line('cal', 'Сегодня', go)}<div style="padding:12px 0;border-bottom:.5px solid var(--app-hairline)"><div class="v-seg"><button class="on">Наличные</button><button>Карта</button><button>Перевод</button></div><div class="v-row v-sp" style="padding:8px 14px 10px"><span class="v-dim tn">в кассе останется ${m(box - 6000)}</span></div><div class="v-wrap">${chips([['', 'В кредит'], ['', 'Свои'], ['', 'Частями']])}</div></div><button class="v-line" style="min-height:64px">${paper('60.00', 40, 48)}<span class="v-grow">Чек</span><span style="width:44px;height:44px;display:grid;place-items:center">${icon('x', 18)}</span></button></div>`);
        });
      } }],
    },
    {
      name: 'Одной фразой', kind: 'look', fixes: [2],
      against: 'способ с прошлого раза убрали (v0.99): карта оставалась молча. Здесь только вопрос.',
      what: 'Почти всё убрано. Осталась фраза: «Сегодня наличными, без чека». Касание по слову меняет его. Обычный расход записывается, не трогая её.',
      plus: 'помнит, чем вы платили за такое раньше. Инструмент всегда шёл картой: спросит, но само не поменяет.',
      dom: () => {
        const { day, ways, hide, put, pick, icon } = V;
        pick('tools');
        hide(day, ways);
        const w = (x) => `<button style="font-size:22px;font-weight:600;line-height:44px;border-bottom:2px solid var(--app-label-3);height:40px">${x}</button>`;
        put(day, `<div class="v"><div style="font-size:22px;line-height:44px;color:var(--app-label-2)">${w('Сегодня').replace('<button', '<button class="k"')} ${w('наличными')},<br>${w('без чека')}</div><div class="v-block v-row v-sp" style="margin-top:18px;padding:6px 6px 6px 16px;border-radius:26px"><span style="font-size:15px">Обычно картой</span><button class="v-chip" style="background:var(--app-card)">Поменять</button></div></div>`);
      },
      css: '.v .k{color:inherit} .v button.k,.v button{color:var(--mantine-color-text)}',
    },
    {
      name: 'Чек рядом с суммой', kind: 'place', fixes: [1, 5], cut: { y: 125, h: 340 },
      what: 'Камера стоит в карточке суммы, на пустом месте слева. Сумма, день и магазин берутся с чека. Снимок рядом: посмотреть или убрать.',
      plus: 'приложение сверяет сумму с чеком. Набрали 60.00, а на чеке 62.50: скажет сразу и предложит взять с чека.',
      say: 'Как открылось',
      dom: () => {
        const { amount, day, icon, make } = V;
        day.lastElementChild.style.display = 'none';
        const w = amount.querySelector('.mantine-Input-wrapper');
        w.style.position = 'relative';
        w.append(make(`<div class="v" data-shot style="position:absolute;left:8px;top:8px;z-index:3"><button style="width:72px;height:60px;border-radius:14px;background:var(--app-card);display:grid;place-items:center;align-content:center;gap:2px;font-size:13px;font-weight:600">${icon('cam', 22)}Чек</button></div>`));
      },
      steps: [{ say: 'Сняли чек: сумма не сошлась', do: async (page) => {
        await page.evaluate(() => {
          const { make, paper, put, day } = V;
          document.querySelector('[data-shot]').replaceWith(make(`<div class="v" style="position:absolute;left:8px;top:8px;z-index:3">${paper('62.50', 60, 60)}</div>`));
          put(day, '<div class="v v-block v-row v-sp" style="padding:6px 6px 6px 16px;border-radius:26px;background:rgba(255,149,0,.14)"><span class="v-orange v-b" style="font-size:15px">На чеке 62.50</span><button class="v-chip on">Взять 62.50</button></div>');
        });
      } }],
    },
    {
      name: 'Способ и есть запись', kind: 'act', fixes: [2], cut: { y: 288, h: 540 },
      against: 'для оплаты заказа такую кнопку вы пробовали 01/12: «что-то не так». Здесь расход, и есть «Отменить».',
      what: 'Чем платили выбираете самой кнопкой внизу: «Наличные», «Карта» или «Перевод». Одно касание вместо двух.',
      plus: 'лист остаётся открытым для следующего. Удобно, когда вечером вносите пять расходов подряд.',
      say: 'Сумма набрана, снизу три кнопки',
      dom: () => {
        const { ways, footer, car, note, more, fold, hide, pick, icon, make, content } = V;
        pick('c_fuel');
        hide(ways, car, note, more, fold);
        [...V.cat.querySelectorAll('.chip')].forEach((c, i) => { if (i > 3 && c.dataset.cat !== 'c_fuel') c.style.display = 'none'; });
        footer.querySelector('.mantine-Button-root').style.display = 'none';
        footer.append(make(`<div class="v v-row" style="gap:8px" data-three>${[['cash', 'Наличные'], ['card', 'Карта'], ['bank', 'Перевод']].map(([ic, x], i) => `<button style="flex:${i ? 1 : 1.25};height:60px;border-radius:22px;display:grid;justify-items:center;align-content:center;gap:2px;font-size:15px;font-weight:600;${i ? 'background:var(--app-fill)' : 'background:#1c1c1e;color:#fff'}">${icon(ic, 21)}${x}</button>`).join('')}<button class="v-ic" style="width:44px;height:60px;border-radius:22px;background:none">${icon('other', 22)}</button></div>`));
        content.scrollTo(0, 0);
      },
      steps: [{ say: 'Коснулись «Наличные»: записано, можно следующий', do: async (page) => {
        await page.evaluate(() => {
          const { amount, seg, type, make, icon, cat } = V;
          type(amount, '');
          cat.querySelector('[data-cat-ai]').click();
          // (the till on the screen behind follows)
          const card = document.querySelector('.money-card');
          const w = document.createTreeWalker(card, 4);
          for (let n; (n = w.nextNode()); ) n.nodeValue = n.nodeValue.replace(V.m(V.box).slice(0, -3), V.m(V.box - 6000).slice(0, -3));
          seg.after(make(`<div class="v v-row" style="height:52px;border-radius:26px;background:rgba(30,123,58,.1);padding:0 6px 0 16px"><span class="v-green" style="display:grid">${icon('ok')}</span><span class="v-grow" style="font-size:15px;font-weight:600">Топливо 60.00</span><button class="v-chip" style="height:44px;background:none;font-weight:600">Отменить</button></div>`));
        });
      } }],
    },
    {
      name: 'Дни лентой', kind: 'look', fixes: [3, 2],
      what: 'Последние пять дней стоят в ряд, «вчера» это одно касание. Ниже пять значков в один ряд: чем платили. Календарь для старых дат.',
      plus: 'на каждом дне видно, сколько уже записано. Замок значит, что касса за этот день посчитана и расход её сдвинет.',
      dom: async () => {
        const { day, ways, hide, put, icon, shiftDay, today, db, m } = V;
        hide(ways);
        day.firstElementChild.style.display = 'none';
        const all = await db.expenses.toArray();
        const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        const days = [4, 3, 2, 1, 0].map((n) => shiftDay(today, -n));
        const sum = (d) => all.filter((e) => e.date === d).reduce((s, e) => s + e.amountFils, 0);
        put(day, `<div class="v v-row" style="gap:6px">${days.map((d, i) => `<button style="flex:1;height:78px;border-radius:18px;text-align:center;display:grid;align-content:center;gap:1px;${i === 4 ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-fill)'}"><span style="font-size:13px;display:flex;justify-content:center;gap:3px;align-items:center;opacity:.72">${i < 3 ? icon('lock', 12) : ''}${i === 4 ? 'Сег.' : i === 3 ? 'Вчера' : names[new Date(`${d}T00:00:00Z`).getUTCDay()]}</span><b style="font-size:19px;font-weight:600">${+d.slice(8)}</b><span class="tn" style="font-size:12px;opacity:.72">${m(sum(d)).replace(/\.\d+$/, '')}</span></button>`).join('')}<button style="width:44px;height:78px;border-radius:18px;background:var(--app-fill);display:grid;place-items:center">${icon('cal')}</button></div>`);
        ways.before(V.make(`<div class="v" style="display:grid;grid-template-columns:repeat(5,1fr);text-align:center">${[['cash', 'Наличные'], ['card', 'Карта'], ['bank', 'Перевод'], ['credit', 'Кредит'], ['outside', 'Свои']].map(([ic, x], i) => `<button style="display:grid;justify-items:center;gap:6px;font-size:13px;font-weight:${i ? 500 : 600}"><span class="v-ic${i ? '' : ' on'}" style="width:52px;height:52px">${icon(ic, 23)}</span>${x}</button>`).join('')}</div>`));
      },
    },
    {
      name: 'Разделить пальцем', kind: 'act', fixes: [2], cut: { y: 210, h: 340 },
      what: 'Чипа «Частями» нет. Под способами полоса на всю сумму: потянули край влево, и часть ушла в другой способ.',
      plus: 'палец останавливается на круглых суммах. 60 делится на 40 и 20 одним движением, без набора цифр.',
      say: 'Вся сумма наличными',
      dom: () => {
        const { ways, icon, make } = V;
        ways.querySelector('[data-way="parts"]').style.display = 'none';
        const hold = '<span style="width:28px;height:48px;border-radius:14px;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.28);display:flex;gap:3px;align-items:center;justify-content:center;flex-shrink:0"><i style="width:2px;height:18px;background:#8e8e93"></i><i style="width:2px;height:18px;background:#8e8e93"></i></span>';
        V.bar = (a, b) => `<div class="v" data-bar style="margin-top:2px;height:56px;border-radius:18px;background:var(--app-fill);display:flex;overflow:hidden"><span style="flex:${a};background:#1c1c1e;color:#fff;border-radius:18px;display:flex;align-items:center;gap:8px;padding:0 4px 0 14px;font-weight:600;font-size:15px;white-space:nowrap">${icon('cash', 19)}<span class="v-grow tn" style="font-size:17px">${a}.00</span>${hold}</span>${b ? `<span class="v-orange tn" style="flex:${b};min-width:112px;display:flex;align-items:center;justify-content:center;gap:7px;font-weight:600;font-size:17px">${icon('credit', 19)}${b}.00</span>` : ''}</div>`;
        ways.after(make(V.bar(60, 0)));
      },
      steps: [{ say: 'Потянули край: 40 отдали, 20 должны', do: async (page) => {
        await page.evaluate(() => {
          document.querySelector('[data-bar]').replaceWith(V.make(V.bar(40, 20)));
          const c = V.ways.querySelector('[data-way="credit"]');
          c.style.cssText += 'background:rgba(255,149,0,.14);color:#b25e00';
        });
      } }],
    },
    {
      name: 'Чьи деньги', kind: 'look', fixes: [2, 4],
      what: 'Вопрос простыми словами: чьими деньгами заплатили. Пять строк, у каждой сразу видно, что будет дальше.',
      plus: 'заплатил механик своими: коснулись его, и он сам встал в «Мы должны» на эту сумму. Искать и вписывать имя не надо.',
      dom: () => {
        const { day, ways, hide, put, icon, m, box, chips } = V;
        hide(ways);
        const row = (ic, a, b, on) => `<button class="v-line" style="min-height:54px;${on ? 'border-bottom:0' : ''}"><span class="v-ic${on ? ' on' : ''}">${icon(ic)}</span><span class="v-grow v-b">${a}</span><span class="v-dim tn">${b}</span></button>`;
        put(ways, `<div class="v" style="margin-top:-6px">${row('cash', 'Из кассы', `есть ${m(box)}`)}${row('card', 'Карта мастерской', 'или перевод')}${row('salaries', 'Механик своими', 'вернём ему', true)}<div class="v-wrap" style="padding:0 0 12px 52px;border-bottom:.5px solid var(--app-hairline)">${chips([['ok', 'Механик 1'], ['', 'Механик 2']], 'Механик 1')}</div>${row('outside', 'Я своими', 'не долг')}${row('credit', 'Ещё не платили', 'должны магазину')}</div>`);
      },
    },
    {
      name: 'Чеки потом', kind: 'act', fixes: [1], cut: { y: 330, h: 500 },
      against: '«Фото чека» нарочно подняли под сумму (v0.99), до того оно было в двух касаниях. Здесь его в листе нет.',
      what: 'У машины только сумма и чем платили. Ни дня, ни чека в листе нет. Чеки снимаете потом, все сразу, за столом.',
      plus: 'сняли пачку, а приложение само разложит чеки по расходам: по сумме и дню.',
      say: 'Лист стал коротким',
      dom: () => {
        const { day, car, note, more, fold, cat, ways, hide, pick } = V;
        hide(day, car, note, more, fold);
        for (const w of ['credit', 'outside', 'parts']) ways.querySelector(`[data-way="${w}"]`).style.display = 'none';
        ways.querySelector('.chip-row').append(V.make(`<button class="chip" style="display:inline-flex;align-items:center">${V.icon('other', 18)}</button>`));
        ways.querySelector('[data-way="transfer"]').lastChild.textContent = 'Перевод';
        ways.querySelector('.chip-row').style.gap = '7px';
        ways.querySelectorAll('[data-way] svg').forEach((x) => (x.style.display = 'none'));
        pick('c_fuel');
        [...cat.querySelectorAll('.chip')].forEach((c, i) => { if (i > 3 && c.dataset.cat !== 'c_fuel') c.style.display = 'none'; });
      },
      steps: [{ say: 'Вечером в «Деньгах»: снять чеки разом', do: async (page) => {
        await page.evaluate(() => V.footer.querySelector('.mantine-Button-root').click());
        await page.locator('.mantine-Modal-content').waitFor({ state: 'detached' });
        await page.waitForTimeout(600);
        await page.evaluate(() => {
          const { make, icon } = V;
          document.querySelector('#mg-place')?.remove();
          document.body.append(make(`<div class="v v-row" style="position:fixed;z-index:400;left:16px;right:16px;bottom:104px;background:#1c1c1e;color:#fff;border-radius:26px;padding:10px 10px 10px 18px"><span class="v-grow"><b style="display:block;font-weight:600;font-size:17px">Без чека: 3</b><span class="v-dim" style="color:rgba(255,255,255,.66)">за сегодня</span></span><button class="v-chip" style="background:#fff;color:#1c1c1e;font-weight:600">${icon('cam', 18)} Снять все</button></div>`));
        });
      } }],
    },
    {
      name: 'Панель у кнопки', kind: 'place', fixes: [4], cut: { y: 560, h: 284 },
      what: 'День, чем платили и чек в одной полоске над «Записать расход», под большим пальцем. Под суммой сразу категория.',
      plus: 'в кассе меньше, чем нужно: остальное одним касанием уходит на карту. Делит само, до филса.',
      say: 'Набрали 13,000: в кассе столько нет',
      dom: () => {
        const { amount, day, ways, footer, hide, type, make, icon, m, box } = V;
        hide(day, ways);
        type(amount, '13000');
        V.pick('parts');
        const part = (ic, x, on) => `<button style="flex:${on ? 1.3 : x === 'Чек' ? 0.75 : 1.15};height:48px;border-radius:16px;display:flex;align-items:center;justify-content:center;gap:7px;font-size:15px;font-weight:600;${on ? 'background:var(--app-card);box-shadow:0 1px 4px rgba(0,0,0,.14)' : ''}">${icon(ic, 19)}${x}</button>`;
        footer.style.background = 'var(--app-card)';
        V.dock = (way, line) => `<div class="v" data-dock style="margin-bottom:10px;padding-top:12px;border-top:.5px solid var(--app-hairline)">${line}<div class="v-row" style="gap:2px;padding:3px;background:var(--app-fill);border-radius:19px">${part('cal', 'Сегодня')}${part(...way, true)}${part('rcpt', 'Чек')}</div></div>`;
        footer.prepend(make(V.dock(['cash', 'Наличные'], `<div class="v-row v-sp" style="margin-bottom:10px"><span class="v-orange v-b tn" style="font-size:15px;padding-left:4px">Не хватает ${m(1300000 - box)}</span><button class="v-chip">${icon('card', 17)} Остаток картой</button></div>`)));
        footer.style.paddingTop = '0';
      },
      steps: [{ say: 'Коснулись «Остаток картой»', do: async (page) => {
        await page.evaluate(() => {
          const { make, m, box, icon } = V;
          const p = (ic, x) => `<span class="v-row tn v-b" style="gap:6px;font-size:15px">${icon(ic, 18)}${x}</span>`;
          document.querySelector('[data-dock]').replaceWith(make(V.dock(['split', 'Частями'], `<div class="v-row" style="height:44px;margin-bottom:10px;padding:0 4px;gap:14px">${p('cash', m(box))}<span class="v-dim">и</span>${p('card', m(1300000 - box))}<button style="margin-left:auto;width:44px;height:44px;display:grid;place-items:center">${icon('x', 18)}</button></div>`)));
        });
      } }],
    },
    {
      name: 'Пачка чеков', kind: 'act', fixes: [1, 3, 5], cut: { y: 290, h: 540 },
      against: 'сейчас лист начинается с суммы, а камера чека живёт отдельно, в «＋». Здесь они вместе.',
      what: '«Расход» в «Деньгах» сразу открывает камеру, как в «＋». Снимаете чек за чеком, набирать не надо. «Без чека» вернёт обычный лист. Самый смелый.',
      plus: 'несколько чеков за раз. Каждый станет своим расходом, со своим днём, магазином и категорией.',
      say: 'Снят третий чек',
      dom: () => {
        const { stack, seg, footer, hide, put, icon, paper } = V;
        hide(...[...stack.children].filter((x) => x !== seg));
        V.cam = put(footer, `<div class="v" style="margin-bottom:20px"><div style="position:relative;height:300px;border-radius:24px;background:#2c2c2e;overflow:hidden;display:grid;place-items:center">${paper('35.00', 160, 236, 'TOOLS').replace('background:#d9d9de', 'background:none;transform:rotate(-2deg)')}<span style="position:absolute;inset:16px 72px;border:2px solid rgba(255,255,255,.75);border-radius:18px"></span></div>
          <div class="v-row v-sp" style="margin-top:14px"><button class="v-row" style="gap:0;width:112px;height:56px;position:relative">${paper('60.00', 44, 54)}<span style="margin-left:-26px;box-shadow:0 0 0 2px var(--app-card);border-radius:10px">${paper('420.00', 44, 54, 'PARTS')}</span><span style="margin-left:8px;font-weight:600">2</span></button><button style="width:68px;height:68px;border-radius:50%;border:4px solid #1c1c1e;display:grid;place-items:center"><span style="width:52px;height:52px;border-radius:50%;background:#1c1c1e"></span></button><button class="v-chip" style="width:112px;justify-content:center">Без чека</button></div></div>`);
      },
      steps: [{ say: 'Готово: три расхода, проверить и записать', do: async (page) => {
        await page.evaluate(() => {
          const { put, footer, paper, icon, content } = V;
          V.cam.remove();
          const r = (sum, shop, a, b) => `<div class="v-line" style="min-height:84px">${paper(sum, 52, 62, shop)}<span class="v-grow"><span class="v-b" style="display:block;font-size:17px">${a}</span><span class="v-dim">${b}</span></span><span class="tn v-b" style="font-size:17px">${sum}</span></div>`;
          put(footer, `<div class="v" style="margin-bottom:20px"><div style="margin-top:-6px">${r('60.00', 'ENOC', 'Топливо', 'сегодня · наличные')}${r('420.00', 'PARTS', 'Запчасти', 'вчера · карта')}${r('35.00', 'TOOLS', 'Инструмент', 'сегодня · <span class="v-orange v-b">чем платили?</span>')}</div><button class="v-chip" style="margin:6px 0 16px">${icon('cam', 18)} Ещё чек</button><button class="v-main">${icon('ok')} Записать 3 на 515.00</button></div>`);
          content.scrollTo(0, 0);
        });
      } }],
    },
  ],
};
