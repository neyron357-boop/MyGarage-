/*
 * №28 (ZIP 31/12/2026): экран «По месяцам» компании (/money/months) — месяцы, закрыть месяц, забытый заказ, оплата, выписка, заказы
 * по дням. Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-28.cjs
 * Данные и заготовки — те же, что у №27 (компания придуманная): два места показывают один и тот же долг.
 */
const debts = require('./2026-12-31-27.cjs');

/** The same company; its address on this screen is known only once it is made. The last month — open. */
async function seed(page) {
  await debts.seed(page);
  const [who, month] = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const today = new Date(Date.now() + 4 * 3600e3);
    const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    return [(await db.customers.toArray()).find((c) => c.companyName?.startsWith('Palm Route')).id, last];
  });
  module.exports.route = `/money/months?who=${who}&month=${month}`;
}

/** There as he goes there — from «Деньги»: the bar below stays on «Деньги». */
async function open(page) {
  await page.evaluate(() => { location.hash = '#/money?tab=debts'; });
  await page.locator('.screen[data-role="top"] .debt-card').first().waitFor();
  await page.waitForTimeout(700);
  await page.evaluate((to) => { location.hash = to; }, `#${module.exports.route}`);
  await page.locator('.screen[data-role="top"] .month-panel').waitFor();
}

module.exports = {
  n: 28,
  title: 'Работы компании по месяцам',
  page: 'Деньги · Долги · По месяцам',
  route: '/money/months',
  el: '.screen[data-role="top"] .screen-scroll',
  now: 'Месяцы карточками. Открыли один — под ним четыре плитки и заказы по дням, а остальные месяцы уезжают вниз.',
  cut: { y: 0, h: 700 },
  seed,
  open,
  tools: debts.tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026, один день — для выводов мало.', items: [{ what: 'Открыть месяц', n: 5 }, { what: 'Открыть заказ', n: 1 }, { what: 'Закрыть месяц', n: 0 }, { what: 'Оплата, Выписка', n: 0 }, { what: '＋ Заказ, Забытый заказ', n: 0 }] },
    logic: [
      { bad: 'Первая плитка — «Закрыть месяц», хотя это раз в месяц. Закрывает без вопроса, даже когда две машины этого месяца ещё в работе.', fix: 'Убрать с первого места, перед закрытием — проверка.' },
      { bad: 'Открытый месяц отодвигает остальные: после 14 заказов ноября до октября больше двух экранов вниз.', fix: 'Месяцы всегда под рукой.' },
      { bad: 'День сказан дважды: «2 ноября» и «инвойс 02/11/2026» (его просили вы, v1.56.5). «Не оплачена» — у каждого. На экран входит три заказа.', fix: 'Один день слева, долг — раз на весь месяц.' },
      { bad: 'Все суммы красные, и декабрь тоже, хотя платить до 15/01. Самого срока на экране нет.', fix: 'Срок — рядом с суммой, красное — только просрочка.' },
      { bad: '«＋ Заказ» сверху и плитка «Забытый заказ» открывают одно и то же, разница только в дне.', fix: 'Одна кнопка: ставит заказ в открытый месяц.' },
    ],
    less: ['Номер инвойса: он всё равно обрезан, «INV-…».', 'Серый значок машины у каждой строки.', 'Плитку «Забытый заказ»: то же сделает «＋ Заказ».'],
  },
  variants: [
    {
      name: 'Месяцы сверху', kind: 'place', pick: true, fixes: [1, 2, 3, 4, 5],
      what: 'Месяцы — в ряд сверху и не уезжают. Ниже один: сумма, срок, две кнопки, заказы, день слева. «Закрыть» — под «⋯».',
      plus: 'месяцы листаются пальцем вбок. Заказ из «＋» сразу встаёт в открытый месяц.',
      against: '«день инвойса должен быть виден» (v1.56.5). Слов «инвойс 02/11/2026» нет, день — слева.',
      dom: () => {
        const { m, months, by, term, jobs, icon, work, body } = V;
        const on = by(1);
        body(`<div class="v-row" style="gap:6px">${months.map((x) => `<button style="flex:1;min-width:0;min-height:60px;text-align:center;border-radius:20px;background:${x === on ? '#1c1c1e' : 'var(--app-card)'};color:${x === on ? '#fff' : 'inherit'}"><span style="display:block;font-weight:650;font-size:16px">${x.short}</span><span class="v-num" style="font-size:13px;${x === on ? 'opacity:.8' : `color:${x.late ? '#c4271c' : 'var(--app-label-2)'}`}">${x.left ? m(x.left).replace(/<i>.*<\/i>/, '') : 'оплачен'}</span></button>`).join('')}</div>
          <div style="padding:4px 4px 0"><div class="v-big v-red">${m(on.left)}</div><div class="v-dim" style="margin-top:3px;font-size:15px">${term(on)} · ${jobs(on.count)}</div></div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.pdf} Выписка</button><button class="v-round">${icon.dots}</button></div>
          <div class="v-card v-list">${on.works.map((w) => work(w, { lead: `<span class="v-day">${w.day}</span>` })).join('')}</div>`);
      },
    },
    {
      name: 'Кнопки внизу', kind: 'place', fixes: [1, 3, 4],
      what: 'Почти как сейчас, но плиток под месяцем нет: оплата, выписка и «⋯» стоят внизу, под большим пальцем, и не уезжают.',
      plus: 'заказы отмечаются касанием прямо в месяце, кнопка считает их сумму. Сейчас отметить можно только в листе оплаты.',
      against: '«день инвойса должен быть виден» (v1.56.5). Слов «инвойс 02/11/2026» нет, день — над заказами.',
      dom: () => {
        const { m, months, icon, term, make, by, jobs } = V;
        const screen = document.querySelector('.screen[data-role="top"]');
        screen.querySelector('.month-actions').remove();
        for (const e of screen.querySelectorAll('.month-panel [data-work-invoiced], .month-panel .work-sum > :not(.money)')) e.remove();
        [...screen.querySelectorAll('.month-card')].forEach((c) => {
          const x = months.find((y) => c.innerText.includes(y.name));
          if (!x) return;
          c.querySelector('.subtitle').innerHTML = x.late ? term(x) : `${term(x)} · ${jobs(x.count)}`;
          if (!x.late && x.left) { c.querySelector('.money').style.color = 'inherit'; c.querySelector('.row-icon').style.background = '#8e8e93'; }
        });
        const rows = [...screen.querySelectorAll('.month-panel .list-row')];
        const picked = by(1).works.slice(1, 3);
        rows.forEach((r, i) => { r.querySelector('.row-icon').outerHTML = `<span class="v v-tick ${i === 1 || i === 2 ? 'on' : ''}">${i === 1 || i === 2 ? icon.ok : ''}</span>`; });
        for (const s of screen.querySelectorAll('.month-panel .subtitle .mantine-Text-root')) s.textContent = s.textContent.replace(/ · INV.*/, '');
        const sum = picked.reduce((a, w) => a + w.left, 0);
        screen.append(make(`<div class="v v-dock"><button class="v-btn v-ink" style="height:52px;border-radius:26px;flex-direction:column;gap:0;line-height:1.15"><span>Оплата ${m(sum)}</span><span style="font-size:13px;font-weight:400;opacity:.75">отмечено 2 из 14</span></button><button class="v-round" style="width:52px;height:52px;border-radius:26px">${icon.pdf}</button><button class="v-round" style="width:52px;height:52px;border-radius:26px">${icon.dots}</button></div>`));
      },
    },
    {
      name: 'Плотный список', kind: 'look', fixes: [3, 4],
      what: 'Один заказ — одна строка: день, номер, машина, сумма. Весь месяц виден почти без прокрутки, как в тетради.',
      plus: 'порядок меняется одним касанием: по дням, по сумме или по машине, с итогом на каждую машину.',
      dom: () => {
        const { m, by, term, icon, body } = V;
        const on = by(1);
        body(`<div class="v-row v-sp" style="padding:0 4px"><button class="v-round" style="width:44px;height:44px">${icon.back}</button><span style="text-align:center"><b style="font-size:19px">${on.name}</b><span class="v-dim" style="display:block">${term(on)}</span></span><button class="v-round" style="width:44px;height:44px"><span style="display:grid">${icon.go}</span></button></div>
          <div class="v-seg"><button class="on">По дням</button><button>По сумме</button><button>По машине</button></div>
          <div class="v-card">${on.works.map((w, i) => `<button class="v-row" style="width:100%;height:44px;padding:0 16px;gap:8px;${i % 2 ? 'background:var(--app-canvas)' : ''}"><span class="v-dim v-num" style="width:22px;font-size:15px">${i && on.works[i - 1].day === w.day ? '' : w.day}</span>${w.plate}<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px">${w.car}</span><b class="v-num">${m(w.left)}</b></button>`).join('')}
            <div class="v-row v-sp" style="height:52px;padding:0 16px;border-top:1.5px solid #1c1c1e"><b>${on.count} заказов</b><b class="v-num v-red" style="font-size:19px">${m(on.left)}</b></div></div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.pdf} Выписка</button></div>`);
      },
    },
    {
      name: 'Календарь', kind: 'look', fixes: [2, 3, 5],
      what: 'Месяц — календарём: в клетке дня — на сколько выставили. Коснулись дня — под календарём его заказы.',
      plus: 'пустые дни видны сразу: там и прячется забытый заказ. Он ставится прямо на выбранный день.',
      dom: () => {
        const { m, by, icon, work, term, body } = V;
        const on = by(1);
        const [y, mo] = on.key.split('-').map(Number);
        const lead = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
        const size = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        const sum = (d) => on.works.filter((w) => w.day === d).reduce((a, w) => a + w.total, 0);
        const pick = on.works.find((w, i) => on.works[i + 1]?.day === w.day).day;
        const cells = [...Array(lead).fill(0), ...Array.from({ length: size }, (_, i) => i + 1)];
        body(`<div class="v-card" style="padding:12px 10px 10px"><div class="v-row v-sp" style="padding:0 2px 8px"><button class="v-round" style="width:44px;height:44px">${icon.back}</button><span style="text-align:center"><b style="font-size:18px">${on.name} · <span class="v-red v-num">${m(on.left)}</span></b><span class="v-dim" style="display:block">${term(on)}</span></span><button class="v-round" style="width:44px;height:44px"><span style="display:grid">${icon.go}</span></button></div>
          <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px;text-align:center">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => `<span class="v-dim" style="font-size:13px">${d}</span>`).join('')}
          ${cells.map((d) => { const s = d && sum(d); return d ? `<button style="height:46px;border-radius:13px;text-align:center;${d === pick ? 'background:#1c1c1e;color:#fff' : s ? 'background:var(--app-fill)' : ''}"><span style="display:block;font-size:16px;line-height:1.15;${s ? 'font-weight:650' : 'color:var(--app-label-2)'}">${d}</span>${s ? `<span class="v-num" style="font-size:12px;opacity:.75">${m(s).replace(/<i>.*<\/i>/, '')}</span>` : ''}</button>` : '<span></span>'; }).join('')}</div></div>
          <div class="v-card v-list"><div class="v-row v-sp" style="min-height:48px;padding:0 16px"><b>${pick} ноября</b><b class="v-num">${m(sum(pick))}</b></div>${on.works.filter((w) => w.day === pick).map((w) => work(w)).join('')}<button class="v-line-row" style="min-height:50px;font-weight:600">${icon.plus}<span class="v-body"><span>Забытый заказ за ${pick} ноября</span></span></button></div>`);
        document.querySelector('.screen[data-role="top"] .nav-right').replaceChildren(V.make(`<div class="v v-row" style="gap:8px"><button class="v-round" style="width:44px;height:44px">${icon.cash}</button><button class="v-round" style="width:44px;height:44px">${icon.pdf}</button></div>`));
      },
    },
    {
      name: 'Лист выписки', kind: 'look', fixes: [3, 4],
      what: 'Месяц выглядит бумагой, как выписка для компании: таблица и итог, а сверху срок. Касание по строке открывает заказ. Самый смелый вариант.',
      plus: 'пометки карандашом на полях — только для вас, в файл они не попадают. Например, «ждём их номер заказа».',
      dom: () => {
        const { m, by, icon, body, name, ddmm, make } = V;
        const on = by(1);
        const cell = 'padding:0 0 0 6px;height:44px;border-bottom:.5px solid #d8d8dc';
        body(`<div style="background:#fff;border-radius:6px;box-shadow:0 1px 2px rgba(0,0,0,.12),0 8px 22px rgba(0,0,0,.08);padding:18px 14px 16px;color:#1c1c1e"><div class="v-row v-sp" style="align-items:flex-start"><span><b style="font-size:19px;letter-spacing:.4px">STATEMENT</b><span style="display:block;font-size:14px;color:#5b5b60;white-space:nowrap">${name}</span></span><span style="text-align:right;font-size:14px"><b class="v-num" style="font-size:19px">${m(on.left)}</b><span style="display:block">Nov 2026 · <span style="color:#c4271c">due ${ddmm(on.due)}</span></span></span></div>
          <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:15px"><tr style="font-size:13px;color:#5b5b60;text-align:left"><th style="font-weight:600;padding:0 0 6px">Date</th><th style="font-weight:600;padding:0 0 6px 6px">Vehicle</th><th style="font-weight:600;padding:0 0 6px;text-align:right">AED</th></tr>
          ${on.works.map((w) => `<tr><td class="v-num" style="${cell};padding:0;color:#5b5b60">${w.dd}</td><td style="${cell}"><span class="v-row" style="gap:7px">${w.plate}<span style="white-space:nowrap">${w.car}</span></span></td><td class="v-num" style="${cell};text-align:right;font-weight:600">${m(w.left)}</td></tr>${w.day === 6 ? '<tr><td></td><td colspan="2" style="padding:5px 6px 9px;border-bottom:.5px solid #d8d8dc;color:#1f5fbf;font-style:italic;font-size:15px">✎ ждём их номер заказа</td></tr>' : ''}`).join('')}
          <tr><td colspan="2" style="padding-top:12px"><b>TOTAL DUE</b></td><td class="v-num" style="padding-top:12px;text-align:right"><b style="font-size:18px">${m(on.left)}</b></td></tr></table></div>`);
        document.querySelector('.screen[data-role="top"]').append(make(`<div class="v v-dock"><button class="v-round" style="width:52px;height:52px;border-radius:26px">${icon.pen}</button><button class="v-btn" style="height:52px;border-radius:26px">${icon.pdf} Отправить</button><button class="v-btn v-ink" style="height:52px;border-radius:26px">${icon.cash} Оплата</button></div>`));
      },
    },
    {
      name: 'Крупные и мелочь', kind: 'look', fixes: [3, 4],
      what: 'Сначала пять самых дорогих заказов месяца, остальные свёрнуты в одну строку «Мелочь». Чем длиннее полоска, тем дороже.',
      plus: 'приложение само находит заказы, из которых сложился долг. С компанией говорят о пяти, а не обо всех.',
      against: '«нажал — открылись все работы по датам» (v0.69). Здесь — по сумме, мелкие свёрнуты.',
      dom: () => {
        const { m, by, icon, term, body, add, jobs } = V;
        const on = by(1);
        const list = [...on.works].sort((a, b) => b.left - a.left);
        const big = list.slice(0, 5);
        const small = list.slice(5);
        const share = Math.round((add(big, 'left') / on.left) * 100);
        body(`<div class="v-row v-sp" style="padding:0 4px"><button class="v-row" style="gap:6px;min-height:44px"><b style="font-size:22px">${on.name}</b>${icon.down}</button><span style="text-align:right"><b class="v-num v-red" style="font-size:20px">${m(on.left)}</b><span class="v-dim" style="display:block">${term(on)}</span></span></div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.cash} Оплата</button><button class="v-btn">${icon.pdf} Выписка</button><button class="v-round">${icon.dots}</button></div>
          <div class="v-head"><span>Пять заказов — ${share} % долга</span></div>
          <div class="v-card v-list">${big.map((w) => `<button class="v-line-row" style="min-height:76px"><span class="v-body" style="gap:3px"><span class="v-row v-sp" style="font-size:17px"><b>${w.car}</b><b class="v-num">${m(w.left)}</b></span><span class="v-row v-dim" style="gap:6px">${w.plate}№${w.n} · ${w.dd}</span><span style="display:block;height:6px;border-radius:3px;background:var(--app-fill);margin-top:3px"><span style="display:block;height:6px;border-radius:3px;background:#1c1c1e;width:${(w.left / big[0].left) * 100}%"></span></span></span></button>`).join('')}</div>
          <div class="v-card v-list"><button class="v-line-row"><span class="v-body"><b>Мелочь</b><span class="v-dim">${jobs(small.length)}</span></span><b class="v-num">${m(add(small, 'left'))}</b><span class="v-go">${icon.down}</span></button></div>`);
      },
    },
    {
      name: 'Сверить с компанией', kind: 'act', fixes: [5],
      against: '«плюс для упущенных работ» (v0.69). Плитки нет, её дело — у «＋ Заказ»: ставит в открытый месяц.',
      what: 'Компания говорит: «у нас другая сумма». Вместо плитки «Забытый заказ» — «Сверить»: вписали их сумму, приложение ищет, в чём разница.',
      plus: 'находит заказ, который даёт ровно эту разницу, и подсказывает почему. Не нужно сверять две бумаги по строкам.',
      cut: { y: 0, h: 480 },
      dom: () => {
        const tile = document.querySelector('.screen[data-role="top"] [data-month-add]');
        tile.querySelector('.tile-icon').innerHTML = V.icon.list;
        tile.querySelector('span:last-child').textContent = 'Сверить';
      },
      steps: [{ say: 'Вписали их сумму — заказ найден', do: async (page) => {
        await page.evaluate(() => {
          const { m, by, icon, work, body } = V;
          const on = by(1);
          const w = on.works.find((x) => x.moved);
          body(`<div class="v-card v-pad"><div class="v-row v-sp" style="margin-bottom:12px"><b style="font-size:19px">Сверка · ${on.name.toLowerCase()}</b><button class="v-round" style="width:44px;height:44px">${icon.x}</button></div>
            <div class="v-row" style="gap:10px"><div style="flex:1;border-radius:16px;padding:10px 14px;box-shadow:inset 0 0 0 1.5px #1c1c1e"><span class="v-dim">У них</span><div class="v-num" style="font-size:22px;font-weight:700">${m(on.total - w.total)}</div></div><div style="flex:1;border-radius:16px;padding:10px 14px;background:var(--app-canvas)"><span class="v-dim">У нас</span><div class="v-num" style="font-size:22px;font-weight:700">${m(on.total)}</div></div></div></div>
            <div class="v-card"><div style="padding:14px 16px 10px"><b style="font-size:18px">Разница ${m(w.total)} — один заказ</b></div>${work(w, { sub: `№${w.n} · инвойс ${w.dd}` })}<div style="padding:4px 16px 14px;color:#b25e00">Работа сделана ${V.ddmm(w.came)}. Возможно, у них она в октябре.</div></div>
            <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.ok} Месяц сверен</button><button class="v-btn">Другая причина</button></div>`);
        });
      } }],
    },
    {
      name: 'Закрыть с проверкой', kind: 'act', fixes: [1, 5],
      against: '«плюс для упущенных работ» (v0.69). Плитки нет, её дело — у «＋ Заказ»: ставит в открытый месяц.',
      what: '«Закрыть месяц» сначала смотрит, всё ли в нём готово, и показывает, что осталось. Закрываете вы, одним касанием.',
      plus: 'проверка перед замком: машины в работе, заказы без инвойса, неотправленная выписка.',
      cut: { y: 0, h: 490 },
      dom: async () => {
        const card = [...document.querySelectorAll('.month-card')].find((c) => c.innerText.includes(V.by(0).name));
        card.querySelector('.list-row').click();
        await new Promise((r) => setTimeout(r, 900));
        const acts = document.querySelector('.month-actions');
        acts.querySelector('[data-month-add]').remove();
        acts.dataset.n = '3';
        acts.append(acts.querySelector('[data-month-lock]'));
      },
      steps: [{ say: 'Коснулись «Закрыть месяц»', do: async (page) => {
        await page.evaluate(() => {
          const { m, by, icon, body, jobs } = V;
          const on = by(0);
          const open = on.works.filter((w) => w.open);
          const line = (ok, t, s, end) => `<div class="v-line-row" style="min-height:60px"><span style="width:28px;height:28px;border-radius:14px;display:grid;place-items:center;flex:0 0 auto;${ok ? 'background:#e2f6e8;color:#1e7b3a' : 'background:#fdeed9;color:#b25e00'}">${ok ? icon.ok : '<b style="font-size:17px">!</b>'}</span><span class="v-body"><span>${t}</span><span class="v-dim" style="white-space:normal">${s}</span></span>${end ?? ''}</div>`;
          body(`<div class="v-card v-list"><div class="v-row v-sp" style="padding:12px 10px 10px 16px"><span><b style="font-size:19px">Закрыть ${on.name.toLowerCase()}?</b><span class="v-dim" style="display:block">${jobs(on.count)} · ${m(on.total)}</span></span><button class="v-round" style="width:44px;height:44px">${icon.x}</button></div>
            ${line(true, 'Инвойсы выписаны', 'у всех машин, что уехали')}
            ${line(false, `${open.length} машины ещё в работе`, `${open.map((w) => w.car).join(', ')}. Их инвойс в декабрь уже не встанет`, `<span class="v-go">${icon.go}</span>`)}
            ${line(false, 'Выписка не ушла', '', '<button class="v-chip">Показать</button>').replace('<span class="v-dim" style="white-space:normal"></span>', '')}
            <div class="v-row" style="gap:8px;padding:12px 16px 16px"><button class="v-btn v-ink">Подождать</button><button class="v-btn">${icon.lock} Закрыть</button></div></div>`);
        });
      } }],
    },
    {
      name: 'Только месяцы', kind: 'look', fixes: [1, 2, 4],
      what: 'Почти всё убрано: один список месяцев, у каждого срок и сумма. Плиток нет, заказы и дела — внутри месяца.',
      plus: 'под месяцем — когда и сколько за него пришло, внизу общий итог. Сейчас за этим идут в «Платежи».',
      dom: () => {
        const { m, months, pays, term, ddmm, jobs, icon, body, add } = V;
        const paidOf = (x) => pays.filter((p) => x.works.some((w) => p.keys.includes(w.id)));
        body(`<div class="v-card v-list">${[...months].reverse().map((x) => `<button class="v-line-row" style="min-height:84px"><span class="v-body" style="gap:3px"><b style="font-size:19px">${x.name}</b><span class="v-dim" style="font-size:15px">${term(x)} · ${jobs(x.count)}</span>${paidOf(x).map((p) => `<span class="v-green v-num" style="font-size:14px">${ddmm(p.date)} пришло ${m(p.fils)}</span>`).join('')}</span><b class="v-num ${x.late ? 'v-red' : ''}" style="font-size:18px">${x.left ? m(x.left) : icon.ok.replace('<svg', '<svg color="#1e7b3a"')}</b><span class="v-go">${icon.go}</span></button>`).join('')}</div>
          <div class="v-card v-pad">${[['Выставлено', add(months, 'total'), ''], ['Пришло', add(months, 'paid'), ''], ['Осталось', add(months, 'left'), 'font-size:20px;font-weight:700']].map(([a, b, st], i) => `<div class="v-row v-sp" style="min-height:34px;${i === 2 ? 'border-top:.5px solid var(--app-hairline);margin-top:4px;padding-top:8px' : ''}"><span style="${i === 2 ? 'font-weight:650' : 'color:var(--app-label-2)'}">${a}</span><span class="v-num" style="${st}">${m(b)}</span></div>`).join('')}</div>`);
        document.querySelector('.months-total')?.remove();
      },
    },
    {
      name: 'Сплошная лента', kind: 'act', fixes: [2, 3, 4],
      what: 'Все месяцы одной лентой, открывать и закрывать их не нужно. Имя месяца, сумма и «Оплата» держатся сверху, пока листаете.',
      plus: 'месяцы справа — как буквы в контактах: провели пальцем и сразу попали в нужный месяц.',
      against: '«нажал — открылись все работы» (v0.69). Здесь нажимать не нужно: все работы уже открыты.',
      cut: { y: 0, h: 480 },
      dom: () => {
        const { m, months, term, work, body, make, add } = V;
        const list = [...months].reverse();
        body(list.map((x) => `<section data-m="${x.key}"><div style="position:sticky;top:0;z-index:5;background:var(--app-canvas);padding:8px 0 10px" class="v-row v-sp"><span><b style="font-size:21px">${x.name}</b><span class="v-dim" style="display:block">${term(x)}</span></span><span class="v-row" style="padding-right:44px"><b class="v-num ${x.late ? 'v-red' : ''}" style="font-size:18px">${x.left ? m(x.left) : m(x.total)}</b>${x.left ? '<button class="v-chip v-ink">Оплата</button>' : ''}</span></div><div class="v-card v-list" style="margin-right:44px">${x.works.filter((w) => !w.open).reverse().map((w) => work(w, { lead: `<span class="v-day">${w.day}</span>`, end: '' })).join('')}</div></section>`).join(''));
        V.rail = (on) => {
          document.querySelector('.v-rail')?.remove();
          document.querySelector('.screen[data-role="top"]').append(make(`<div class="v v-rail" style="position:absolute;right:8px;top:200px;z-index:40;width:46px;border-radius:23px;background:var(--app-card);box-shadow:0 0 0 .5px var(--app-hairline),0 4px 16px rgba(0,0,0,.08);padding:3px">${list.map((x) => `<button style="display:block;width:40px;height:50px;border-radius:20px;text-align:center;font-size:14px;font-weight:650;${x.key === on ? 'background:#1c1c1e;color:#fff' : `color:${x.late ? '#c4271c' : 'var(--app-label-2)'}`}">${x.short}</button>`).join('')}</div>`));
        };
        V.rail(list[0].key);
      },
      steps: [{ say: 'Коснулись «Окт» справа', do: async (page) => {
        await page.evaluate(() => {
          const key = V.by(2).key;
          const box = document.querySelector('.screen[data-role="top"] .screen-scroll');
          box.scrollTop += document.querySelector(`[data-m="${key}"]`).getBoundingClientRect().top - 66;
          V.rail(key);
        });
      } }],
    },
  ],
};
