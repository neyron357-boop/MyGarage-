/*
 * №41 — заказ, плитки под строками: Скидка, Поставщики, Заказать, Владельцу.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-41.cjs   Машина, клиент, магазины и суммы — придуманные.
 * Нужно соседнее описание 2027-01-01-32.cjs: из него заказ, WhatsApp и общие части. Листы за плитками — №32 и №33.
 */
const { madeJob, playWa, kit } = require('./2027-01-01-32.cjs');
let job = '';

async function open(page) {
  await page.locator('.screen[data-role="top"] .add-extras').waitFor();
  await playWa(page);
  await page.waitForTimeout(500);
}

const tools = `(${kit.toString()})(); (${(() => {
  const { scr, make, icon, S } = window.V;
  icon.pct = S('<circle cx="12" cy="12" r="9"/><path d="M9 15l6-6M9.5 9.5v.01M14.5 14.5v.01"/>', 20);
  /** What we pay is never in sight by itself: behind the eye, as the job's own «Расход». */
  icon.eye = S('<path d="M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0"/><path d="M21 12c-2.4 4-5.4 6-9 6s-6.6-2-9-6c2.4-4 5.4-6 9-6s6.6 2 9 6"/>', 18, 1.8);
  const $ = (q) => scr.querySelector(q);
  const panel = $('.job-panel');
  // (the list moves its rows with an animation of its own: a still copy stands for it)
  const list = $('.job-lines'); const still = list.cloneNode(true); list.replaceWith(still);
  const tiles = $('.add-extras'), chips = $('.job-panel .fade-row'), sums = $('.job-sums-box'), head = $('.job-panel .lg-row');
  /** In the place of the tiles (or nothing). */
  const inPlace = (html) => { const n = html ? make(`<div class="v" style="margin-top:10px">${html}</div>`) : null; if (n) tiles.after(n); tiles.style.display = 'none'; return n; };
  /** A row inside the «Итого» card, under the sum. */
  const inSums = (html) => { const n = make(`<div class="v" style="border-top:.5px solid var(--app-hairline);margin:0 16px">${html}</div>`); $('.job-sums-total').after(n); return n; };
  const words = (from, to) => { const w = document.createTreeWalker(scr, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) if (from.test(t.data)) t.data = t.data.replace(from, to); };
  const badge = (t, c = '#1c1c1e') => `<span style="position:absolute;top:-5px;right:-5px;min-width:22px;height:20px;padding:0 6px;border-radius:10px;background:${c};color:#fff;font-size:12px;font-weight:700;display:grid;place-items:center;box-shadow:0 0 0 2px var(--app-canvas,#f2f2f7)">${t}</span>`;
  Object.assign(window.V, { $, panel, still, tiles, chips, sums, head, inPlace, inSums, words, badge });
}).toString()})()`;

const Q = (f) => async (page) => { await page.evaluate(f); };

module.exports = {
  n: 41,
  title: 'Плитки под строками заказа',
  page: 'Заказ · Скидка, Поставщики, Заказать, Владельцу',
  get route() { return `/orders/${job || 'new'}`; },
  el: '.screen[data-role="top"] .add-extras',
  seed: async (page) => { job = await madeJob(page, 'tiles'); },
  open,
  tools,
  wait: 2600,
  now: 'Четыре одинаковые плитки. Какая нужна сейчас и что уже сделано — не видно.',
  cut: { y: 196, h: 648 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало.',
      items: [{ what: 'Поставщики', n: 2 }, { what: 'Заказать', n: 2 }, { what: 'Скидка', n: 1 }, { what: 'Владельцу', n: 1 }, { what: 'Для сравнения: строка детали', n: 6 }],
    },
    logic: [
      { bad: '«Заказать» выглядит как все, но смета клиенту ещё не ушла. Плитка откроет лист, а заказать там нельзя: сначала «да» клиента.', fix: 'Пока нельзя — «Заказать» бледная или её нет.' },
      { bad: '«Поставщики» одинаковая всегда: спросили четверых, трое ответили, цены стоят — по плитке не видно.', fix: 'Показать счёт ответов или сами магазины.' },
      { bad: '«Скидка» и «Владельцу» — про сумму, а стоят отдельно от «Итого»: между ними ряд советов.', fix: 'Всё про сумму — в карточке «Итого».' },
      { bad: '«Владельцу» — отчёт о прибыли. А «да» владельца на закупку — в «Заказать». Из слова это не понять.', fix: 'Назвать прямо: «Прибыль владельцу».' },
    ],
    less: ['Белые карточки вокруг каждой плитки: четыре пятна ради четырёх слов.', 'Строка советов под плитками: её можно держать в «＋».', '«Заказать», пока клиент не согласился.'],
  },
  variants: [
    {
      name: 'По своим местам', kind: 'place', pick: true, fixes: [1, 2, 3, 4],
      what: 'Ряда плиток нет. Про детали — два значка справа от «Основные работы». Про сумму — две кнопки в карточке «Итого».',
      plus: 'на грузовике счёт ответов: трое из четырёх магазинов уже ответили. Корзина бледная, пока клиент не согласен.',
      dom: () => {
        const { inPlace, inSums, head, make, icon, badge } = V;
        inPlace('');
        head.style.cssText += ';display:flex;align-items:center;gap:8px';
        head.append(make(`<div class="v v-f" style="margin-left:auto;gap:10px;padding-right:4px"><button style="position:relative;width:48px;height:44px;border-radius:22px;background:var(--app-card);display:grid;place-items:center">${icon.truck.replace(/"20"/g, '"23"')}${badge('3/4')}</button><button style="width:48px;height:44px;border-radius:22px;background:var(--app-card);display:grid;place-items:center"><span style="opacity:.35;display:inline-flex">${icon.cart.replace(/"20"/g, '"23"')}</span></button></div>`));
        inSums(`<div class="v-f" style="gap:8px;padding:10px 0"><button class="v-pill" style="flex:1;padding:0 8px">${icon.pct} Скидка</button><button class="v-pill" style="flex:1.5;padding:0 8px">${icon.owner} Прибыль владельцу</button></div>`);
      },
    },
    {
      name: 'Только нужные', kind: 'look', fixes: [1], cut: { y: 262, h: 582 },
      what: 'Вместо четырёх плиток — только нужные сейчас. Все цены стоят — «Поставщики» не нужны, клиент не согласен — рано «Заказать».',
      plus: 'клиент согласился — «Закупка» встаёт сама: у скольких магазинов, сумма под глазом. Сейчас та же плитка «Заказать».',
      dom: () => {
        const { inPlace, icon } = V;
        const b = (i, t) => `<button style="flex:1;height:52px;border-radius:18px;background:var(--app-card);font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center;gap:9px;white-space:nowrap">${i}${t}</button>`;
        inPlace(`<div class="v-f">${b(icon.pct, 'Скидка')}${b(icon.owner, 'Владельцу')}</div>`);
      },
      say: 'Смета ещё не ушла',
      steps: [{ say: 'Клиент согласился', do: Q(() => {
        const { panel, icon, words, scr, make, chips } = V;
        panel.querySelector('.v').innerHTML = `<button style="width:100%;height:58px;border-radius:18px;background:var(--app-card);display:flex;align-items:center;gap:12px;padding:0 16px;font-size:17px;font-weight:600">${icon.cart}<span>Закупка</span><span class="v-s" style="font-weight:400;font-size:14px;margin:0">2 магазина</span><span class="v-d v-f" style="margin-left:auto;gap:6px;font-size:15px">${icon.eye} •••${icon.go}</span></button>`;
        chips.style.display = 'none';
        words(/Сказать цену/, 'Заказать'); words(/4 строки/, '3 детали'); words(/29 ч/, '1 мин');
        const bar = scr.querySelector('.screen-bottom .sticky-bar');
        for (const x of bar.children) x.style.display = 'none';
        bar.append(make(`<div class="v" style="flex:1"><button class="v-main" style="background:#1f8a3b">${V.icon.ticks} Готово · 1,155.00 AED</button></div>`));
      }) }],
    },
    {
      name: 'Лица магазинов', kind: 'look', fixes: [1, 2],
      what: 'Вместо слова «Поставщики» — сами магазины. Зелёный круг — дал цену, оранжевый — «нет», серый — молчит. Остальное одной тихой строкой.',
      plus: 'касание лица сразу открывает слова и цены этого магазина, минуя общий лист.',
      dom: () => {
        const { inPlace, face, icon } = V;
        const f = (k, ring, name, sub, c) => `<button style="flex:1;min-width:0;text-align:center">${face(k, 50, ring)}<b style="display:block;font-size:13px;font-weight:600;margin-top:9px;white-space:nowrap">${name}</b><span class="v-s" style="${c ? `color:${c}` : ''}">${sub}</span></button>`;
        const w = (i, t, pale) => `<button style="flex:auto;padding:0 6px;height:46px;font-weight:600;font-size:15px;display:flex;align-items:center;justify-content:center;gap:7px;${pale ? 'color:var(--app-label-3)' : ''}">${i}${t}</button>`;
        inPlace(`<div class="v-card"><div style="display:flex;padding:16px 6px 12px">${f('ck', '#34c759', 'Crescent', '3 цены', '#1e7b3a')}${f('pc', '#34c759', 'Pearl C.', '1 цена', '#1e7b3a')}${f('hs', '#f0a030', 'Hanbit', 'нет', '#b25e00')}${f('bd', '#c7c7cc', 'Blue Dune', 'молчит')}<button style="flex:1;text-align:center"><span style="width:50px;height:50px;border-radius:25px;background:var(--app-fill);display:inline-grid;place-items:center">${icon.plus}</span><b style="display:block;font-size:13px;font-weight:600;margin-top:9px">Ещё</b><span class="v-s">&nbsp;</span></button></div>
          <div style="border-top:.5px solid var(--app-hairline);display:flex">${w(icon.pct, 'Скидка')}${w(icon.cart, 'Заказать', 1)}${w(icon.owner, 'Владельцу')}</div></div>`);
      },
    },
    {
      name: 'Полоса значков', kind: 'look', fixes: [1, 2],
      what: 'Те же четыре действия, тот же порядок, но одна тонкая полоса без слов. Самый близкий к тому, что есть.',
      plus: 'зелёная точка загорается, когда пришёл новый ответ магазина, и гаснет, когда вы его посмотрели.',
      dom: () => {
        const { inPlace, icon } = V;
        const b = (i, more = '', pale) => `<button style="flex:1;height:50px;display:grid;place-items:center;position:relative"><span style="position:relative;display:inline-flex;${pale ? 'opacity:.3' : ''}">${i.replace(/"20"/g, '"25"')}${more}</span></button>`;
        const sep = '<span style="width:.5px;height:24px;background:var(--app-hairline)"></span>';
        inPlace(`<div class="v-card" style="display:flex;align-items:center;border-radius:25px">${b(icon.pct)}${sep}${b(icon.truck, '<span style="position:absolute;right:-7px;top:-3px;width:11px;height:11px;border-radius:6px;background:#34c759;box-shadow:0 0 0 2px var(--app-card)"></span>')}${sep}${b(icon.cart, '', 1)}${sep}${b(icon.owner)}</div>`);
      },
    },
    {
      name: 'Одна карточка', kind: 'place', fixes: [1, 2, 3, 4],
      what: 'Плитки становятся строками внутри «Итого», и у каждой своё слово: сколько ответили, чего ждёт закупка.',
      plus: 'в кассе меньше, чем стоит закупка, — строка зовёт взять предоплату. Сейчас она в «…» и на кассу не смотрит.',
      dom: () => {
        const { inPlace, sums, chips, inSums, icon, m, scr, box } = V;
        inPlace('');
        chips.style.display = 'none';
        const r = (i, a, b, pale) => `<button class="v-r" style="--v-in:34px;min-height:48px;padding:4px 0;${pale ? 'color:var(--app-label-2)' : ''}"><span class="v-d" style="display:inline-flex;width:22px">${i}</span><span class="v-b" style="font-size:16px;font-weight:500;white-space:nowrap">${a}</span><span class="v-f v-d" style="gap:5px;font-size:15px;white-space:nowrap">${b}<span style="opacity:.6;display:inline-flex">${icon.go}</span></span></button>`;
        inSums(r(icon.truck, 'Поставщики', 'ответили 3 из 4') + r(icon.cart, 'Закупка', `${icon.eye} ••• после «да»`, 1) + r(icon.card, 'Предоплата', `за детали ${m(735)}`) + r(icon.pct, 'Скидка', 'нет') + r(icon.owner, 'Прибыль владельцу', ''));
        scr.querySelector('.job-sums-total').nextElementSibling.style.paddingBottom = '6px';
        sums.closest('.list').parentElement.style.marginTop = '12px';
        box.style.paddingBottom = '320px'; box.scrollTop = 100;
      },
    },
    {
      name: 'Удержать «＋»', kind: 'act', fixes: [1, 2, 4], cut: { y: 318, h: 526 }, against: '«оставить только: отправка клиенту… в рабочую группу, владельцу, чат с клиентом» (v1.108).',
      what: 'Ряда под строками нет. Плитки переехали в меню, которое уже открывается удержанием «＋». Касание, как сейчас, — новая строка.',
      plus: 'порядок в меню подстраивается: что делаете чаще, то ближе к пальцу.',
      dom: () => { V.inPlace(''); },
      steps: [{ say: 'Удержали «＋»', do: Q(() => {
        const { icon, make, scr, S } = V;
        const wa = S('<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>', 20);
        const it = (t, i, c, sub = '', pale) => `<button style="height:52px;border-radius:26px;background:#fff;display:flex;align-items:center;gap:12px;padding:0 8px 0 20px;font-size:17px;font-weight:600;box-shadow:0 2px 10px rgba(0,0,0,.1);white-space:nowrap">${pale ? `<span class="v-d">${t}</span>` : t}${sub ? `<span class="v-d" style="font-size:14px;font-weight:500;margin-left:-4px">${sub}</span>` : ''}<span style="width:36px;height:36px;border-radius:11px;background:${c};color:#fff;display:grid;place-items:center">${i}</span></button>`;
        scr.append(make(`<div class="v" style="position:absolute;inset:0;z-index:40;background:rgba(0,0,0,.32)"><div style="position:absolute;right:16px;bottom:76px;display:flex;flex-direction:column;align-items:flex-end;gap:10px">${it('Заказать', icon.cart, '#aeaeb2', 'после «да»', 1)}${it('Чат с клиентом', wa, '#34a853')}${it('Прибыль владельцу', icon.owner, '#8b3dba')}${it('Скидка', icon.pct, '#48484a')}${it('Поставщики', icon.truck, '#1c1c1e', '3 из 4')}</div><span style="position:absolute;right:16px;bottom:10px;width:52px;height:52px;border-radius:26px;background:#1c1c1e;color:#fff;display:grid;place-items:center">${icon.x.replace(/18"/g, '24"')}</span></div>`));
        document.querySelectorAll('.tab-plus').forEach((x) => { x.style.display = 'none'; });
      }) }],
    },
    {
      name: 'Две стороны', kind: 'act', fixes: [1, 2], cut: { y: 200, h: 644 },
      what: 'Самый смелый. У заказа две стороны: «Клиенту» и «Закупка». Строки те же, а цены, сумма и кнопка внизу — свои.',
      plus: 'закупка видна строками прямо в заказе: у кого берём и почём. Сейчас для этого открывают лист.',
      dom: () => {
        const { inPlace, head, make, icon } = V;
        inPlace('');
        window.V7 = (buy) => {
          head.querySelector('.v')?.remove();
          const s = (t, on) => `<span style="height:38px;padding:0 15px;border-radius:19px;display:grid;place-items:center;font-size:15px;font-weight:600;${on ? 'background:var(--app-card);box-shadow:0 1px 3px rgba(0,0,0,.14)' : ''}">${t}</span>`;
          head.style.cssText += ';display:flex;align-items:center';
          for (const x of head.children) x.style.display = 'none';
          head.append(make(`<div class="v" style="display:flex;padding:3px;border-radius:22px;background:#e3e3e8">${s('Клиенту', !buy)}${s('Закупка', buy)}</div>`));
          head.append(make(`<div class="v v-d v-f" style="margin-left:auto;font-size:15px;padding-right:4px;gap:8px">${buy ? '2 магазина' : [icon.pct, icon.owner].map((i) => `<button style="width:46px;height:44px;border-radius:22px;background:var(--app-card);color:var(--mantine-color-text);display:grid;place-items:center">${i}</button>`).join('')}</div>`));
        };
        V7(false);
      },
      steps: [{ say: 'Коснулись «Закупка»', do: Q(() => {
        const { still, make, m, face, scr, icon, sums, chips } = V;
        V7(true);
        chips.style.display = 'none';
        const r = (k, a, b, c) => `<div class="v-r" style="--v-in:64px;min-height:66px">${face(k, 36)}<span class="v-b"><span class="v-t" style="display:block">${a}</span><span class="v-s">${b}</span></span>${m(c, 'font-weight:600;font-size:17px')}</div>`;
        still.replaceWith(make(`<div class="v v-card">${r('ck', 'FRONT LOWER ARM', 'Crescent Korean · оригинал', 252)}${r('ck', 'STABILIZER LINK', '× 2 · Crescent Korean · копия', 73.5)}${r('pc', 'ENGINE MOUNTING', 'Pearl Coast · оригинал', 189)}</div>`));
        const host = sums.closest('.list').parentElement;
        host.style.marginTop = '12px';
        const who = (a, b, c) => `<div class="v-r" style="--v-in:16px;min-height:50px"><span class="v-b" style="font-size:16px">${a}</span><span style="font-size:15px;${c}">${b}</span></div>`;
        sums.closest('.list').replaceWith(make(`<div class="v"><div class="v-card" style="padding:14px 16px;display:flex;justify-content:space-between;align-items:center"><span><b style="font-size:17px;font-weight:600;display:block">Закупка</b><span class="v-s">VAT 24.50 AED</span></span><b style="font-size:27px">${m(514.5)}</b></div><div class="v-card">${who('Клиент', 'смета не ушла', 'color:#b25e00;font-weight:600')}${who('Владелец', 'после клиента', 'color:var(--app-label-2)')}</div></div>`));
        const bar = scr.querySelector('.screen-bottom .sticky-bar');
        for (const x of bar.children) if (!x.matches('.tab-plus')) x.style.display = 'none';
        bar.prepend(make(`<div class="v v-f" style="flex:1;min-width:0"><button class="v-main">${icon.truck} Поставщики · 3 из 4</button><button class="v-round" style="color:var(--app-label-3)">${icon.cart}</button></div>`));
      }) }],
    },
    {
      name: 'Грузовик в шапке', kind: 'place', fixes: [2, 3], cut: { y: 0, h: 836 }, against: 'в шапке справа — «звонок и «…». Больше ничего» (v1.108).',
      what: 'Поставщики и закупка — в грузовике наверху, рядом с телефоном. «Скидка» — у суммы. «Владельцу» уже есть: удержать «＋».',
      plus: 'счёт ответов виден с любой вкладки: смотрите «Машину» или «Историю», а магазин ответил — заметите.',
      dom: () => {
        const { inPlace, scr, make, icon, badge, $ } = V;
        inPlace('');
        const right = scr.querySelector('.nav-right');
        const sample = [...right.querySelectorAll('button')][0];
        const row = sample.parentElement;
        row.insertBefore(make(`<button class="v" style="border:0;padding:0;position:relative;width:44px;height:44px;border-radius:22px;background:#e5e5ea;display:grid;place-items:center;flex-shrink:0">${icon.truck.replace(/"20"/g, '"22"')}${badge('3/4').replace('top:-5px', 'top:-3px')}</button>`), sample);
        const main = $('.job-sums-main');
        main.style.position = 'relative';
        main.append(make('<span class="v" style="position:absolute;left:108px;top:50%;margin-top:-22px"><span class="v-pill" style="padding:0 14px">Скидка</span></span>'));
      },
    },
    {
      name: 'Касание «Итого»', kind: 'act', fixes: [1, 3, 4], cut: { y: 262, h: 582 },
      what: 'Почти всё убрать. Под строками сразу «Итого». Коснулись суммы — действия открылись над ней.',
      plus: '«Округлить до 1,150.00» одним касанием, без листа скидки.',
      dom: () => {
        const { inPlace, chips, sums, scr } = V;
        inPlace(''); chips.style.display = 'none';
        sums.closest('.list').parentElement.style.marginTop = '12px';
        scr.querySelector('.job-sums-name').insertAdjacentHTML('beforeend', `<span style="display:inline-flex;vertical-align:-3px;margin-left:5px;opacity:.5">${V.icon.down}</span>`);
      },
      steps: [{ say: 'Коснулись «Итого»', do: Q(() => {
        const { sums, make, icon, m, scr } = V;
        const card = sums.closest('.list'); const top = card.getBoundingClientRect().top;
        const copy = card.cloneNode(true); copy.querySelector('.job-sums-earn')?.remove();
        const r = (i, a, b = '', pale) => `<button class="v-r" style="--v-in:50px;min-height:50px;padding:4px 16px;${pale ? 'color:var(--app-label-3)' : ''}"><span style="display:inline-flex;width:22px">${i}</span><span class="v-b" style="font-size:17px;font-weight:500;white-space:nowrap">${a}</span><span class="v-d" style="font-size:15px;white-space:nowrap">${b}</span></button>`;
        const layer = make(`<div class="v" style="position:absolute;inset:0;z-index:40;background:rgba(0,0,0,.28)"><div style="position:absolute;left:16px;right:16px;top:${top}px"></div><div class="v-card" style="position:absolute;left:16px;width:300px;bottom:${844 - top + 8}px;box-shadow:0 8px 30px rgba(0,0,0,.16)">${r(icon.ok, 'Округлить до', m(1150))}${r(icon.pct, 'Другая скидка')}${r(icon.owner, 'Прибыль владельцу')}${r(icon.truck, 'Поставщики', '3 из 4')}${r(icon.cart, 'Заказать', 'после «да»', 1)}</div></div>`);
        copy.style.margin = '0';
        layer.firstElementChild.append(copy);
        scr.append(layer);
      }) }],
    },
    {
      name: 'Отметил строки', kind: 'act', fixes: [1], cut: { y: 262, h: 582 },
      what: 'Ряда нет. Коснулись значка у строк — внизу появилось, что с ними сделать. «Владельцу» — удержать «＋», как сейчас.',
      plus: 'сумма отмеченного и одна скидка сразу на все отмеченные. Сейчас скидка строки ставится по одной, в её карточке.',
      dom: () => { V.inPlace(''); },
      steps: [{ say: 'Отметили две строки', do: Q(() => {
        const { still, make, tick, m, icon, scr } = V;
        const rows = [...still.querySelectorAll(':scope > .list-row')];
        rows.forEach((r, i) => { const th = r.querySelector('.part-thumb, .kind-thumb'); if (!th) return; const on = i < 2; th.replaceWith(make(`<span class="v" style="width:36px;height:36px;display:grid;place-items:center;flex-shrink:0;position:relative;z-index:2">${tick(on)}</span>`)); if (on) r.style.background = '#ececef'; const g = r.querySelector('.sort-grip'); if (g) g.style.visibility = 'hidden'; });
        scr.querySelector('.screen-bottom').style.visibility = 'hidden';
        document.querySelectorAll('.tab-plus').forEach((x) => { x.style.display = 'none'; });
        const b = (i, t, pale) => `<button style="flex:1;height:62px;border-radius:18px;background:var(--app-fill);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:14px;font-weight:600;${pale ? 'color:var(--app-label-3)' : ''}">${i}${t}</button>`;
        scr.append(make(`<div class="v" style="position:absolute;left:0;right:0;bottom:0;z-index:30;background:var(--app-card);border-radius:28px 28px 0 0;padding:16px 16px 20px;box-shadow:0 -6px 24px rgba(0,0,0,.09)"><div class="v-f" style="margin-bottom:14px"><span class="v-b" style="font-size:17px;font-weight:600">2 строки · ${m(462)}</span><button class="v-pill" style="width:44px;padding:0">${icon.x}</button></div><div class="v-f">${b(icon.truck, 'Спросить')}${b(icon.pct, 'Скидка')}${b(icon.cart, 'Заказать', 1)}</div></div>`));
      }) }],
    },
  ],
};
