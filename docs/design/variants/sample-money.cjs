/*
 * Образец «10 вариантов» (v1.144): верх «Денег» — касса, «Приход», «Расход», «Отчёт дня». Выбрал агент, не владелец: показать, как выглядит
 * ответ на карандаш. Собрать: cd app && npm run variants -- ../docs/design/variants/sample-money.cjs
 * Владелец выбрал №2 — сделано в v1.145: верх экрана уже другой, поэтому образец собирается только на коде v1.144; здесь — пример записи.
 */
const TOP = '.screen[data-role="top"] .tab-panel > .mantine-Stack-root > .mantine-Stack-root:first-child';

/** The words and pieces every option takes (put into the page once). Figures — the demo's own, read off the screen and the app's glance. */
async function tools() {
  const root = document.querySelector('.screen[data-role="top"] .tab-panel > .mantine-Stack-root > .mantine-Stack-root:first-child');
  const card = root.querySelector('.money-card');
  const { loadGlance } = await import('/src/features/money/MoneyOverview.tsx');
  const g = await loadGlance();
  const m = (fils) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const S = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const icon = {
    plus: S('<path d="M12 5v14M5 12h14"/>'), minus: S('<path d="M5 12h14"/>'), in: S('<path d="M17 7 7 17M16 17H7V8"/>'), out: S('<path d="M7 17 17 7M8 7h9v9"/>'),
    cam: S('<path d="M5 7h2l2-2h6l2 2h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/>'),
    doc: S('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 13h6M9 17h4"/>'),
    ok: S('<path d="m5 12 5 5L20 7"/>'), find: S('<circle cx="10" cy="10" r="6"/><path d="m21 21-6-6"/>'), go: S('<path d="m9 6 6 6-6 6"/>'),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const [income, expense] = root.querySelectorAll('.mantine-Group-root button');
  window.V = { root, card, g, m, icon, make, adds: income.parentElement, income, expense, report: root.querySelector('[data-day-report-open]'), month: root.querySelector('.month-field'), screen: document.querySelector('.screen[data-role="top"]') };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.72em;color:var(--app-label-2)} .v button{border:0;font:inherit;color:inherit;background:none;padding:0}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:13px;font-weight:400} .v-card{background:var(--app-card);border-radius:22px;padding:16px}
    .v-dark{background:#1c1c1e;color:#fff;border-radius:22px;padding:16px} .v-dark i,.v-dark .v-dim{color:rgba(255,255,255,.65)} .v-big{font-size:36px;font-weight:700;line-height:1.1}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap;flex-shrink:0}
    .v .v-main{height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px}
    .v .v-round{width:48px;height:48px;border-radius:24px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0} .v .v-ink{background:#1c1c1e;color:#fff}
    .v-dock{position:absolute;left:0;right:0;bottom:96px;z-index:40;padding:10px 16px 12px;background:var(--app-canvas,#f2f2f7)}
    .v-green{color:#1e7b3a}.v-red{color:#d70015}`;
  document.head.append(css);
}

module.exports = {
  title: 'Верх «Денег»',
  page: 'Деньги · Учёт · образец',
  route: '/money',
  el: TOP,
  now: 'Касса, четыре кнопки и фильтры. Первая операция — только на середине экрана.',
  cut: { y: 0, h: 470 },
  tools,
  study: {
    taps: null,
    logic: [
      { bad: 'Касание по сумме кассы открывает «Начальные остатки» — то, что ставят один раз.', fix: 'По кассе открывать кассу: сверку или что двигало её сегодня.' },
      { bad: 'Приход и расход встречаются трижды: стрелки в карточке, кнопки «＋» и чипы ниже. Слова почти одни, действия разные: добавить и отобрать.', fix: 'Добавлять — в одном месте, отбирать — в другом, и чтобы их было не спутать.' },
      { bad: '«Отчёт дня» нужен раз в день, а места занимает вдвое больше, чем «Расход».', fix: 'Значок или строка; крупно — только вечером.' },
      { bad: 'На карточке пришло и ушло только наличными, а в списке под ней ещё и карта: числа не сходятся на глаз.', fix: 'Показать карту рядом или подписать «наличные».' },
    ],
    less: ['Пилюлю «начало 0.00» — в «Кассу».', 'Строку месяца, пока открыт текущий месяц.', 'Слово «Отчёт дня» во всю ширину.'],
  },
  variants: [
    {
      name: 'Кнопки у пальца', kind: 'place', fixes: [2, 3],
      what: '«Расход» и «Приход» стоят внизу, под большим пальцем, и не уезжают при прокрутке. Отчёт дня — значком в углу карточки.',
      plus: 'частые расходы одним касанием: сумма и вид уже вписаны, остаётся подтвердить.',
      dom: () => {
        const { root, card, adds, report, icon, make, screen } = V;
        adds.remove(); report.remove();
        card.querySelector('.money-card-start').innerHTML = icon.doc;
        card.querySelector('.money-card-start').style.padding = '8px 12px';
        screen.append(make(`<div class="v v-dock"><div class="v-row" style="gap:8px;margin-bottom:10px;overflow:hidden"><button class="v-chip">Топливо 50</button><button class="v-chip">Мойка 35</button><button class="v-chip">Доставка 20</button></div>
          <div class="v-row"><button class="v-main">${icon.out} Расход</button><button class="v-main" style="background:var(--app-fill);color:inherit">${icon.in} Приход</button></div></div>`));
        root.style.gap = '8px';
      },
    },
    {
      name: 'Одна строка', kind: 'place', fixes: [2, 3], against: 'чёрная карточка кассы (вид «как у банка», v0.32) уходит совсем.',
      what: 'Вместо карточки и четырёх кнопок — одна строка: сумма слева, «−» и «＋» справа. Список операций начинается сразу.',
      plus: 'под суммой — что изменилось за сегодня, чтобы не считать в уме.',
      dom: () => {
        const { root, card, adds, report, icon, make, g, m } = V;
        adds.remove(); report.remove();
        card.replaceWith(make(`<div class="v v-row v-sp" style="padding:2px 0"><div><div class="v-big">${m(g.box)}</div><div class="v-dim">Наличные · сегодня <b class="v-green">без движений</b></div></div><div class="v-row" style="gap:8px"><button class="v-round">${icon.doc}</button><button class="v-round">${icon.plus}</button><button class="v-round v-ink">${icon.minus}</button></div></div>`));
        root.style.gap = '6px';
      },
    },
    {
      name: 'Касса всегда видна', kind: 'act', fixes: [3],
      what: 'Листаете список — карточка сжимается в узкую полоску под шапкой и остаётся на месте.',
      plus: 'из полоски добавляют расход с любого места списка, не возвращаясь наверх.',
      dom: () => { V.report.remove(); },
      steps: [{ say: 'Пролистали — касса и «Расход» под рукой', do: async (page) => {
        await page.evaluate(async () => {
          const { screen, icon, make, g, m } = V;
          const box = screen.querySelector('.screen-scroll');
          box.scrollTo(0, 430);
          await new Promise((r) => setTimeout(r, 300));
          const top = screen.querySelector('.nav-bar, .phone-header, header')?.getBoundingClientRect().bottom ?? 56;
          screen.append(make(`<div class="v v-dark v-row v-sp" style="position:absolute;z-index:40;left:12px;right:12px;top:${Math.max(56, Math.min(top, 70))}px;padding:6px 6px 6px 18px;border-radius:30px"><div><span class="v-dim">Наличные</span> <b style="font-size:20px">${m(g.box)}</b></div><button class="v-chip" style="background:#fff;color:#000">${icon.out} Расход</button></div>`));
        });
      } }],
    },
    {
      name: 'Светлая, с полоской', kind: 'look', fixes: [4],
      what: 'Белая карточка вместо чёрной. Пришло и ушло — одной полоской: видно, какая часть денег осталась.',
      plus: 'говорит словами, сколько осталось от пришедшего, и считает карту вместе с наличными.',
      dom: () => {
        const { card, make, g, m } = V;
        const total = g.inFils + g.outFils || 1;
        card.replaceWith(make(`<div class="v v-card"><div class="v-row v-sp"><span class="v-dim" style="font-size:15px">Наличные</span><span class="v-dim">декабрь</span></div><div class="v-big" style="margin:2px 0 14px">${m(g.box)}</div>
          <div style="display:flex;gap:3px;height:12px"><b style="flex:${g.inFils / total};background:#1e7b3a;border-radius:6px"></b><b style="flex:${g.outFils / total};background:#c7c7cc;border-radius:6px"></b></div>
          <div class="v-row v-sp" style="margin-top:8px;font-weight:600"><span>${m(g.inFils)} <span class="v-dim">пришло</span></span><span>${m(g.outFils)} <span class="v-dim">ушло</span></span></div>
          <div style="margin-top:10px;font-size:15px">Ушло больше, чем пришло, на <b class="v-red">${m(g.outFils - g.inFils)}</b></div></div>`));
      },
    },
    {
      name: 'Два кошелька', kind: 'look', fixes: [1, 4], against: 'плитки месяца вы убрали (№125: «почти никогда не обращаю внимания»). Здесь их две, крупных, вместо чёрной карточки.',
      what: 'Наличные и карта рядом, одинаковыми плитками. Числа сверху сходятся со списком под ними.',
      plus: 'касание плитки отбирает её операции в списке, чипы «Наличные» и «Карта» больше не нужны.',
      dom: () => {
        const { card, make, g, m } = V;
        const tile = (name, sum, a, b, dark) => `<div class="${dark ? 'v-dark' : 'v-card'}" style="flex:1;min-width:0"><div class="v-dim" style="font-size:15px">${name}</div><div style="font-size:25px;font-weight:700;margin:4px 0 8px">${m(sum)}</div><div class="v-dim">↙ ${m(a)} &nbsp; ↗ ${m(b)}</div></div>`;
        card.replaceWith(make(`<div class="v v-row" style="align-items:stretch">${tile('Наличные', g.box, g.inWays.cash, g.outWays.cash, true)}${tile('Карта', g.inWays.card - g.outWays.card, g.inWays.card, g.outWays.card)}</div>`));
        for (const c of document.querySelectorAll('.ledger-filters .chip')) if (/Наличные|Карта/.test(c.textContent)) c.remove();
      },
    },
    {
      name: 'Неделя столбиками', kind: 'look', fixes: [1],
      what: 'Под суммой — семь дней: вверх пришло, вниз ушло. Без подписей на каждом столбике.',
      plus: 'касание дня открывает его операции и его «Отчёт дня», в том числе за прошлые дни.',
      dom: async () => {
        const { card, report, make, g, m } = V;
        const { loadLedger } = await import('/src/services/ledger.ts');
        const list = (await loadLedger()).entries;
        const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + 4 * 3600e3 - (6 - i) * 86400e3).toISOString().slice(0, 10));
        const { periodTotals } = await import('/src/domain/ledger.ts');
        const t = days.map((d) => { const x = periodTotals(list, d, d); return [x.cash.inFils + x.card.inFils, x.cash.outFils + x.card.outFils]; });
        const top = Math.max(1, ...t.flat());
        const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        card.replaceWith(make(`<div class="v v-dark"><div class="v-row v-sp"><span style="font-weight:600">Наличные</span><span class="v-dim">7 дней</span></div><div class="v-big">${m(g.box)}</div><div class="v-row" style="margin-top:10px;gap:6px">${days
          .map((d, i) => `<div style="flex:1;text-align:center;padding:4px 0;border-radius:10px;${i === 6 ? 'background:rgba(255,255,255,.12)' : ''}"><div style="height:46px;display:flex;align-items:flex-end;justify-content:center"><b style="width:14px;height:${Math.max(2, (t[i][0] / top) * 46)}px;background:#5be07f;border-radius:4px"></b></div><div style="height:46px;margin-top:2px;display:flex;justify-content:center"><b style="width:14px;height:${Math.max(2, (t[i][1] / top) * 46)}px;background:#8e8e93;border-radius:4px"></b></div><span class="v-dim">${names[new Date(d).getUTCDay()]}</span></div>`)
          .join('')}</div></div>`));
        report.remove();
      },
    },
    {
      name: 'Расход на месте', kind: 'act', pick: true, fixes: [2, 3],
      what: '«Расход» не открывает лист: карточка сама становится полем суммы. Остальной экран стоит, где стоял.',
      plus: 'сумма → на что → готово, три касания. Камера рядом: снял чек, сумма вписалась.',
      dom: () => {
        const { adds, report, expense } = V;
        report.remove();
        adds.prepend(expense);
        expense.style.cssText += 'background:#1c1c1e;color:#fff';
      },
      steps: [{ say: 'Коснулись «Расход» — карточка стала полем', do: async (page) => {
        await page.evaluate(() => {
          const { card, adds, icon, make } = V;
          card.replaceWith(make(`<div class="v v-dark"><div class="v-row v-sp"><span style="font-weight:600">Расход · наличные</span><button class="v-round" style="background:rgba(255,255,255,.14)">${icon.cam}</button></div>
            <div class="v-big" style="margin:2px 0 14px">45<span style="display:inline-block;width:2px;height:32px;background:#fff;margin:0 4px;vertical-align:-4px"></span><i>AED</i></div>
            <div style="display:flex;flex-wrap:wrap;gap:8px">${['Топливо', 'Запчасти', 'Расходники', 'Инструмент', 'Ещё'].map((x, i) => `<button class="v-chip" style="${i ? 'background:rgba(255,255,255,.14)' : 'background:#fff;color:#000'}">${x}</button>`).join('')}</div></div>`));
          adds.replaceWith(make(`<div class="v v-row"><button class="v-round">✕</button><button class="v-main">${icon.ok} Записать 45.00</button></div>`));
        });
      } }],
    },
    {
      name: 'Сверка по касанию', kind: 'act', fixes: [1, 3],
      what: 'Касание по сумме спрашивает, сколько в ящике на самом деле. «Начальные остатки» уходят в «Кассу».',
      plus: 'разница видна сразу, до закрытия дня, и пока ещё помнишь, что забыл записать.',
      dom: () => { V.report.remove(); V.card.querySelector('.money-card-start').textContent = 'Сверить'; },
      steps: [{ say: 'Ввели, что в ящике, — видно, чего не хватает', do: async (page) => {
        await page.evaluate(() => {
          const { card, adds, icon, make, g, m } = V;
          const real = 12000;
          card.replaceWith(make(`<div class="v v-dark"><div class="v-row v-sp"><span style="font-weight:600">В ящике</span><span class="v-dim">должно быть ${m(g.box)}</span></div><div class="v-big" style="margin:2px 0 12px">${m(real)}</div>
            <div class="v-row v-sp" style="border-top:.5px solid rgba(255,255,255,.18);padding-top:12px"><span>Не хватает <b style="color:#ff9f9a">${m(g.box - real)}</b></span><button class="v-chip" style="background:#fff;color:#000">Записать расход</button></div></div>`));
          adds.replaceWith(make(`<div class="v v-row"><button class="v-round">✕</button><button class="v-main">${icon.ok} Сошлось</button></div>`));
        });
      } }],
    },
    {
      name: 'Листать карточку', kind: 'act', fixes: [4],
      what: 'Карточку ведут пальцем вбок: Наличные → Карта → Нам должны → Мы должны. Точки показывают, где вы.',
      plus: 'долги видны здесь же, без вкладки «Долги». Кнопка под карточкой меняется вместе с ней.',
      css: '.v-dots{display:flex;justify-content:center;gap:6px;height:6px} .v-dots b{width:6px;height:6px;border-radius:3px;background:var(--app-label-3,#c7c7cc)} .v-dots b.on{width:18px;background:#1c1c1e}',
      dom: () => { V.report.remove(); V.card.after(V.make('<div class="v v-dots"><b class="on"></b><b></b><b></b><b></b></div>')); },
      steps: [{ say: 'Провели вбок дважды — кто должен вам', do: async (page) => {
        await page.evaluate(() => {
          const { card, adds, icon, make, g, m } = V;
          card.replaceWith(make(`<div class="v v-card"><div class="v-row v-sp"><span style="font-weight:600">Нам должны</span><span class="v-dim">клиентов: ${g.owedWho}</span></div><div class="v-big" style="margin:6px 0 10px">${m(g.owed)}</div><div class="v-row v-sp" style="border-top:.5px solid var(--app-hairline);padding-top:12px"><span>${g.owedWho ? 'Кто и сколько' : 'Никто не должен'}</span>${icon.go}</div></div>`));
          [...document.querySelectorAll('.v-dots b')].forEach((b, i) => b.classList.toggle('on', i === 2));
          adds.replaceWith(make(`<div class="v v-row"><button class="v-main">${icon.in} Долг вернули</button></div>`));
        });
      } }],
    },
    {
      name: 'Касса говорит', kind: 'place', fixes: [2, 3, 4],
      what: 'Вместо карточки и плиток — короткая фраза с числами и одно дело, которое нужно сейчас. Самый смелый вариант.',
      plus: 'приложение само называет следующий шаг: днём — расход, вечером — сверить кассу и отправить отчёт.',
      dom: () => {
        const { root, card, adds, report, month, icon, make, g, m } = V;
        adds.remove(); report.remove(); month.remove();
        card.replaceWith(make(`<div class="v" style="padding:6px 0 2px"><div style="font-size:25px;line-height:1.3;font-weight:700">В кассе ${m(g.box)}. <span style="color:var(--app-label-2)">За декабрь пришло</span> ${m(g.inFils)}<span style="color:var(--app-label-2)">, ушло</span> ${m(g.outFils)}<span style="color:var(--app-label-2)">.</span></div>
          <div class="v-row" style="margin-top:18px"><button class="v-main">${icon.ok} Сверить кассу</button><button class="v-round">${icon.plus}</button><button class="v-round">${icon.minus}</button></div><div class="v-dim" style="margin-top:8px">Вечер: осталось сверить и отправить отчёт дня</div></div>`));
        root.style.gap = '6px';
      },
    },
  ],
};
