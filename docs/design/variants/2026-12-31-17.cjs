/*
 * №17 (31/12/2026): строка «1 деталь без цены · Спросить ещё 3» в заказе. Данные придуманы: машина, магазины, цены.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-17.cjs
 */

/** A job as loaded as the owner's: five lines, one part nobody named a price of (one shop has none, one is silent since yesterday). */
async function seed(page) {
  const id = await page.evaluate(async () => {
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { getOrCreateInspection, addInspectionPhoto } = await import('/src/services/inspections.ts');
    const { demoPhoto } = await import('/src/services/demoPhotos.ts');
    const { db } = await import('/src/db/db.ts');
    await db.suppliers.bulkAdd(['Falcon Spare Parts', 'Blue Line Auto', 'Desert Gear', 'Oasis Auto Parts', 'North Gate Spares'].map((name, n) => ({ id: `v${n + 1}`, name, phone: `+97150000010${n}`, createdAt: '', updatedAt: '' })));
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '10203' }, make: 'Mazda', model: '3', year: 2010, name: 'Demo Customer', phone: '+971500000199', docLanguage: 'en', complaint: 'Knocking in front', arrivedNow: true });
    const insp = await getOrCreateInspection(o.id, 'intake');
    await addInspectionPhoto(insp.id, 'front', await demoPhoto('front', '#c9ccd1'));
    const add = (kind, titleEn, over = {}) => addItem(o.id, { kind, block: 'A', titleEn, unitPriceFils: 0, ...over });
    const pads = await add('part', 'BRAKE PADS', { unitPriceFils: 18000, costPriceFils: 14000 });
    const shock = await add('part', 'SHOCK ABSORBER');
    const disc = await add('part', 'BRAKE DISCS', { unitPriceFils: 40000, costPriceFils: 31000 });
    await add('labor', 'PADS REPLACEMENT', { unitPriceFils: 12000 });
    await add('labor', 'SHOCK REPLACEMENT');
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    await db.orders.update(o.id, {
      asks: [
        { id: 'a1', supplierId: 'v1', phone: '971500000100', at: ago(26), items: [pads.id, shock.id, disc.id], text: 'x', via: 'server', replies: [{ id: 'r1', at: ago(25), text: 'pads 140, discs 310. shock not available', lines: 2 }], heard: { through: 'r1', at: ago(25), parts: { [shock.id]: 'no' } } },
        { id: 'a2', supplierId: 'v2', phone: '971500000101', at: ago(26), items: [shock.id], text: 'x', via: 'server' },
      ],
    });
    return o.id;
  });
  module.exports.route = `/orders/${id}`;
}

/** The pieces every option takes, put into the page once. */
function tools() {
  // The app moves its list's rows as they come and go: the options are drawn on a still copy of it.
  const live = document.querySelector('.job-lines');
  const list = live.cloneNode(true);
  live.after(list);
  live.style.display = 'none';
  const row = list.querySelector('.list-row:has([data-autopilot])');
  const lines = [...list.querySelectorAll('.list-row')];
  const line = (name) => lines.find((x) => x.querySelector('[data-line]')?.textContent === name);
  const S = (d, w = 20, k = 2) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="${k}" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${d}</svg>`;
  const P = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ok: '<path d="m5 12 5 5L20 7"/>', go: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    call: '<path d="M5 4h4l2 5-2.5 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', send: '<path d="M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.500a.55.55 0 0 1 0-1z"/>',
    tag: '<circle cx="7.5" cy="7.5" r="1"/><path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.710 7.710a2.410 2.410 0 0 0 3.408 0l5.592-5.592a2.410 2.410 0 0 0 0-3.408l-7.710-7.710A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3"/>',
    shop: '<path d="M3 21h18M3 7v1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7H3l2-4h14l2 4M5 21V10.850M19 21V10.850M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4"/>', cars: '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3v-6l2-5h9l4 5h1a2 2 0 0 1 2 2v4h-2M9 17h6M3 11h15M12 11V6"/>',
  };
  const icon = (n, w, k) => S(P[n], w, k);
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const main = document.querySelector('[data-price-missing]');
  const screen = main.closest('.screen');
  /** A sheet of the app's own look over the job. */
  const sheet = (title, html) => document.body.append(make(`<div class="v v-veil"><div class="v-sheet"><b class="v-grab"></b><div class="v-row v-sp" style="margin-bottom:14px"><b style="font-size:20px">${title}</b><button class="v-round">${icon('x')}</button></div>${html}</div></div>`));
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text);letter-spacing:-.01em} .v *{box-sizing:border-box} .v button{border:0;font:inherit;color:inherit;background:none;padding:0}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2)} .v-sub{font-size:14px;line-height:1.35;color:var(--app-label-2);margin-top:3px}
    .v .v-btn{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:16px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:7px;flex-shrink:0} .v .v-ink{background:#1c1c1e;color:#fff}
    .v .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0} .v-no{color:#d70015}.v-wait{color:#b25e00}
    .v-ava{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;font-weight:600;font-size:15px;position:relative;flex-shrink:0} .v-ava>u{position:absolute;right:-4px;bottom:-4px;width:20px;height:20px;border-radius:10px;border:2px solid var(--app-card);display:grid;place-items:center;color:#fff;text-decoration:none}
    .v-veil{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.4);display:flex;align-items:flex-end;padding:8px} .v-sheet{width:100%;background:var(--app-canvas);border-radius:36px;padding:8px 20px 22px} .v-grab{display:block;width:36px;height:5px;border-radius:3px;background:var(--app-label-3);margin:0 auto 10px}
    .v-group{background:var(--app-card);border-radius:24px;overflow:hidden} .v-group>.v-row{min-height:60px;padding:8px 16px;border-bottom:.5px solid var(--app-hairline)} .v-group>.v-row:last-child{border-bottom:0}
    .v-tick{width:24px;height:24px;border-radius:12px;border:2px solid var(--app-label-3);display:grid;place-items:center;flex-shrink:0;color:#fff} .v-tick.on{background:#1c1c1e;border-color:#1c1c1e}`;
  document.head.append(css);
  window.V = { list, row, line, icon, make, main, screen, sheet, head: document.querySelector('.job-head') };
}

module.exports = {
  n: 17,
  title: '«1 деталь без цены»',
  page: 'Заказ · строка над позициями',
  route: '/',
  seed,
  el: '.list-row:has([data-autopilot])',
  now: 'Магазины не назвали цену, и приложение предлагает спросить ещё троих. Какая деталь — не сказано.',
  cut: { y: 44, h: 800 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало. На экране заказа за день 35 касаний.',
      items: [{ what: 'Открыть позицию', n: 3 }, { what: '«Цена» внизу', n: 2 }, { what: '«Спросить ещё»', n: 0 }, { what: 'Сама строка', n: 0 }],
    },
    logic: [
      { bad: 'Написано «1 деталь», а какая — не сказано. Её ищут глазами ниже, по оранжевой «+ Цена».', fix: 'Назвать деталь или встать прямо на неё.' },
      { bad: 'Серые имена — кого спросят дальше, а читаются как те, кто молчит. Кто уже ответил «нет», не видно.', fix: 'Отделить спрошенных от следующих.' },
      { bad: 'Одно и то же сказано трижды и разными числами: вверху «2 строки», здесь «1 деталь», внизу «Цена · 2».', fix: 'Не повторять ещё раз над списком.' },
      { bad: 'Касание по самой строке ничего не делает. Работает только кнопка высотой 30 точек.', fix: 'Крупная кнопка или вся строка.' },
      { bad: 'В новом пустом «Дополнении» строка стоит тоже, хотя деталь в «Основных работах».', fix: 'Показывать только там, где деталь.' },
    ],
    less: ['Звёздочки: ИИ здесь ничего не делает.', 'Имена трёх магазинов: они видны перед отправкой.', 'Всю строку целиком, если вопрос встанет на деталь.'],
  },
  variants: [
    {
      name: 'На самой детали', kind: 'place', pick: true, fixes: [1, 2, 3, 4, 5],
      what: 'Отдельной строки сверху больше нет. Вопрос стоит у той детали, у которой нет цены, и список начинается сразу.',
      plus: 'у детали видно, кто сказал «нет», кто молчит. Сейчас это лишь в «Поставщиках». Касание имени — чат.',
      dom: () => {
        const { row, line, make } = V;
        row.remove();
        const at = line('SHOCK ABSORBER');
        at.querySelector('.body').style.paddingBottom = '4px';
        at.after(make('<div class="v" style="padding:0 16px 14px 92px"><div style="font-size:14px;line-height:1.45;margin-bottom:10px"><span class="v-no">Falcon: нет</span> <span class="v-dim">·</span> <span class="v-wait">Blue Line молчит</span></div><button class="v-btn" style="width:100%">Спросить ещё 3 магазина</button><div style="margin:14px -16px -14px 0;border-top:.5px solid var(--app-hairline)"></div></div>'));
      },
    },
    {
      name: 'Кнопка внизу', kind: 'place', fixes: [1, 3, 4],
      what: 'Строки нет. Следующий шаг — на главной кнопке под большим пальцем, с названием детали. «Цена» стоит рядом кружком.',
      plus: 'кнопка сама знает, что дальше: есть кого спросить — «Спросить», спросили всех — снова «Цена».',
      dom: () => {
        const { row, main, make, icon } = V;
        row.remove();
        const box = main.parentElement;
        main.remove();
        box.append(make(`<div class="v v-row" style="flex:1;gap:8px"><button class="v-btn v-ink" style="flex:1;height:52px;border-radius:26px;flex-direction:column;gap:0;line-height:1.2"><span>Спросить ещё 3</span><span style="font-size:12px;font-weight:500;opacity:.75">SHOCK ABSORBER</span></button><button class="v-round" style="width:52px;height:52px;border-radius:26px;background:var(--mantine-color-orange-light);color:var(--mantine-color-orange-7);position:relative">${icon('tag', 22)}<b style="position:absolute;right:-2px;top:-4px;min-width:20px;height:20px;border-radius:10px;background:var(--mantine-color-orange-filled);color:#fff;font-size:12px;line-height:20px">2</b></button></div>`));
      },
    },
    {
      name: 'В шапке машины', kind: 'place', fixes: [1, 2, 3, 4, 5], cut: { y: 40, h: 500 },
      against: 'слова статуса мы уже чистили («80 % непонятные, не являются фактом», v1.52). Здесь новое слово вместо «Нужна цена».',
      what: 'Статус вверху говорит причину: магазин молчит. Касание раскрывает, кто что ответил, и кнопку. В списке — только позиции.',
      plus: 'причина простоя видна с любой вкладки заказа, не только с позиций.',
      dom: () => {
        const { row, head } = V;
        row.remove();
        const says = head.querySelector('.phase-state-says');
        says.innerHTML = 'Магазин молчит<span class="phase-state-time"> · со вчера</span>';
        head.querySelector('.phase-state').style.setProperty('--phase', 'var(--mantine-color-orange-7)');
      },
      steps: [{ say: 'Коснулись статуса', do: async (page) => {
        await page.evaluate(() => {
          const { head, make, icon } = V;
          const li = (n, w, c, i) => `<div class="v-row" style="min-height:48px"><span class="${c}" style="display:grid">${icon(i, 20)}</span><span style="flex:1">${n}</span><span class="${c}">${w}</span></div>`;
          head.after(make(`<div class="v v-group" style="padding:14px 16px 16px;margin:12px 0 14px"><b>SHOCK ABSORBER</b><div style="margin-top:4px">${li('Falcon', 'нет', 'v-no', 'x')}${li('Blue Line', 'молчит', 'v-wait', 'clock')}</div><button class="v-btn v-ink" style="width:100%;margin-top:6px">Спросить ещё 3</button></div>`));
        });
      } }],
    },
    {
      name: 'Коротко и по имени', kind: 'look', fixes: [1, 4],
      what: 'Ближе всего к нынешнему: строка на том же месте, но названа деталь, а кнопка крупная. Имён магазинов нет.',
      plus: 'строка меняет цвет от времени: спросили сегодня — белая, цены нет со вчера — оранжевая.',
      dom: () => {
        const { row, make, icon } = V;
        row.replaceWith(make(`<div class="list-row v" style="min-height:68px;background:var(--mantine-color-orange-light)"><span class="v-wait" style="display:grid">${icon('clock', 22)}</span><div class="body" style="padding:10px 0"><div style="font-weight:600;font-size:15px;white-space:nowrap">SHOCK ABSORBER</div><div class="v-wait" style="font-size:14px">нет цены со вчера</div></div><button class="v-btn" style="background:var(--app-card);padding:0 14px;font-size:15px">Спросить ещё 3</button></div>`));
      },
    },
    {
      name: 'Цепочка магазинов', kind: 'look', fixes: [1, 2, 4],
      what: 'Пять кружков по порядку: первый отказал, второй молчит, трое ещё не спрошены. Видно с одного взгляда.',
      plus: 'касание кружка открывает чат с этим магазином. Пунктирный можно убрать из списка до отправки.',
      dom: () => {
        const { row, make, icon } = V;
        const c = (s, n, badge, next) => `<div style="flex:1;text-align:center;font-size:12px" class="v-dim"><span class="v-ava" style="margin:0 auto 6px;${next ? 'background:none;border:1.5px dashed var(--app-label-3);color:var(--app-label-2)' : 'color:var(--mantine-color-text)'}">${s}${badge ?? ''}</span>${n}</div>`;
        row.replaceWith(make(`<div class="v" style="padding:16px 16px 16px;border-bottom:.5px solid var(--app-hairline)"><b>SHOCK ABSORBER</b> <span class="v-dim">· без цены</span><div style="display:flex;margin:14px -6px 16px">${c('F', 'Falcon', `<u style="background:#d70015">${icon('x', 12, 3.5)}</u>`)}${c('B', 'Blue Line', `<u style="background:#c26d00">${icon('clock', 13, 3)}</u>`)}${c('A', 'Al Quoz', '', 1)}${c('S', 'Sharjah', '', 1)}${c('D', 'Desert', '', 1)}</div><button class="v-btn" style="width:100%">Спросить ещё 3</button></div>`));
      },
    },
    {
      name: 'Карточка со звонком', kind: 'look', fixes: [1, 2, 4],
      cut: { y: 200, h: 460 },
      what: 'Своя карточка над списком: деталь, кто молчит, и два пути. Написать ещё троим или позвонить молчащему.',
      plus: 'после звонка приложение само спрашивает, сколько сказали. Вписали — закупка в строке.',
      dom: () => {
        const { row, list, make, icon } = V;
        row.remove();
        list.before(make(`<div class="v v-group" id="v-card" style="padding:16px;margin-bottom:12px"><div><div class="v-row" style="gap:12px"><span class="v-ava" style="border-radius:12px;width:48px;height:48px;background:var(--mantine-color-orange-light);color:var(--mantine-color-orange-7)">${icon('shop', 24)}</span><div><b style="font-size:17px">SHOCK ABSORBER</b><div class="v-sub">Falcon: нет · Blue Line молчит</div></div></div><div class="v-row" style="margin-top:14px;gap:8px"><button class="v-btn v-ink" style="flex:1">Спросить ещё 3</button><button class="v-btn">${icon('call', 19)} Blue Line</button></div></div></div>`));
      },
      steps: [{ say: 'Вернулись после звонка', do: async (page) => {
        await page.evaluate(() => {
          const { make } = V;
          document.querySelector('#v-card').replaceWith(make(`<div class="v v-group" style="padding:16px;margin-bottom:12px"><b style="font-size:17px">Сколько сказал Blue Line?</b><div class="v-sub">SHOCK ABSORBER · закупка без VAT</div><div style="display:flex;gap:8px;margin-top:14px"><div style="flex:1;height:44px;border-radius:14px;background:var(--app-fill);padding:0 14px;display:flex;align-items:center;font-size:20px;font-weight:600">320<span style="width:2px;height:24px;background:currentColor;margin:0 6px 0 3px"></span></div><button class="v-btn">Нет</button><button class="v-btn v-ink">Готово</button></div></div>`));
        });
      } }],
    },
    {
      name: 'Выбрать на месте', kind: 'act', fixes: [1, 2, 4],
      what: 'Строка раскрывается здесь же, без листа: кто следующий, с галочками. Лишнего сняли, потом «Проверить и отправить».',
      plus: 'можно спросить именно «Копию» или «Б/⁠у». Сейчас вопрос всем один: original / aftermarket.',
      cut: { y: 210, h: 520 },
      dom: () => {
        const { row, make, icon } = V;
        row.replaceWith(make(`<div class="list-row v" id="v-open" style="min-height:64px"><div class="body" style="padding:10px 0"><div style="font-weight:600">SHOCK ABSORBER</div><div class="v-sub" style="margin-top:1px">Falcon: нет · Blue Line молчит</div></div><button class="v-btn" style="padding:0 12px 0 16px">Ещё 3 ${icon('down', 18)}</button></div>`));
      },
      steps: [{ say: 'Коснулись «Ещё 3»', do: async (page) => {
        await page.evaluate(() => {
          const { make, icon } = V;
          const li = (n, w, on) => `<div class="v-row" style="min-height:52px;border-bottom:.5px solid var(--app-hairline)"><span class="v-tick${on ? ' on' : ''}">${on ? icon('ok', 15, 3) : ''}</span><span style="flex:1;font-weight:500${on ? '' : ';color:var(--app-label-2)'}">${n}</span><span class="v-sub" style="margin:0">${w}</span></div>`;
          document.querySelector('#v-open').replaceWith(make(`<div class="v" style="padding:16px;border-bottom:.5px solid var(--app-hairline)"><b>SHOCK ABSORBER</b><div class="v-row" style="gap:6px;margin:12px 0 6px"><button class="v-btn" style="flex:1;padding:0">Оригинал</button><button class="v-btn v-ink" style="flex:1;padding:0">Копия</button><button class="v-btn" style="flex:1;padding:0">Б/у</button></div>${li('Al Quoz', '4 заказа', 1)}${li('Sharjah Spares', '1 заказ', 1)}${li('Desert Gear', 'новый', 0)}<button class="v-btn v-ink" style="width:100%;margin-top:14px">Проверить и отправить · 2</button></div>`));
        });
      } }],
    },
    {
      name: 'Смета без неё', kind: 'act', fixes: [1, 3, 4], cut: { y: 200, h: 644 },
      against: 'вы просили «в смете должны отображаться все» позиции (v1.51). Здесь две строки ждут отдельно.',
      what: 'Одна деталь больше не держит весь заказ. Она и её работа уходят вниз, остальное можно отправить клиенту сейчас.',
      plus: 'назвал магазин цену — обе строки сами возвращаются в заказ.',
      dom: () => {
        const { row, make } = V;
        row.replaceWith(make('<div class="v" id="v-two" style="padding:14px 16px 16px;border-bottom:.5px solid var(--app-hairline)"><b>SHOCK ABSORBER</b> <span class="v-dim">· без цены</span><div class="v-row" style="gap:8px;margin-top:12px"><button class="v-btn" style="flex:1;padding:0">Спросить ещё 3</button><button class="v-btn" style="flex:1;padding:0">Смета без неё</button></div></div>'));
      },
      steps: [{ say: 'Коснулись «Смета без неё»', do: async (page) => {
        await page.evaluate(() => {
          const { line, list, make, main, icon } = V;
          document.querySelector('#v-two').remove();
          const [a, b] = [line('SHOCK ABSORBER'), line('SHOCK REPLACEMENT')];
          const rest = make('<div class="v" style="margin-top:14px"><div class="v-row v-sp" style="padding:0 16px 8px"><b class="v-dim" style="font-size:15px">Ждут цену · 2</b><button class="v-btn" style="padding:0 14px">Спросить ещё 3</button></div><div class="list job-lines job-lines-marked" style="opacity:.62"></div></div>');
          rest.lastElementChild.append(a, b);
          list.querySelector('.list-row:has([data-labour-pin])').remove();
          list.after(rest);
          document.querySelector('.job-head .phase-state-says').textContent = 'Отправить смету';
          const box = main.parentElement;
          main.remove();
          box.append(make(`<div class="v" style="flex:1"><button class="v-btn v-ink" style="width:100%;height:52px;border-radius:26px">${icon('send', 18)} Клиенту · 735.00 AED</button></div>`));
        });
      } }],
    },
    {
      name: 'Умная пилюля', kind: 'act', fixes: [1, 3, 4, 5],
      what: 'Убрано всё. Осталась одна пилюля у детали: вместо «+ Цена» она говорит «Спросить». Касание даёт два пути.',
      plus: 'пилюля сама меняет слово: «Ждём», «Спросить», «+ Цена», а в конце сумма.',
      css: '.v-pill{min-height:44px!important;padding:0 14px!important}',
      cut: { y: 200, h: 480 },
      dom: () => {
        const { row, line } = V;
        row.remove();
        const p = line('SHOCK ABSORBER').querySelector('.price-add');
        p.textContent = 'Спросить';
        p.classList.add('v-pill');
      },
      steps: [{ say: 'Коснулись «Спросить»', do: async (page) => {
        await page.evaluate(() => {
          const { line, make, screen, icon } = V;
          const r = line('SHOCK ABSORBER').querySelector('.price-add').getBoundingClientRect();
          const li = (i, a, b) => `<div class="v-row" style="min-height:60px;gap:14px"><span style="display:grid">${icon(i, 22)}</span><span><b style="font-weight:600">${a}</b><div class="v-sub" style="margin:0">${b}</div></span></div>`;
          screen.append(make(`<div class="v v-group" style="position:absolute;z-index:200;right:28px;top:${r.bottom + 6}px;width:284px;border-radius:22px;box-shadow:0 10px 34px rgba(0,0,0,.2);background:var(--app-card)">${li('send', 'Спросить ещё 3', 'Al Quoz, Sharjah, Desert')}${li('tag', 'Вписать цену', 'сказали по телефону')}</div>`));
        });
      } }],
    },
    {
      name: 'Все машины разом', kind: 'place', fixes: [1, 4], cut: { y: 200, h: 644 },
      what: 'Смелый вариант. В заказе остаётся тонкая строка. По касанию — все машины, где нет цены, и один вопрос за всех.',
      plus: 'магазин получает одно сообщение про все машины, а не три подряд.',
      dom: () => {
        const { row, list, make, icon } = V;
        row.remove();
        list.before(make(`<button class="v v-row" style="width:100%;height:48px;padding:0 16px;margin-bottom:12px;border:0;border-radius:24px;background:var(--app-fill);font-weight:600"><span style="display:grid">${icon('cars', 21)}</span><span style="flex:1;text-align:left">Без цены · 3 машины</span>${icon('go', 18)}</button>`));
      },
      steps: [{ say: 'Коснулись строки', do: async (page) => {
        await page.evaluate(() => {
          const { sheet, icon } = V;
          const li = (car, part) => `<div class="v-row"><span class="v-tick on">${icon('ok', 15, 3)}</span><span style="flex:1"><b style="font-weight:600">${part}</b><div class="v-sub" style="margin:0">${car}</div></span></div>`;
          sheet('Без цены', `<div class="v-group">${li('Mazda 3 2010', 'SHOCK ABSORBER')}${li('Honda Accord 2017', 'FOG LAMP')}${li('Nissan Patrol 2016', 'FAN BELT')}</div><button class="v-btn v-ink" style="width:100%;height:52px;border-radius:26px;margin-top:16px">Проверить и отправить</button><div class="v-sub" style="text-align:center;margin-top:10px">3 магазина, каждому одно сообщение</div>`);
        });
      } }],
    },
  ],
};
