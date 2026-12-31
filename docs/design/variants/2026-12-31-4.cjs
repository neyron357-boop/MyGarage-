/* «10 вариантов», замечание №4 (31/12/2026): карточка заказа на доске ПК («Карточки», 1920×1014). Выбрал владелец, без объяснений. */
const demo = require('./board-demo.cjs');
// Two rows of the board: both cards of «Мне», one of a customer, one in work.
const ROW = ['41873', '', '20418', '73915', '60331', '52207', '18846', '36028', '15507', '66302', '90162'];
const FOUR = { x: 96, y: 112, w: 1196, h: 588 };
const TWO = { x: 96, y: 112, w: 598, h: 588 };
const WIDE = { x: 96, y: 112, w: 1348, h: 588 };
// The time promised — on the photo; days of one's own delay — red (what «Сейчас» lacks), where the card stays as it is.
const MEND = '.dcard .dmarks{position:absolute;left:10px;top:10px}.dcard .ddue{background:#fff;border-radius:12px;height:24px;padding:0 9px}.dstep[data-late] .dstep-time{color:#c4001a!important}';
const NEAR = { x: 96, y: 112, w: 897, h: 588 };

module.exports = {
  n: 4,
  title: 'Карточка заказа',
  page: 'Доска · ПК · «Карточки»',
  route: '/',
  screen: [1920, 1014],
  el: 'article.dcard',
  now: 'Фото, статус, число строк, дни, машина, сумма, номер, имя, работы, PDF — десять вещей. Щелчок открывает заказ, дело делается уже там.',
  cut: FOUR,
  seed: demo.seed,
  open: demo.first(ROW),
  tools: demo.tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026 — один день, выводов по нему не делаю.', items: [{ what: 'Карточка заказа', n: 0 }] },
    logic: [
      { bad: 'Карточка говорит «Сказать цену», но сделать этого с неё нельзя: открыть заказ, найти кнопку, вернуться. И так с каждой машиной.', fix: 'Дело — прямо на карточке.' },
      { bad: '199.50 у Sportage выглядит готовой суммой, а три позиции из пяти без цены. PDF рядом открывает смету, где они по 0.00.', fix: 'Неполную сумму показать неполной, PDF — только у готовой.' },
      { bad: 'Просрочка на ПК не красная: готовая смета, которую две недели не сказали, — как вчерашняя. На телефоне красная.', fix: 'Дни своей просрочки — красным.' },
      { bad: '«Нужна цена» и «Сказать цену» — разные дела, а плашка одного цвета.', fix: 'Развести видом или словом.' },
      { bad: 'Нижняя строка показывает работы с ценой, а то, на что цены нет, обрезано или спрятано в «+2».', fix: 'Писать то, что ждёт цены.' },
      { bad: 'Обещанный срок налезает на дни в плашке: не прочесть ни то, ни другое.', fix: 'Сроку — своё место.' },
      { bad: 'Больше половины карточки — фото. Без своего снимка это картинка модели с чужим номером: два Lancer не отличить.', fix: 'Крупно то, что у машин разное.' },
      { bad: 'Нет имени клиента — на его месте пусто. Карточка просит сказать цену, а сказать некому.', fix: 'На пустом месте — «＋ Телефон».' },
    ],
    less: ['PDF у машин, где цены ещё не все.', '«· 3 lines» у готовой сметы: число ничего не решает.', '«AED» на каждой карточке.', 'Большое фото там, где своего снимка нет.', 'Обрезанный список всех работ.'],
  },
  variants: [
    {
      name: 'Дело — кнопкой', kind: 'place', pick: true, fixes: [1, 2, 3, 4, 5, 6, 8],
      what: 'Вместо плашки — одна кнопка внизу. Чёрная, когда ход ваш, серая, когда чужой. Дни справа сверху, просрочка красная.',
      plus: 'шаг любой машины с доски: поставить цену, отправить, напомнить, выдать. Отправка — как всегда через «Проверить и отправить».',
      against: 'из трёх рисунков доски (v1.125) вы выбрали «Список и машину», а рисунок с кнопкой на карточке — нет. Здесь она одна и заменяет плашку.',
      dom: () => {
        const { swap, step, icon, m, pic } = V;
        swap((c) => {
          const [w, i, my] = step(c);
          const sub = c.kind === 'needPrice' ? `<span style="color:#69317f">No price: ${c.open.map((l) => l.name).join(', ')}</span>` : c.due ? `<span class="v-row" style="gap:4px;color:#9a5b00">${V.icon.clock} tomorrow 18:00</span>` : c.lines.map((l) => l.name).join(' · ');
          return `<article class="v-card">${pic(c, '100%', 128, 0)}<div style="padding:10px 12px 12px"><div class="v-row v-sp"><b class="v-clip">${c.name}</b><b class="v-num ${c.late ? 'v-red' : 'v-dim'}" style="font-size:13px">${c.time}</b></div>
            <div class="v-row" style="height:24px;margin-top:3px">${c.plate || '<span class="v-dim v-s">No plate</span>'}<span class="v-dim v-s v-clip">${c.who}</span></div><div class="v-s v-clip" style="margin-top:4px">${sub || c.what}</div>
            <button class="v-btn ${my ? 'v-ink' : ''}" style="width:100%;height:38px;border-radius:10px;margin-top:9px">${icon[i]} ${w}</button></div></article>`;
        });
      },
    },
    {
      name: 'Цена на месте', kind: 'act', fixes: [1, 2, 3, 5, 6], cut: TWO, css: MEND,
      what: 'Щёлкнули по плашке — фото уступает место позициям без цены. Набрали, Enter, следующая. Карточка размера не меняет.',
      plus: 'цена ставится, не открывая заказ; рядом серым — сколько брали за это в прошлый раз. Сама она в поле не встаёт.',
      dom: () => { for (const c of V.cars) if (c.kind === 'needPrice') { c.el.querySelector('.dcard-doc')?.remove(); const a = c.el.querySelector('.dcard-amount'); if (a) a.outerHTML = `<span class="dcard-amount v" style="color:var(--app-label-2)">${V.m(c.sum)} + ?</span>`; const w = c.el.querySelector('.dcard-what'); w.textContent = c.open.map((l) => l.name).join(' · '); } },
      steps: [{ say: 'Коснулись «Price needed» — поля вместо фото', do: (page) => page.evaluate(() => {
        const c = V.car('41873');
        const last = ['45 · Nov', '120 · Oct'];
        c.el.querySelector('.dcard-pic').outerHTML = `<span class="v" style="display:block;aspect-ratio:16/9;padding:10px 12px;background:#fff"><span class="v-row v-sp" style="height:26px"><b style="font-size:13px">Price, AED</b><span class="v-dim">${V.icon.x}</span></span>${c.open.map((l, i) => `<span class="v-row v-sp" style="height:52px"><span style="min-width:0"><span class="v-clip" style="display:block;font-size:13px">${l.name}</span><span class="v-dim v-s">${last[i]}</span></span><span class="v-in ${i ? 'v-in0' : ''}" style="width:86px">${i ? '' : '45'}</span></span>`).join('')}</span>`;
      }) }],
    },
    {
      name: 'Билет', kind: 'look', fixes: [2, 3, 5, 6, 7], cut: WIDE,
      what: 'Фото слева и маленькое, как в списке на телефоне. На экране 28 машин вместо 18, и видно, на чём каждая стоит.',
      plus: 'полоска готовности: сколько позиций с ценой, сколько ждёт. Полная — можно говорить клиенту.',
      dom: () => {
        const { swap, m, pic, icon } = V;
        swap((c) => `<article class="v-card v-row" style="height:108px;gap:0;align-items:stretch">${pic(c, 116, 108, 0)}<div style="flex:1;min-width:0;padding:9px 12px;display:flex;flex-direction:column"><div class="v-row v-sp"><b class="v-clip">${c.name}</b><b class="v-num ${c.open.length ? 'v-dim' : ''}" style="font-weight:600">${c.sum ? m(c.sum) : ''}</b></div>
          <div class="v-row" style="height:24px;margin-top:2px">${c.plate || '<span class="v-dim v-s">No plate</span>'}<span class="v-dim v-s v-clip" style="flex:1">${c.who}</span>${c.due ? `<span class="v-row v-s" style="gap:3px;color:#9a5b00">${icon.clock}18:00</span>` : ''}</div>
          <div class="v-row v-sp v-s" style="margin-top:4px"><span class="v-clip" ${c.open.length ? 'style="color:#69317f;font-weight:600"' : ''}>${c.open.length ? c.open.map((l) => l.name).join(', ') : c.word.replace(/ · .*/, '')}</span><b class="v-num ${c.late ? 'v-red' : 'v-dim'}" style="flex-shrink:0">${c.time}</b></div>
          <div class="v-row" style="gap:3px;margin-top:auto">${c.lines.map((l) => `<b style="flex:1;height:4px;border-radius:2px;${l.sum ? 'background:#1c1c1e' : 'background:#e0cdea'}"></b>`).join('')}</div></div></article>`, 'repeat(auto-fill,minmax(380px,1fr))');
      },
    },
    {
      name: 'Номер — главный', kind: 'look', fixes: [2, 3, 7], against: 'карточка с большим фото — ваш выбор вида; здесь фото остаётся маленьким.',
      what: 'Картинка модели повторяется, номер — никогда. Он крупный, как на самой машине, фото — в углу. 36 машин на экране вместо 18.',
      plus: '«3rd visit» у того, кто уже был: касание — прошлые заказы и цены, до того как назвать новую.',
      dom: () => {
        const { swap, m, pic } = V;
        const seen = { 73915: '3rd visit', 15507: '2nd visit', 66302: '5th visit' };
        swap((c) => `<article class="v-card" style="height:132px;padding:12px 14px;display:flex;flex-direction:column"><div class="v-row v-sp" style="align-items:flex-start">${c.plate ? `<div style="height:40px;transform:scale(2);transform-origin:0 0;width:88px">${c.plate}</div>` : `<b style="font-size:20px;line-height:40px">No plate</b>`}${pic(c, 74, 48, 8)}</div>
          <div class="v-row" style="margin-top:9px"><b class="v-clip">${c.name}</b><span class="v-dim v-clip" style="flex:1">${c.who}</span>${seen[c.number] ? `<b class="v-s" style="padding:2px 8px;border-radius:9px;background:var(--app-fill)">${seen[c.number]}</b>` : ''}</div>
          <div class="v-row v-sp" style="margin-top:auto"><span class="v-s" style="font-weight:600;color:${V.step(c)[2] ? '#69317f' : 'var(--app-label-2)'}">${c.word.replace(/ · .*/, '')} <span class="${c.late ? 'v-red' : 'v-dim'}">${c.time}</span></span><b class="v-num">${c.sum ? `${m(c.sum)}${c.open.length ? ' + ?' : ''}` : ''}</b></div></article>`);
      },
    },
    {
      name: 'Дни', kind: 'look', fixes: [2, 3, 7],
      what: 'Громкое — одно число: сколько машина стоит. Меньше двух дней — серое, дольше — чёрное, ваша просрочка — красная.',
      plus: 'полоска под числом: чьи это были дни — ваши, клиента, магазина, механиков. Приложение считает по фактам заказа.',
      dom: () => {
        const { swap, m, pic } = V;
        const C = { me: '#8a4fa3', client: '#d08a1d', supplier: '#1f9c8f', mech: '#3b82c4', away: '#b5b5ba' };
        const part = { needPrice: [['mech', 1], ['me', 5]], tellPrice: [['mech', 1], ['supplier', 2], ['me', 6]], waitAnswer: [['mech', 1], ['me', 2], ['client', 7]], work: [['me', 1], ['client', 1], ['mech', 3]] };
        const N = { me: 'us', client: 'customer', supplier: 'shop', mech: 'mechanics' };
        swap((c) => {
          const p = part[c.kind] ?? [['mech', 1]];
          const all = p.reduce((s, x) => s + x[1], 0);
          const top = [...p].sort((a, z) => z[1] - a[1])[0];
          const d = c.days || 1;
          return `<article class="v-card" style="height:178px;padding:12px 14px;display:flex;flex-direction:column"><div class="v-row v-sp"><div class="v-row" style="align-items:baseline;gap:6px"><b class="v-num ${c.late ? 'v-red' : d < 3 ? 'v-dim' : ''}" style="font-size:52px;line-height:56px;font-weight:650;letter-spacing:-.03em">${d}</b><span class="v-dim">${d === 1 ? 'day' : 'days'}</span></div>${pic(c, 96, 60, 9)}</div>
            <div style="display:flex;gap:2px;margin-top:9px">${p.map(([k, n]) => `<b style="flex:${n / all};height:6px;border-radius:3px;background:${C[k]}"></b>`).join('')}</div><div class="v-dim v-s" style="margin-top:4px">${Math.max(1, Math.round((d * top[1]) / all))} d — ${N[top[0]]}</div>
            <div class="v-row v-sp" style="margin-top:auto"><b class="v-clip">${c.name}</b><b class="v-num">${c.sum ? `${m(c.sum)}${c.open.length ? ' + ?' : ''}` : ''}</b></div><div class="v-row" style="height:24px">${c.plate}<span class="v-dim v-s v-clip" style="flex:1">${c.who}</span><b class="v-s" style="color:${V.step(c)[2] ? '#69317f' : 'var(--app-label-2)'}">${c.word.replace(/ · .*/, '')}</b></div></article>`;
        });
      },
    },
    {
      name: 'Фото и номер', kind: 'look', fixes: [3], against: 'вы просили на карточке машину, номер и имя (v0.81). Здесь имя и сумма — только под мышью.',
      what: 'Убрано почти всё: чистое фото, номер и дни. Точка — ход ваш. Остальное появляется под мышью.',
      plus: 'печатаете цифры прямо на доске, без поля поиска: «204» — остальные машины гаснут, Enter открывает.',
      css: '.v-off{opacity:.16;filter:grayscale(1)}', cut: NEAR,
      dom: () => {
        V.swap((c) => `<article style="height:196px">${V.pic(c, '100%', 159, 12)}<div class="v-row v-sp" style="height:36px;padding:0 2px">${c.plate || `<b>${c.name}</b>`}<span class="v-row" style="gap:6px">${V.step(c)[2] ? '<b style="width:8px;height:8px;border-radius:4px;background:#1c1c1e"></b>' : ''}<b class="v-num ${c.late ? 'v-red' : 'v-dim'}" style="font-size:13px">${c.time}</b></span></div></article>`);
      },
      steps: [{ say: 'Набрали «204» — осталась одна', cut: NEAR, do: (page) => page.evaluate(() => {
        for (const c of V.cars) if (!c.number.includes('204')) c.el.classList.add('v-off');
        document.body.append(V.make('<div class="v" style="position:fixed;left:496px;top:570px;z-index:99;padding:12px 24px;border-radius:14px;background:#1c1c1e;color:#fff;font-size:26px;letter-spacing:.08em"><b>204</b></div>'));
      }) }],
    },
    {
      name: 'Чек', kind: 'look', fixes: [2, 3, 5, 7],
      what: 'Как чек на кухне: позиции целиком, у ненайденной цены — пустое место. Плашка не нужна: дырка видна сама.',
      plus: 'механик сказал «сделал» — щелчок по кружку закрывает позицию прямо на доске, и видно, сколько осталось.',
      against: 'фото здесь размером с марку, а доска с фото — ваш выбор.',
      dom: () => {
        const { swap, m, pic } = V;
        swap((c) => `<article class="v-card" style="height:275px;padding:12px 14px;display:flex;flex-direction:column"><div class="v-row">${pic(c, 58, 40, 7)}<div style="flex:1;min-width:0"><div class="v-row v-sp"><b class="v-clip">${c.name}</b><b class="v-num v-s ${c.late ? 'v-red' : 'v-dim'}">${c.time}</b></div><div class="v-row" style="height:22px">${c.plate}<span class="v-dim v-s v-clip">${c.who}</span></div></div></div>
          <div style="margin-top:9px;flex:1">${c.lines.slice(0, 5).map((l, i) => `<div class="v-row" style="height:30px;font-size:13px"><b style="width:15px;height:15px;border-radius:8px;flex-shrink:0;${c.kind === 'work' && !i ? 'background:#1e7b3a' : 'box-shadow:inset 0 0 0 1.5px #b5b5ba'}"></b><span class="v-clip" style="flex:1">${l.name}</span>${l.sum ? `<b class="v-num">${m(l.sum)}</b>` : '<b style="width:62px;height:20px;border-bottom:1.5px solid #8a4fa3"></b>'}</div>`).join('') || `<div class="v-dim" style="padding-top:8px">${c.what}</div>`}</div>
          <div class="v-row v-sp" style="border-top:1.5px dashed #d1d1d6;padding-top:9px"><b class="v-num" style="font-size:17px">${c.sum ? m(c.sum) : ''}</b><span class="v-s" style="font-weight:600;color:${c.open.length ? '#69317f' : 'var(--app-label-2)'}">${c.open.length ? `${c.open.length} left` : c.word.replace(/ · .*/, '')}</span></div></article>`);
      },
    },
    {
      name: 'Последнее слово', kind: 'place', fixes: [2, 3, 7, 8], cut: WIDE,
      what: 'Заказ — это разговор. Внизу карточки последние слова клиента, как в списке WhatsApp: чёрным — ждёт ответа, серым — писали вы.',
      plus: 'видно, кто молчит, и можно ответить, не уходя с доски. Чата нет — на его месте «＋ Phone».',
      dom: () => {
        const { swap, m, pic, icon } = V;
        const say = { 73915: ['Steven: how much for all?', '2 h', 1], 20418: ['Victor: any news?', '1 d', 1], 90162: ['You: checking the steering', '6 d', 0], 36028: ['Omar: ok, waiting price', '3 d', 1], 15507: ['You: quote sent', '8 d', 0], 66302: ['Hassan: go ahead', '2 d', 0], 60331: ['Blue Palm: when is it ready?', '3 h', 1], 52207: ['You: the car is here', '3 d', 0], 18846: ['Leila: is it expensive?', '5 h', 1] };
        swap((c) => {
          const w = say[c.number] ?? (c.who ? ['No messages', '', 0] : null);
          return `<article class="v-card" style="height:178px;padding:12px;display:flex;flex-direction:column"><div class="v-row" style="align-items:flex-start;gap:12px">${pic(c, 112, 84, 9)}<div style="flex:1;min-width:0"><div class="v-row v-sp"><b class="v-clip" style="font-size:15px">${c.name}</b><b class="v-num">${c.sum ? `${m(c.sum)}${c.open.length ? ' + ?' : ''}` : ''}</b></div><div class="v-row" style="height:27px">${c.plate || '<span class="v-dim v-s">No plate</span>'}<span class="v-dim v-s v-clip">${c.who}</span></div><div class="v-row v-s" style="margin-top:3px;font-weight:600;color:${V.step(c)[2] ? '#69317f' : 'var(--app-label-2)'}"><span class="v-clip">${c.word.replace(/ · .*/, '')}</span><span class="v-num ${c.late ? 'v-red' : 'v-dim'}">${c.time}</span></div></div></div>
            ${w ? `<div class="v-row" style="margin-top:auto;height:46px;padding:0 12px;border-radius:12px;background:var(--app-canvas,#f2f2f7)"><span class="v-clip" style="flex:1;${w[2] ? 'font-weight:650' : 'color:var(--app-label-2)'}">${w[0]}</span><span class="v-dim v-s">${w[1]}</span>${w[2] ? '<b style="width:9px;height:9px;border-radius:5px;background:#1c1c1e"></b>' : ''}</div>` : `<div class="v-row" style="margin-top:auto;height:46px;padding:0 12px;border-radius:12px;box-shadow:inset 0 0 0 1.5px #c7c7cc;font-weight:600">${icon.plus} Phone</div>`}</article>`;
        }, 'repeat(auto-fill,minmax(380px,1fr))');
      },
    },
    {
      name: 'Не сейчас', kind: 'act', fixes: [3, 6], cut: TWO,
      what: 'Карточка прежняя, под мышью «Later». Отложенная машина складывается в узкую полоску и не мешает.',
      plus: 'сама возвращается наверх в свой день или раньше, если клиент ответил или пришла цена.',
      css: MEND,
      dom: () => {
        const cap = V.make(`<div class="v v-row" style="position:absolute;z-index:5;right:10px;top:112px;gap:0;background:#fff;border-radius:18px;padding:3px;box-shadow:0 1px 6px rgb(0 0 0/.25);font-size:13px;font-weight:600">${['Tomorrow', 'Monday', 'Pick'].map((x, i) => `<span style="padding:6px 11px;border-radius:15px;${i === 1 ? 'background:#1c1c1e;color:#fff' : ''}">${x}</span>`).join('')}</div>`);
        V.car('41873').el.append(cap);
      },
      steps: [{ say: '«Monday» — свернулась в полоску под доской', do: (page) => page.evaluate(() => {
        const c = V.car('41873');
        const bar = (x, till) => `<div class="v-card v-row" style="height:56px;padding:4px 14px 4px 4px;width:283px;flex-shrink:0">${V.pic(x, 62, 48, 9)}<span style="min-width:0;flex:1"><b class="v-clip" style="display:block">${x.name}</b><span class="v-dim v-s">${x.number}</span></span><b class="v-s">${till}</b></div>`;
        c.el.style.display = 'none';
        V.grid.append(V.make(`<div class="v" style="grid-column:1/-1;order:75"><div class="v-h" style="margin:4px 0 10px">Later <span class="v-dim">2</span></div><div class="v-row" style="gap:16px">${bar(c, 'Mon')}${bar(V.car('90162'), 'Sat')}</div></div>`));
        V.car('90162').el.style.display = 'none';
      }) }],
    },
    {
      name: 'Кому сказать', kind: 'act', fixes: [2, 3, 6, 8], cut: TWO,
      what: 'Нижняя строка — человек, а не список работ: чат и звонок рядом с именем. Нет клиента — там поле телефона.',
      plus: 'телефон вписывают прямо на доске, и видно, прочитал ли клиент смету.',
      css: MEND,
      dom: () => {
        for (const c of V.cars) {
          const { icon, make } = V;
          c.el.querySelector('.dcard-doc')?.remove();
          c.el.querySelector('.dcard-who').textContent = '';
          if (c.open.length) { const a = c.el.querySelector('.dcard-amount'); if (a) a.outerHTML = `<span class="dcard-amount v v-dim">${V.m(c.sum)} + ?</span>`; }
          c.el.querySelector('.dcard-pic').style.aspectRatio = '283/143';
          const w = c.el.querySelector('.dcard-what');
          c.el.querySelector('.dcard-body').style.height = '132px';
          w.style.cssText = 'height:40px;margin-top:8px;display:block;overflow:visible';
          w.replaceChildren(make(c.who ? `<span class="v v-row" style="height:40px;border-top:1px solid #e5e5ea"><span class="v-clip" style="flex:1"><b>${c.who}</b>${c.kind === 'waitAnswer' ? ' <span class="v-dim v-s">read 2 d ago</span>' : ''}</span><span class="v-round" style="width:32px;height:32px">${icon.chat}</span><span class="v-round" style="width:32px;height:32px">${icon.call}</span></span>` : `<span class="v v-row" data-ask style="height:38px;border-radius:10px;padding:0 10px;box-shadow:inset 0 0 0 1.5px #c7c7cc;color:var(--app-label-2);font-size:14px">${icon.call} Phone</span>`));
        }
      },
      steps: [{ say: 'Вписали номер — клиент узнан, можно говорить цену', do: (page) => page.evaluate(() => {
        const box = [...document.querySelectorAll('[data-ask]')][1];
        box.outerHTML = `<span class="v v-row" style="height:40px;border-top:1px solid #e5e5ea"><span class="v-clip" style="flex:1"><b>Tarek Aziz</b> <span class="v-dim v-s">was here in Oct</span></span><span class="v-btn v-ink" style="height:32px;font-size:13px">${V.icon.send} Send</span></span>`;
      }) }],
    },
  ],
};
