/*
 * №25 (ZIP 31/12/2026): карточка кассы «Ожидается» — «Деньги · Касса». Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-25.cjs
 * Данные — демо и придуманные (seed): касса закрыта вчера, сегодня четыре движения наличными и топливо картой.
 */
const CARD = '.screen[data-role="top"] .tab-panel .surface';

/** Two weeks of a box counted every evening (three days off by a little) and a day in the middle of it — by the app's own services. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { addPayment, addExpense, addCashMovement, closeCashDay, cashState } = await import('/src/services/money.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { loadOrderBundle, bundleAmountDue } = await import('/src/services/orders.ts');
    const day = (ago) => new Date(Date.now() + 4 * 3600e3 - ago * 86400e3).toISOString().slice(0, 10);
    // A moment of a day; today's — never after now.
    const at = (ago, hm, fn) => runAt(new Date(Math.min(new Date(`${day(ago)}T${hm}:00+04:00`).getTime(), Date.now() - 60e3)).toISOString(), fn);
    const cats = await db.expenseCategories.toArray();
    const cat = (cats.find((c) => c.code === 'consumables') ?? cats[0]).id;
    const spend = (ago, hm, fils, vendor, note, method = 'cash') => at(ago, hm, () => addExpense({ date: day(ago), categoryId: cat, amountFils: fils, vatFils: 0, vendor, method, note, noLimit: true }));
    const take = (ago, hm, fils, note) => at(ago, hm, () => addIncome({ date: day(ago), category: 'other', amountFils: fils, method: 'cash', note }));
    // The demo's own movements wait for their day.
    const own = await db.cashMovements.toArray();
    for (const m of own) await db.cashMovements.update(m.id, { closingId: 'later' });
    const off = { 12: [-2000, 'Сдача'], 8: [500, 'Сдача'], 3: [-3500, 'Не записал расход'] };
    for (let d = 20; d >= 1; d--) {
      if (new Date(`${day(d)}T08:00:00Z`).getUTCDay() === 0) continue;
      if (d <= 5) for (const m of own.splice(0)) await db.cashMovements.update(m.id, { closingId: undefined });
      await take(d, '12:15', 40000 + d * 1500, 'Мелкий ремонт');
      await spend(d, '15:40', 12000 + d * 500, 'Ace Hardware', 'Расходники');
      let st = await cashState();
      if (st.expected > 124000 || d === 1) {
        const by = st.expected - 124000;
        await at(d, '20:40', () => addCashMovement({ direction: by > 0 ? 'out' : 'in', amountFils: Math.abs(by), reason: 'collection', note: 'Сдал владельцу' }));
        st = await cashState();
      }
      const [diff, why] = off[d] ?? [0, ''];
      const c = await at(d, '20:52', () => closeCashDay(st.expected + diff, why));
      await db.cashClosings.update(c.id, { date: day(d) });
    }
    // Today, since the count of yesterday.
    const ready = (await db.orders.toArray()).find((o) => o.stage === 'ready');
    const due = bundleAmountDue(await loadOrderBundle(ready.id));
    await at(0, '11:20', () => addPayment(ready.id, { kind: 'payment', method: 'cash', amountFils: due }));
    await spend(0, '12:45', 6500, 'Ace Hardware', 'Хомуты');
    await take(0, '14:10', 15000, 'Замена лампы');
    await spend(0, '15:05', 9000, 'ADNOC', 'Топливо', 'card');
    await spend(0, '16:30', 12000, 'Sharjah Spares Market', 'Доставка');
  });
}

/** The words and pieces every option takes. Figures — the demo's own, from the app's services. */
async function tools() {
  const { cashState } = await import('/src/services/money.ts');
  const { db } = await import('/src/db/db.ts');
  const st = await cashState();
  const closings = await db.cashClosings.toArray();
  const m = (fils, sign) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : sign ? '+' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const S = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const icon = {
    lock: S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path d="M12 15.500v1"/>'),
    doc: S('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4"/>'),
    dots: S('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>'), ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>'),
    plus: S('<path d="M12 5v14M5 12h14"/>'), minus: S('<path d="M5 12h14"/>'), swap: S('<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>'), down: S('<path d="m6 9 6 6 6-6"/>'), up: S('<path d="m6 15 6-6 6 6"/>'),
    hand: S('<path d="M4 12h13M12 7l5 5-5 5M21 4v16"/>'), go: S('<path d="m9 6 6 6-6 6"/>'), undo: S('<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/>'), look: S('<circle cx="10" cy="10" r="6"/><path d="m21 21-6-6"/>'),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const screen = document.querySelector('.screen[data-role="top"]');
  const card = screen.querySelector('.tab-panel .surface');
  const put = (html) => {
    const next = make(html);
    (window.V.at ?? card).replaceWith(next);
    window.V.at = next;
    return next;
  };
  /** The day the box was last counted, «30/12». */
  const last = new Date(new Date(st.lastClosing.closedAt).getTime() + 4 * 3600e3).toISOString();
  window.V = { st, closings, m, icon, make, put, card, screen, last: `${last.slice(8, 10)}/${last.slice(5, 7)}`, body: card.parentElement, movements: card.nextElementSibling };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.7em;opacity:.62;font-weight:600} .v button{border:0;font:inherit;color:inherit;background:none;padding:0}
    .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:18px 20px 20px} .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums}
    .v-big{font-size:40px;font-weight:700;line-height:1.1;letter-spacing:-.5px;font-variant-numeric:tabular-nums;margin:4px 0} .v b{font-weight:650}
    .v .v-btn{height:50px;border-radius:25px;background:var(--app-fill);font-weight:600;font-size:16px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;padding:0 14px;min-width:0} .v .v-ink{background:#1c1c1e;color:#fff}
    .v .v-round{width:50px;height:50px;border-radius:25px;background:var(--app-fill);display:grid;place-items:center;flex:0 0 auto} .v .v-round.v-ink{background:#1c1c1e}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap}
    .v .v-chip.v-ink{background:#1c1c1e;color:#fff} .v-green{color:#1e7b3a}.v-red{color:#c4271c} .v-line{border-top:.5px solid var(--app-hairline)} .v-badge{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;flex:0 0 auto}`;
  document.head.append(css);
}

module.exports = {
  n: 25,
  title: 'Касса: сколько должно быть',
  page: 'Деньги · Касса',
  route: '/money?tab=cash',
  el: CARD,
  now: 'Сумма, три строки, три кнопки и дата закрытия. Карточка занимает полэкрана, движения начинаются под ней.',
  cut: { y: 0, h: 844 },
  seed,
  tools,
  study: {
    taps: { since: 'Счёт с 31/12/2026, один день — для выводов мало.', items: [{ what: 'Отчёт дня', n: 1 }, { what: 'Закрыть день', n: 0 }, { what: 'Приход / расход', n: 0 }] },
    logic: [
      { bad: 'Кнопка «Приход / расход» — не про расход: топливо, записанное через неё, уходит из кассы, но в «Расходах» его нет.', fix: 'Одна запись, а куда её положить, решает приложение. Или честное слово «Внести / изъять».' },
      { bad: '«Закрыть день» всегда чёрная. Закрыли — зовёт снова, и в «Закрытых днях» встают два за один день. Забыли вчера — вчерашний запишется сегодняшним.', fix: 'Кнопка знает, какой день ещё не закрыт.' },
      { bad: 'Одна сумма стоит трижды: в карточке, у верхней строки списка и снова в окне закрытия. День закрытия — дважды.', fix: 'Считать прямо в карточке, без второго окна.' },
      { bad: '«Приход» и «Расход» не нажимаются: из чего они сложились, видно только прокруткой.', fix: 'Касание по числу показывает, что в нём.' },
      { bad: 'Не хватает денег — окно спрашивает причину, а искать её вам. И слова на кнопке обрезаны с двух сторон.', fix: 'Приложение само ищет, где ошибка.' },
    ],
    less: ['Строку «Последнее закрытие»: день уже стоит выше.', '«Отчёт дня» во всю ширину: хватит значка, крупно — после закрытия.', 'Окно закрытия, если касса сошлась.', 'Список «Закрытые дни» под всеми движениями: до него далеко.'],
  },
  variants: [
    {
      name: 'Одна строка', kind: 'place', fixes: [3],
      what: 'Карточки нет. Сумма, что изменилось за день, и замок справа. Остальное — под «⋯». Движения сразу под суммой.',
      plus: 'под суммой видно, когда кассу считали. Не считали больше дня — строка станет оранжевой.',
      dom: () => {
        const { st, m, icon, put, body } = V;
        put(`<div class="v v-row v-sp" style="padding:2px 4px 0"><div style="min-width:0"><div class="v-big" style="margin:0">${m(st.expected)}</div>
          <div class="v-num" style="font-size:15px;margin-top:4px"><b class="v-green">${m(st.inFils, 1)}</b> &nbsp;<b>${m(-st.outFils)}</b></div><div class="v-dim" style="margin-top:2px">Посчитана вчера</div></div>
          <div class="v-row" style="gap:8px"><button class="v-round" aria-label="Ещё">${icon.dots}</button><button class="v-round v-ink" aria-label="Закрыть день">${icon.lock}</button></div></div>`);
        body.style.gap = '20px';
      },
    },
    {
      name: 'Собранная карточка', kind: 'look', fixes: [4],
      cut: { y: 112, h: 440 },
      what: 'Та же карточка, вдвое ниже. Было, пришло, ушло — в ряд. Одна большая кнопка, две другие стали значками.',
      plus: 'нажали «Пришло» или «Ушло» — тут же видно, из чего оно сложилось.',
      dom: () => {
        const { st, m, icon, put, last } = V;
        V.compact = (open) => `<div class="v v-card"><div class="v-dim">Должно быть</div><div class="v-big">${m(st.expected)}</div>
          <div class="v-row v-num" style="gap:8px;margin:12px 0 ${open ? 8 : 16}px">${[['Было ' + last, m(st.opening), ''], ['Пришло', m(st.inFils, 1), 'v-green'], ['Ушло', m(-st.outFils), '']]
            .map(([a, b, c], i) => `<button style="flex:1;text-align:left;border-radius:14px;padding:9px 10px;background:${open && i === 1 ? 'var(--app-card);box-shadow:inset 0 0 0 1.5px #1c1c1e' : i ? 'var(--app-fill)' : 'transparent;padding-left:0'}"><span class="v-dim" style="display:block;white-space:nowrap">${a}</span><b class="${c}" style="font-size:17px">${b}</b></button>`).join('')}</div>
          ${open ? `<div style="margin-bottom:14px">${[['Оплата заказа', 39900], ['Замена лампы', 15000]].map(([a, b], i) => `<div class="v-row v-sp v-num ${i ? 'v-line' : ''}" style="min-height:44px"><span>${a}</span><span class="v-row" style="gap:6px"><b>${m(b)}</b><span style="color:var(--app-label-3);display:flex">${icon.go}</span></span></div>`).join('')}</div>` : ''}
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.lock} Закрыть день</button><button class="v-round" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" aria-label="Отчёт дня">${icon.doc}</button></div></div>`;
        put(V.compact(false));
      },
      steps: [{ say: 'Коснулись «Пришло» — вот из чего оно', do: (page) => page.evaluate(() => V.put(V.compact(true))) }],
    },
    {
      name: 'Сошлось?', kind: 'act', pick: true, fixes: [2, 3],
      cut: { y: 112, h: 232 },
      what: 'Карточка спрашивает: в ящике столько? «Да» закрывает день. «Другая сумма» — поле тут же. Остальное — значками в углу.',
      plus: 'закрыли — на месте кнопок сразу «Отчёт дня». Снова спросит, только если потом были деньги.',
      dom: () => {
        const { st, m, icon, put } = V;
        V.ask = (head, big, sub, left, right, corner = '') => put(`<div class="v v-card" style="position:relative">${corner}<div class="v-row" style="font-size:17px;font-weight:600;min-height:30px">${head}</div><div class="v-big" style="font-size:44px;margin:4px 0">${big}</div>
          <div class="v-dim v-num" style="font-size:15px;margin-bottom:16px">${sub}</div><div class="v-row" style="gap:8px"><button class="v-btn">${left}</button><button class="v-btn v-ink">${right}</button></div></div>`);
        V.ask('В ящике столько?', m(st.expected), `${m(st.opening)} <b class="v-green">${m(st.inFils, 1)}</b> <b style="color:var(--mantine-color-text)">${m(-st.outFils)}</b>`, 'Другая сумма', `${icon.ok} Да, сошлось`,
          `<div class="v-row" style="gap:6px;position:absolute;right:14px;top:14px"><button class="v-round" style="width:44px;height:44px" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" style="width:44px;height:44px" aria-label="Отчёт дня">${icon.doc}</button></div>`);
      },
      steps: [
        { say: '«Другая сумма» — сразу видно, сколько не так', do: (page) => page.evaluate(() => {
          const { st, m, icon } = V;
          V.ask('В ящике', `1,594<span style="display:inline-block;width:2px;height:36px;background:#1c1c1e;margin-left:4px;vertical-align:-4px"></span>`, `<b class="v-red">Не хватает ${m(st.expected - 159400)}</b> &nbsp;из ${m(st.expected)}`, 'Назад', 'Указать причину');
        }) },
        { say: '«Да, сошлось» — закрыт, дальше отчёт', do: (page) => page.evaluate(() => {
          const { st, m, icon, movements, screen } = V;
          V.ask(`<span class="v-badge" style="background:#e2f6e8;color:#1e7b3a;width:30px;height:30px">${icon.ok}</span>День закрыт`, m(st.expected), 'С этой суммы начнётся завтра', `${icon.undo} Отменить`, `${icon.doc} Отчёт дня`);
          // Counted: its movements are the closed day's now.
          movements.remove();
          const row = [...screen.querySelectorAll('.tab-panel .list')].at(-1)?.querySelector('.list-row');
          if (row) {
            const today = row.cloneNode(true);
            const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10).split('-').reverse().join('/');
            today.querySelector('.title').textContent = now;
            today.querySelector('.subtitle').textContent = 'Должно быть 1,604.00 AED · факт 1,604.00 AED · Карта 90.00 AED';
            row.before(today);
          }
        }) },
      ],
    },
    {
      name: 'По купюрам', kind: 'act', fixes: [3],
      cut: { y: 112, h: 440 },
      what: 'Кнопка открывает купюры прямо в карточке. Касание по купюре — ещё одна. Сумму приложение складывает само.',
      plus: 'пока считаете, видно, сколько ещё не найдено. В уме складывать не надо.',
      dom: () => {
        const { st, m, icon, put } = V;
        put(`<div class="v v-card"><div class="v-row v-sp"><span class="v-dim">Должно быть</span><span class="v-dim v-num">${m(st.inFils, 1)} &nbsp;${m(-st.outFils)}</span></div><div class="v-big" style="margin-bottom:16px">${m(st.expected)}</div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">Посчитать купюры</button><button class="v-round" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" aria-label="Отчёт дня">${icon.doc}</button></div></div>`);
      },
      steps: [{ say: 'Считаем: осталась мелочь', do: (page) => page.evaluate(() => {
        const { st, m, icon, put } = V;
        const got = { 500: 2, 200: 2, 100: 1, 50: 2 };
        const sum = Object.entries(got).reduce((s, [a, b]) => s + a * b * 100, 0);
        put(`<div class="v v-card" style="padding-bottom:16px"><div class="v-row v-sp"><span class="v-dim">В ящике</span><span class="v-dim v-num">из ${m(st.expected)}</span></div><div class="v-row v-sp"><div class="v-big">${m(sum)}</div><b class="v-num" style="color:#b25e00">ещё ${m(st.expected - sum)}</b></div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0">${[500, 200, 100, 50, 20, 10, 5, 1].map((x) => `<button style="height:64px;border-radius:14px;${got[x] ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-fill)'}"><b style="font-size:19px;display:block">${x}</b><span style="font-size:14px;opacity:.75">${got[x] ? `× ${got[x]}` : x === 1 ? 'монета' : '—'}</span></button>`).join('')}</div>
          <div class="v-row" style="gap:8px"><button class="v-round" aria-label="Убрать последнюю">${icon.undo}</button><button class="v-btn" style="color:var(--app-label-2)">Закрыть день</button></div></div>`);
      }) }],
    },
    {
      name: 'Линия дня', kind: 'look', fixes: [4],
      cut: { y: 112, h: 400 },
      what: 'Как менялась касса с вечера: пришло — линия вверх, ушло — вниз. Вместо трёх строк с числами.',
      plus: 'ведёте пальцем по линии — видно, сколько было в ящике в любой час и что её сдвинуло.',
      dom: () => {
        const { st, m, icon, put } = V;
        const pts = [[8, st.opening], ...st.lines.map((l) => { const d = new Date(new Date(l.m.at).getTime() + 4 * 3600e3); return [d.getUTCHours() + d.getUTCMinutes() / 60, l.after]; })];
        const end = Math.max(21, pts.at(-1)[0]);
        const lo = Math.min(...pts.map((p) => p[1])) - 6000;
        const hi = Math.max(...pts.map((p) => p[1])) + 3000;
        const X = (h) => ((h - 8) / (end - 8)) * 318;
        const Y = (v) => 118 - ((v - lo) / (hi - lo)) * 108;
        const path = pts.map(([h, v], i) => (i ? `H${X(h).toFixed(1)}V${Y(v).toFixed(1)}` : `M0 ${Y(v).toFixed(1)}`)).join('') + 'H318';
        V.line = (k) => {
          const l = k === undefined ? undefined : st.lines[k];
          const p = l && pts[k + 1];
          const hm = l && `${String(Math.floor(p[0])).padStart(2, '0')}:${String(Math.round((p[0] % 1) * 60)).padStart(2, '0')}`;
          return `<div class="v v-card"><div class="v-row v-sp"><span class="v-dim">${l ? `Было в ${hm}` : 'Должно быть'}</span><span class="v-dim v-num">${l ? `<b class="v-green">${m(l.m.amountFils, 1)}</b> &nbsp;Замена лампы` : `<b class="v-green">${m(st.inFils, 1)}</b> &nbsp;<b style="color:var(--mantine-color-text)">${m(-st.outFils)}</b>`}</span></div>
            <div class="v-big">${m(l ? l.after : st.expected)}</div>
            <svg viewBox="0 0 318 120" width="318" height="120" style="display:block;overflow:visible;margin-top:6px"><path d="${path}V120H0Z" fill="var(--app-fill)"/><path d="${path}" fill="none" stroke="#1c1c1e" stroke-width="2.5" stroke-linejoin="round"/>
            ${l ? `<path d="M${X(p[0])} 0V120" stroke="var(--app-label-3)" stroke-width="1.5" stroke-dasharray="3 3"/><circle cx="${X(p[0])}" cy="${Y(p[1])}" r="8" fill="#1c1c1e" stroke="#fff" stroke-width="3"/>` : `<circle cx="318" cy="${Y(st.expected)}" r="6" fill="#1c1c1e" stroke="#fff" stroke-width="2.500"/>`}</svg>
            <div class="v-row v-sp v-dim" style="font-size:13px;margin:6px 0 14px"><span>8:00</span><span>12:00</span><span>16:00</span><span>сейчас</span></div>
            <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.lock} Закрыть день</button><button class="v-round" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" aria-label="Отчёт дня">${icon.doc}</button></div></div>`;
        };
        put(V.line());
      },
      steps: [{ say: 'Провели пальцем до двух часов дня', do: (page) => page.evaluate(() => V.put(V.line(2))) }],
    },
    {
      name: 'Сдать владельцу', kind: 'act', fixes: [1],
      cut: { y: 112, h: 420 },
      what: 'Касса поделена: сколько остаётся на сдачу и сколько отдать владельцу. Сумму к сдаче считать не надо.',
      plus: 'приложение помнит, сколько мелочи вы оставляете, и готовит сдачу одним касанием.',
      dom: () => {
        const { st, m, icon, put } = V;
        const keep = 30000;
        put(`<div class="v v-card"><div class="v-dim">Должно быть</div><div class="v-big">${m(st.expected)}</div>
          <div style="display:flex;gap:3px;height:12px;margin:12px 0 8px"><span style="flex:${keep};background:var(--app-label-3);border-radius:6px"></span><span style="flex:${st.expected - keep};background:#1c1c1e;border-radius:6px"></span></div>
          <div class="v-row v-sp v-num" style="margin-bottom:16px"><div><span class="v-dim">На сдачу</span><br><b style="font-size:19px">${m(keep)}</b></div><div style="text-align:right"><span class="v-dim">Владельцу</span><br><b style="font-size:19px">${m(st.expected - keep)}</b></div></div>
          <button class="v-btn v-ink" style="width:100%">${icon.hand} Сдать владельцу</button>
          <div class="v-row" style="gap:8px;margin-top:8px"><button class="v-btn">${icon.lock} Закрыть</button><button class="v-btn">${icon.doc} Отчёт</button></div></div>`);
      },
      steps: [{ say: 'Сдали — в кассе осталась мелочь на завтра', do: (page) => page.evaluate(() => {
        const { st, m, icon, put, movements } = V;
        const keep = 30000;
        put(`<div class="v v-card"><div class="v-dim">Должно быть</div><div class="v-big">${m(keep)}</div>
          <div class="v-row" style="margin:10px 0 16px"><span class="v-badge" style="background:#e2f6e8;color:#1e7b3a;width:30px;height:30px">${icon.ok}</span><span style="flex:1">Владельцу <b class="v-num">${m(st.expected - keep)}</b></span></div>
          <div class="v-row" style="gap:8px"><button class="v-btn">Отменить</button><button class="v-btn v-ink">Закрыть день</button></div></div>`);
        const first = movements.querySelector('.list-row');
        const row = first.cloneNode(true);
        [...row.querySelectorAll('.title *')].at(-1).textContent = 'Сдал владельцу';
        const lines = row.querySelector('.subtitle .mantine-Stack-root').children;
        lines[0].remove();
        lines[0].textContent = 'Сейчас';
        const right = row.lastElementChild;
        right.children[0].innerHTML = right.children[0].innerHTML.replace('120', '1,304');
        right.children[1].textContent = 'в кассе 300.00';
        first.before(row);
      }) }],
    },
    {
      name: 'Найдёт ошибку', kind: 'act', fixes: [3, 5],
      cut: { y: 112, h: 410 },
      what: 'Поле «В ящике» — прямо в карточке. Вписали, сколько насчитали, и сразу видно: сошлось или нет.',
      plus: 'не сошлось — приложение находит похожую запись. Например, 90.00 за топливо записаны картой. Исправить — одно касание.',
      dom: () => {
        const { st, m, icon, put } = V;
        put(`<div class="v v-card"><div class="v-row" style="align-items:stretch;gap:12px"><div style="flex:1"><div class="v-dim">Должно быть</div><div class="v-num" style="font-size:28px;font-weight:700;padding:9px 0">${m(st.expected)}</div></div>
          <div style="flex:1"><div class="v-dim">В ящике</div><div style="height:50px;border-radius:14px;background:var(--app-fill);display:flex;align-items:center;padding:0 14px;color:var(--app-label-3);font-size:20px;margin-top:4px">0.00</div></div></div>
          <div class="v-dim v-num" style="margin:12px 0 16px;font-size:15px">Сегодня <b class="v-green">${m(st.inFils, 1)}</b> &nbsp;<b style="color:var(--mantine-color-text)">${m(-st.outFils)}</b></div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink" style="opacity:.35">${icon.lock} Закрыть день</button><button class="v-round" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" aria-label="Отчёт дня">${icon.doc}</button></div></div>`);
      },
      steps: [{ say: 'Вписали 1,514 — вот похожая запись', do: (page) => page.evaluate(() => {
        const { st, m, icon, put } = V;
        const real = st.expected - 9000;
        put(`<div class="v v-card"><div class="v-row" style="align-items:stretch;gap:12px"><div style="flex:1"><div class="v-dim">Должно быть</div><div class="v-num" style="font-size:28px;font-weight:700;padding:9px 0">${m(st.expected)}</div></div>
          <div style="flex:1"><div class="v-dim">В ящике</div><div class="v-num" style="height:50px;border-radius:14px;background:var(--app-fill);box-shadow:inset 0 0 0 1.5px #1c1c1e;display:flex;align-items:center;padding:0 14px;font-size:22px;font-weight:700;margin-top:4px">${m(real)}</div></div></div>
          <b class="v-red v-num" style="display:block;margin:12px 0 12px;font-size:17px">Не хватает ${m(9000)}</b>
          <div style="border-radius:16px;background:var(--app-fill);padding:12px 14px 14px;margin-bottom:12px"><div class="v-row v-sp"><div><b>Топливо · ADNOC</b><div class="v-dim">сегодня, записано картой</div></div><b class="v-num" style="font-size:17px">${m(9000)}</b></div><button class="v-btn v-ink" style="width:100%;height:46px;margin-top:12px">Было наличными</button></div>
          <button class="v-btn" style="width:100%">Другая причина</button></div>`);
      }) }],
    },
    {
      name: 'День за днём', kind: 'look', fixes: [2],
      what: 'Каждый незакрытый день — своей строкой. На снимке вчера забыли закрыть: видно сразу, и кнопка стоит у него.',
      plus: 'забытый день закрывается своим числом, а не сегодняшним. Закрыли — строка ушла.',
      dom: () => {
        const { st, m, icon, put, movements } = V;
        const day = (name, sub, sum, a, b, ink) => `<div style="padding:16px 0 18px"><div class="v-row v-sp"><b style="font-size:17px">${name}</b><span class="v-dim" ${ink ? 'style="color:#b25e00;font-weight:600"' : ''}>${sub}</span></div>
          <div class="v-row v-sp" style="margin-top:4px"><div><div class="v-num" style="font-size:32px;font-weight:700;line-height:1.15">${m(sum)}</div><div class="v-num" style="font-size:15px;margin-top:2px"><b class="v-green">${m(a, 1)}</b> &nbsp;<b>${m(-b)}</b></div></div><button class="v-btn ${ink ? 'v-ink' : ''}" style="flex:0 0 auto;padding:0 18px">${icon.lock} Закрыть</button></div></div>`;
        put(`<div class="v v-card" style="padding:2px 20px 0">${day('Вчера', 'не закрыт', st.opening, 38000, 12000, true)}<div class="v-line"></div>${day('Сегодня', 'идёт', st.expected, st.inFils, st.outFils)}<div class="v-line v-row" style="gap:8px;padding:14px 0"><button class="v-btn" style="padding:0 8px">${icon.swap} Внести / изъять</button><button class="v-btn" style="flex:0 0 auto">${icon.doc} Отчёт</button></div></div>`);
        movements.querySelector('h5, h4, h3').textContent = 'Сегодня';
      },
    },
    {
      name: 'Касса у пальца', kind: 'place', fixes: [1, 3],
      cut: { y: 330, h: 514 },
      say: 'Как стоит: низ экрана',
      what: 'Сверху — сразу движения. Сумма и кнопки — внизу, под большим пальцем, и не уезжают. Замок закрывает день и открывает отчёт.',
      plus: '«−» и «＋» — одна запись на всё. Топливо уйдёт в «Расходы», «Владельцу» — только из кассы: решает приложение.',
      dom: () => {
        const { st, m, icon, make, screen, card, movements } = V;
        card.remove();
        movements.querySelector('h5, h4, h3').textContent = `С закрытия ${V.last}`;
        const css = document.createElement('style');
        css.textContent = '.v-dock{position:absolute;left:10px;right:10px;bottom:92px;z-index:40;background:var(--app-card);border-radius:26px;padding:12px 12px 12px 20px;box-shadow:0 0 0 .5px var(--app-hairline),0 6px 24px rgba(0,0,0,.10)}';
        document.head.append(css);
        V.dock = make(`<div class="v v-dock v-row v-sp"><div><div class="v-dim">Должно быть</div><div class="v-num" style="font-size:26px;font-weight:700;line-height:1.15">${m(st.expected)}</div></div><div class="v-row" style="gap:8px"><button class="v-round">${icon.minus}</button><button class="v-round">${icon.plus}</button><button class="v-round v-ink">${icon.lock}</button></div></div>`);
        screen.append(V.dock);
      },
      steps: [{ say: 'Коснулись «−»: сумма и на что', do: (page) => page.evaluate(() => {
        const { st, m, icon, make } = V;
        V.dock.replaceWith(make(`<div class="v v-dock" style="padding:16px"><div class="v-row v-sp"><span class="v-dim">Из кассы</span><span class="v-dim v-num">останется ${m(st.expected - 4500)}</span></div>
          <div class="v-big" style="margin:2px 0 12px">45<span style="display:inline-block;width:2px;height:34px;background:#1c1c1e;margin-left:4px;vertical-align:-4px"></span></div>
          <div class="v-dim" style="margin-bottom:6px">Расход</div><div style="display:flex;flex-wrap:wrap;gap:8px"><button class="v-chip v-ink">Топливо</button><button class="v-chip">Расходники</button><button class="v-chip">Ещё</button></div>
          <div class="v-dim" style="margin:12px 0 6px">Не расход</div><div style="display:flex;gap:8px"><button class="v-chip">Владельцу</button><button class="v-chip">Поправить кассу</button></div>
          <div class="v-row" style="gap:8px;margin-top:16px"><button class="v-round">${icon.x}</button><button class="v-btn v-ink">${icon.ok} Записать 45.00</button></div></div>`));
      }) }],
    },
    {
      name: 'Месяц кассы', kind: 'look', fixes: [2],
      what: 'Под суммой — весь месяц: серый день сошёлся, красный нет, с суммой. Самый смелый вариант.',
      plus: 'видно, в какие дни касса не сходится. Касание по дню открывает его пересчёт и отчёт.',
      dom: () => {
        const { st, m, icon, put, closings } = V;
        const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
        const [y, mo] = now.split('-').map(Number);
        const n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        const shift = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7;
        const by = new Map(closings.map((c) => [c.date, c]));
        const mine = [...by.values()].filter((c) => c.date.startsWith(now.slice(0, 7)));
        const cell = (d) => {
          const key = `${now.slice(0, 8)}${String(d).padStart(2, '0')}`;
          const c = by.get(key);
          const off = c?.diffFils;
          const look = key === now ? 'box-shadow:inset 0 0 0 2px #1c1c1e;font-weight:700' : off ? 'background:#fde7e6;color:#c4271c;font-weight:700' : c ? 'background:var(--app-fill);font-weight:600' : 'color:var(--app-label-3)';
          return `<button style="height:44px;border-radius:12px;font-size:15px;line-height:1.1;${look}">${d}${off ? `<br><span style="font-size:12px">${off > 0 ? '+' : '−'}${Math.abs(off) / 100}</span>` : ''}</button>`;
        };
        put(`<div class="v v-card" style="padding:16px 16px 16px"><div class="v-row v-sp" style="padding:0 4px"><div><div class="v-dim">Должно быть</div><div class="v-big" style="font-size:34px;margin:2px 0 0">${m(st.expected)}</div></div><div style="text-align:right"><b style="font-size:19px">${mine.filter((c) => !c.diffFils).length} из ${mine.length}</b><div class="v-dim">дней сошлось</div></div></div>
          <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:12px 0">${'Пн Вт Ср Чт Пт Сб Вс'.split(' ').map((x) => `<span class="v-dim" style="font-size:12px;text-align:center">${x}</span>`).join('')}${'<span></span>'.repeat(shift)}${Array.from({ length: n }, (_, i) => cell(i + 1)).join('')}</div>
          <div class="v-row" style="gap:8px"><button class="v-btn v-ink">${icon.lock} Закрыть сегодня</button><button class="v-round" aria-label="Внести / изъять">${icon.swap}</button><button class="v-round" aria-label="Отчёт дня">${icon.doc}</button></div></div>`);
      },
    },
  ],
};
