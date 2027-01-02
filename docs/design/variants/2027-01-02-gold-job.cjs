/*
 * Экран заказа по золотым правилам — проба нового порядка (golden.md): убрать, потом предложить. Место назвал агент по разговору 02/01/2027, не карандаш.
 * Владелец: «исключительно по золотым правилам… скрывались, пока не вызову… экран был чист и дышащим… меньше текстов».
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-02-gold-job.cjs   Машина, клиент и суммы — придуманные.
 * Нужно соседнее описание 2027-01-01-32.cjs: из него заказ, WhatsApp и общие части.
 */
const { madeJob, playWa, kit } = require('./2027-01-01-32.cjs');
let job = '';

const tools = `(${kit.toString()})(); (${(() => {
  const { scr, make, icon, m, S } = window.V;
  const $ = (q) => scr.querySelector(q);
  const gone = (...qs) => qs.forEach((q) => scr.querySelectorAll(q).forEach((x) => { x.style.display = 'none'; }));
  // (the list moves its rows with an animation of its own: a still copy stands for it)
  const live = $('.job-lines'); const list = live.cloneNode(true); live.replaceWith(list);
  const head = $('.job-panel > .lg-row');
  const sums = $('.job-sums-box').closest('.list');
  sums.parentElement.style.marginTop = '16px';
  const LINES = [['FRONT LOWER ARM', 'GENUINE', 336], ['STABILIZER LINK', '× 2', 126], ['ENGINE MOUNTING', 'GENUINE', 273], ['LABOUR CHARGE', '', 420]];
  const big = (i, w) => i.replace(/width="\d+" height="\d+"/, `width="${w}" height="${w}"`);
  const down = `<span style="display:inline-flex;vertical-align:-2px;margin-left:5px;color:var(--app-label-2)">${icon.down}</span>`;
  const V = window.V;
  Object.assign(V, {
    $, gone, list, head, sums, LINES, big, down,
    /** The rows as they are, without what is touched once a month: the handle and the picture's square. */
    calmRows: () => { list.querySelectorAll('.sort-grip, .part-thumb, .kind-thumb').forEach((x) => x.remove()); list.querySelectorAll('.list-row').forEach((r) => { r.style.paddingLeft = '16px'; r.style.setProperty('--sep-left', '16px'); }); },
    /** The group is a heading, not a black button. */
    calmHead: (right = '') => { for (const x of head.children) x.style.display = 'none'; head.style.cssText += ';display:flex;align-items:center'; head.append(make(`<div class="v v-f" style="width:100%;justify-content:space-between;min-height:44px"><button style="font-size:17px;font-weight:600;height:44px;padding:0 4px">Основные работы${down}</button>${right}</div>`)); },
    truck: (n = '3/4') => `<button aria-label="Поставщики" style="height:44px;padding:0 4px 0 12px;display:flex;align-items:center;gap:7px;font-size:15px;font-weight:600">${big(icon.truck, 22)}${n}</button>`,
    /** Under the lines — the sum alone. */
    calmSums: () => { gone('.job-sums-acts', '.job-sums-earn'); $('.job-sums-main > span').insertAdjacentHTML('beforeend', ''); const t = $('.job-sums-main .mantine-Text-root'); t.style.marginLeft = 'auto'; t.insertAdjacentHTML('afterend', down); },
    oneStep: () => gone('.sticky-bar .bar-round'),
    /** The car and whose it is — one quiet row in the bar; the picture lives on «Машина». */
    calmTop: () => { gone('.job-head'); const e = $('.page-eyebrow'); e.textContent = 'Nadia Farouk · N 58213'; },
    menu: (top, rows, css = 'right:16px') => scr.append(make(`<div class="v" style="position:absolute;inset:0;z-index:60;background:rgba(0,0,0,.22)"><div class="v-card" style="position:absolute;${css};top:${top}px;width:250px;border-radius:18px;box-shadow:0 10px 40px rgba(0,0,0,.18)">${rows.map(([a, b = '', c = '']) => `<button class="v-r" style="--v-in:16px;min-height:50px;${c}"><span class="v-b" style="font-size:17px">${a}</span><span class="v-d" style="display:inline-flex;font-size:15px">${b}</span></button>`).join('')}</div></div>`)),
    eye: S('<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/><path d="M21 12c-2.4 4-5.4 6-9 6s-6.6-2-9-6c2.4-4 5.4-6 9-6s6.6 2 9 6"/>', 20, 1.8),
    bin: S('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 20), grip: S('<path d="M5 9h14M5 15h14"/>', 20), pct: icon.off,
  });
  V.calmAll = (right) => { gone('.chip-row', '.job-cover-take', '.nav-right [aria-label="Позвонить"]'); V.calmRows(); V.calmHead(right ?? V.truck()); V.calmSums(); V.oneStep(); };
}).toString()})()`;

const Q = (f) => async (page) => { await page.evaluate(f); };
const CHIPS = { what: 'подсказки работ', where: '«＋»' };
const GRIP = { what: 'порядок строк', where: 'удержать строку', seen: '«…» → «Порядок»' };
const PIC = { what: 'фото детали', where: 'касание строки' };
const SUM = { what: 'скидка, прибыль', where: 'касание суммы' };
const YES = { what: '«согласен устно»', where: 'касание статуса' };
const HEAD = { what: 'звонок и съёмка', where: 'касание имени, касание фото' };
const CART = { what: '«Заказать»', where: 'встаёт, когда клиент согласился' };

module.exports = {
  title: 'Экран заказа',
  page: 'Заказ · весь экран',
  get route() { return `/orders/${job || 'new'}`; },
  el: '.screen[data-role="top"] .job-body',
  whole: true,
  seed: async (page) => { job = await madeJob(page, 'gold'); },
  open: async (page) => { await page.locator('.screen[data-role="top"] .job-sums-box').waitFor(); await playWa(page); await page.waitForTimeout(400); },
  tools,
  always: [PIC, GRIP, CHIPS, HEAD, CART],
  wait: 2400,
  now: 'Три чёрных пятна спорят, что главное. Ручки, квадраты и советы видны всегда, хотя нужны редко.',
  study: {
    taps: { since: 'Счёт с 31/12/2026, два дня — для выводов мало.', items: [{ what: 'Строка детали', n: 6 }, { what: 'Поставщики', n: 2 }, { what: 'Заказать', n: 2 }, { what: 'Скидка', n: 1 }, { what: 'Владельцу', n: 1 }] },
    logic: [
      { bad: 'Чёрных кнопок три: группа, «Клиенту», «＋». Группа — просто заголовок, а выглядит главной.', fix: 'Чёрная — только отправка и «＋».' },
      { bad: 'У каждой строки ручка и квадрат фото. Четыре строки — восемь значков ради редкого дела.', fix: 'Показывать, когда коснулись строки.' },
      { bad: 'Корзина стоит бледной: заказать ещё нельзя, а место занято.', fix: 'Появляется, когда клиент согласился.' },
      { bad: 'Фото, имя, номер и вкладки — первая строка только на 270-м пункте из 844.', fix: 'Машину — в шапку или на её вкладку.' },
    ],
    less: ['Ряд советов: он уже есть в «＋».', '«GENUINE» у каждой строки — видно в карточке детали.', 'Круглую «✓» рядом с главной кнопкой.'],
  },
  variants: [
    {
      name: 'Тихий заказ', kind: 'place', pick: true, fixes: [1, 2, 3],
      what: 'Всё на своих местах, но тихо: строки без значков, группа — заголовок, внизу одна кнопка и «＋».',
      plus: 'счёт магазинов без кружка: «3/4» рядом с грузовиком.',
      like: '«Почта» iPhone: список чистый, правка — когда нужна.',
      hides: [SUM, YES], slower: 'скидка и прибыль — на касание', quick: { what: 'открыть деталь', now: 1, then: 1 },
      dom: () => { V.calmAll(); },
    },
    {
      name: 'Сразу строки', kind: 'place', fixes: [1, 2, 3, 4], against: 'фото машины наверху (v1.108, №120): здесь оно уходит на «Машину».',
      what: 'Машина и клиент — двумя строчками в шапке. Первая деталь — на 80 пунктов выше.',
      plus: 'касание имени машины открывает её вкладку, где бы вы ни были.',
      like: 'WhatsApp: имя в шапке чата, касание — всё о человеке.',
      hides: [{ what: 'фото и знак', where: 'вкладка «Машина»' }, SUM, YES], slower: 'скидка, прибыль и фото машины — на касание', quick: { what: 'открыть деталь', now: 1, then: 1 },
      dom: () => { V.calmAll(); V.calmTop(); const e = V.$('.page-eyebrow'); e.replaceChildren(V.make('<button class="v" style="border:0;background:none;padding:0;font-size:13px;color:#8b3dba;font-weight:600">Сказать цену · <span style="color:#d70015">29 ч</span> <span class="v-d" style="font-weight:400">· Nadia Farouk</span></button>')); window.V2top = V.list.getBoundingClientRect().top; },
    },
    {
      name: 'Вкладки в заголовке', kind: 'act', fixes: [1, 2, 3, 4], cut: { y: 0, h: 560 },
      what: 'Ряда вкладок нет. Касание «Заказ» открывает «Машину», «Историю», «Расходы». Как чипы доски, которые вы убрали в заголовок.',
      plus: 'в меню видно, где что-то ждёт: точка у «Машины».',
      like: 'ваш выбор на доске (№10): список — в заголовке.',
      hides: [{ what: 'вкладки', where: 'касание «Заказ»' }, SUM, YES], slower: '«Машина», «История», «Расходы» — на касание; свайп вбок остаётся', quick: { what: 'открыть деталь', now: 1, then: 1 },
      // (a swipe to the side still turns the page: one move, as now)
      dom: () => { V.calmAll(''); V.gone('.job-tabs', '.job-head-ids'); V.head.querySelector('.v').innerHTML = `<button style="font-size:24px;font-weight:700;height:44px;padding:0 4px">Заказ${V.down}</button>${V.truck()}`; },
      steps: [{ say: 'Коснулись «Заказ»', do: Q(() => { V.menu(212, [['Заказ', V.icon.ok], ['Машина', '<b style="width:8px;height:8px;border-radius:4px;background:#ff9500;align-self:center"></b>'], ['История'], ['Расходы']], 'left:16px'); }) }],
    },
    {
      name: 'Как в банке', kind: 'look', fixes: [1, 2, 3, 4],
      what: 'Сумма крупно сверху, под ней статус. Строки спокойные: название и цена.',
      plus: 'касание суммы — скидка и ваша прибыль; клиент у экрана её не увидит.',
      like: 'Wise: баланс крупно, под ним операции.',
      hides: [{ what: 'фото и знак', where: 'вкладка «Машина»' }, SUM, YES], slower: 'скидка, прибыль и фото машины — на касание', quick: { what: 'открыть деталь', now: 1, then: 1 },
      dom: () => { V.calmAll(); V.calmTop(); V.gone('.job-sums-box'); V.$('.job-head').before(V.make(`<div class="v" style="text-align:center;padding:14px 0 8px"><button style="font-size:40px;font-weight:700;letter-spacing:-.02em;line-height:1.1">${V.m(1155)}</button><br><button style="color:#8b3dba;font-weight:600;font-size:15px;height:44px">Сказать цену · <span style="color:#d70015">29 ч</span></button></div>`)); },
    },
    {
      name: 'Чек', kind: 'look', fixes: [1, 2, 3],
      what: 'Строки как в кассовом чеке: без карточек и линий, сумма под чертой. Самый лёгкий список.',
      plus: 'видно ровно то, что увидит клиент в смете.',
      like: 'свой приём — бумажный чек.',
      hides: [SUM, YES], slower: 'скидка и прибыль — на касание', quick: { what: 'открыть деталь', now: 1, then: 1 },
      dom: () => {
        V.calmAll(); V.gone('.job-sums-box');
        V.list.replaceWith(V.make(`<div class="v" style="padding:0 4px">${V.LINES.map(([a, b, c]) => `<div class="list-row" style="display:flex;min-height:50px;align-items:center;gap:10px;background:none;padding:0;border:0"><span class="v-b" style="font-size:16px">${a} <span class="v-d" style="font-size:15px">${b.startsWith('×') ? b : ''}</span></span>${V.m(c, 'font-size:16px')}</div>`).join('')}
          <button class="v-f" style="width:100%;justify-content:space-between;border-top:1px solid var(--mantine-color-text);margin-top:12px;padding-top:16px;font-weight:700;font-size:24px"><span>Итого</span>${V.m(1155)}</button></div>`));
      },
    },
    {
      name: 'Одна сумма', kind: 'look', fixes: [1, 2, 3, 4], against: 'строки видны сразу (v1.108). Здесь их открывают касанием: самый смелый.',
      what: 'Почти пусто: машина, сумма, кнопка. Позиции свёрнуты в одну строку.',
      plus: 'экран можно повернуть клиенту: лишнего на нём нет.',
      like: 'свой приём: машина, сумма, кнопка.',
      hides: [{ what: 'позиции', where: 'касание «4 позиции»' }, SUM, YES], slower: 'любая деталь — на касание, а их вы открываете чаще всего', quick: { what: 'отправить цену', now: 1, then: 1 },
      dom: () => {
        V.calmAll(''); V.gone('.job-head', '.job-sums-box', '.job-panel > .lg-row'); V.list.style.display = 'none';
        const pic = V.$('.job-cover img').src;
        V.list.before(V.make(`<div class="v" style="text-align:center;padding-top:8px"><div style="height:196px;border-radius:22px;background:url('${pic}') center/cover"></div><div style="font-size:16px;color:var(--app-label-2);margin:28px 0 4px">Nadia Farouk</div><button style="font-size:40px;font-weight:700;letter-spacing:-.02em;line-height:1.15">${V.m(1155)}</button><br><button style="margin-top:12px;height:44px;padding:0 20px;border-radius:22px;background:var(--app-card);font-weight:600;font-size:16px">4 позиции${V.down}</button></div>`));
      },
    },
    {
      name: 'Строка раскрылась', kind: 'act', fixes: [1, 2, 3], cut: { y: 200, h: 560 },
      what: 'В покое — только названия и цены. Коснулись строки — под ней её действия, остальные бледнеют.',
      plus: 'цену, фото и магазин меняют прямо тут, без листа поверх экрана.',
      like: 'свой приём: дело строки — в самой строке.',
      hides: [{ what: 'фото, магазин, удаление', where: 'касание строки' }, SUM], slower: 'фото детали, скидка и прибыль — на касание', quick: { what: 'сменить цену', now: 1, then: 1 },
      dom: () => { V.calmAll(); },
      steps: [{ say: 'Коснулись «FRONT LOWER ARM»', do: Q(() => {
        const rows = [...V.list.querySelectorAll('.list-row')];
        rows.slice(1).forEach((r) => { r.style.opacity = '.35'; });
        const b = (i, t, c = '') => `<button style="flex:1;height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:13px;${c}">${V.big(i, 22)}${t}</button>`;
        rows[0].after(V.make(`<div class="v" style="display:flex;padding:0 8px 10px">${b(V.pct, 'Цена')}${b(V.icon.cam, 'Фото')}${b(V.icon.truck, 'Магазин')}${b(V.bin, 'Убрать', 'color:#d70015')}</div>`));
      }) }],
    },
    {
      name: 'Сумма у пальца', kind: 'act', fixes: [1, 2, 3], cut: { y: 330, h: 514 },
      what: 'Карточки «Итого» нет: сумма уже стоит в кнопке. Касание шеврона на ней — скидка и прибыль.',
      plus: '«Округлить до 1,150» — первым в меню, без листа скидки.',
      like: 'свой приём: сумма не повторяется дважды.',
      hides: [{ what: 'итог, VAT, скидка, прибыль', where: 'шеврон в кнопке' }, { what: 'имя группы, пока она одна', where: '«…»' }], slower: 'скидка и прибыль — на касание', quick: { what: 'отправить цену', now: 1, then: 1 },
      dom: () => { V.calmAll(); V.gone('.job-sums-box'); V.head.querySelector('.v').firstElementChild.remove(); V.head.querySelector('.v').style.justifyContent = 'flex-end'; const b = V.$('.sticky-bar .mantine-Button-root'); b.style.paddingRight = '52px'; b.style.position = 'relative'; b.parentElement.style.position = 'relative'; b.after(V.make(`<button class="v" aria-label="Сумма" style="position:absolute;right:0;top:0;width:52px;height:52px;border:0;background:none;color:#fff;display:grid;place-items:center;transform:rotate(180deg)">${V.big(V.icon.down, 20)}</button>`)); },
      steps: [{ say: 'Коснулись шеврона', do: Q(() => { V.menu(526, [['Округлить', V.m(1150)], ['Скидка', V.pct], ['Прибыль', V.eye], ['VAT', V.m(55)]], 'left:78px'); }) }],
    },
    {
      name: '«Править»', kind: 'act', fixes: [1, 2, 3], cut: { y: 200, h: 560 },
      what: 'Ручки, фото и удаление появляются у всех строк сразу — по слову «Править».',
      plus: 'можно убрать или переставить несколько строк подряд, не открывая каждую.',
      like: '«Почта» и «Будильник» iPhone: «Править» в углу.',
      hides: [{ what: 'порядок, фото, удаление', where: '«Править»' }, { what: 'поставщики', where: 'касание детали' }, SUM], slower: 'поставщики, скидка и прибыль — на касание', quick: { what: 'открыть деталь', now: 1, then: 1 },
      dom: () => { V.calmAll('<button style="height:44px;padding:0 4px;font-size:16px;color:var(--app-label-2)">Править</button>'); },
      steps: [{ say: 'Коснулись «Править»', do: Q(() => {
        V.head.querySelector('.v').lastElementChild.textContent = 'Готово';
        for (const r of V.list.querySelectorAll('.list-row')) { r.prepend(V.make('<span class="v" style="width:22px;height:22px;border-radius:11px;background:#d70015;color:#fff;display:grid;place-items:center;flex-shrink:0;margin-right:12px"><b style="width:10px;height:2px;background:#fff;display:block"></b></span>')); r.append(V.make(`<span class="v v-d" style="width:36px;display:grid;place-items:center">${V.grip}</span>`)); }
      }) }],
    },
    {
      name: 'Сам ведёт', kind: 'place', fixes: [1, 2, 3], cut: { y: 200, h: 644 },
      what: 'Внизу одна кнопка, и она всегда — следующий шаг. «＋» переехал в конец списка, к строкам.',
      plus: 'клиент согласился — кнопка сама стала «Заказать детали». Искать корзину не нужно.',
      like: 'Airbnb: одна кнопка внизу страницы жилья.',
      hides: [{ what: 'корзина', where: 'главная кнопка на своём шаге' }, SUM], slower: 'скидка и прибыль — на касание', quick: { what: 'заказать детали', now: 1, then: 1 },
      dom: () => {
        V.calmAll(); document.querySelectorAll('.tab-plus').forEach((x) => { x.style.display = 'none'; });
        V.$('.sticky-bar .mantine-Group-root').style.width = '100%'; V.$('.sticky-bar .bar-swap').style.cssText += ';flex:1;width:auto;max-width:none;margin-right:0'; V.$('.sticky-bar').style.paddingRight = '16px';
        V.list.append(V.make(`<div class="v"><button style="height:52px;padding:0 16px;font-size:16px;color:var(--app-label-2);display:flex;align-items:center;gap:8px">${V.icon.plus} Добавить</button></div>`));
      },
      say: 'Цена не отправлена',
      steps: [{ say: 'Клиент согласился', do: Q(() => { V.$('.sticky-bar .mantine-Button-label').textContent = 'Заказать детали · 3'; V.$('.sticky-bar .mantine-Button-section')?.replaceChildren(V.make(`<span style="display:inline-flex">${V.icon.cart}</span>`)); V.$('.phase-state-says').textContent = 'Клиент согласен'; }) }],
    },
  ],
};
