/*
 * №35 (ZIP 01/01/2027): «Деньги · Зарплаты», весь экран. Снимок владельца пуст (ошибка съёмки) — место открыто в приложении.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-35.cjs
 * Данные — придуманные: шесть человек, авансы, выплаты, один долг с прошлого месяца, один аванс без подписи.
 */

/** Six invented people: an advance or two each, one paid whole, one ahead, one cash advance not signed yet, one owed a little since the month before. */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { shiftMonth } = await import('/src/domain/payroll.ts');
    const { paySalary } = await import('/src/services/money.ts');
    const { saveEmployee, addDeduction } = await import('/src/services/payroll.ts');
    const { addIncome } = await import('/src/services/ledger.ts');
    const { demoSignature } = await import('/src/services/demoPhotos.ts');
    const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
    const last = shiftMonth(now, -1); // the month on the picture
    const [m2, m3] = [shiftMonth(now, -2), shiftMonth(now, -3)];
    // (The app's own two are not on the payroll: everyone here is made up.)
    await db.employees.clear();
    await addIncome({ category: 'other', amountFils: 3_650_000, method: 'cash', date: `${m3}-01`, note: 'Demo' });
    const at = (d, fn) => runAt(new Date(`${d}T17:30:00+04:00`).toISOString(), fn);
    const people = [
      ['Bilal Anwar', 'ac', 2800, last, [['advance', 9, 400, 'later']]],
      ['Danilo Cruz', 'washer', 1500, m3, [['advance', 7, 900], ['advance', 20, 800]]],
      ['Imran Qureshi', 'helper', 1800, m2, [['advance', 5, 600], ['advance', 21, 500]]],
      ['Joseph Mathew', 'electrician', 3000, m3, [['advance', 12, 1000], ['salary', 30, 2000]]],
      ['Suresh Pillai', 'body', 3400, m3, [['advance', 6, 700], ['advance', 19, 500, 'transfer']]],
      ['Tariq Nasser', 'mechanic', 3200, m3, [['advance', 5, 500], ['advance', 18, 700]]],
    ];
    for (const [i, [name, role, salary, since, pays]] of people.entries()) {
      const e = await saveEmployee({ id: `demo-staff-${i}`, name, role, phone: '', active: true, monthlySalaryFils: salary * 100, since });
      const signature = await demoSignature(i + 2);
      for (const m of [m3, m2].filter((x) => x >= since)) {
        const short = m === m2 && name.startsWith('Tariq') ? 300 : 0;
        await at(`${m}-28`, () => paySalary({ employeeId: e.id, month: m, kind: 'salary', amountFils: (salary - short) * 100, method: 'cash', date: `${m}-28`, signature }));
      }
      for (const [kind, d, sum, how] of pays) {
        const date = `${last}-${String(d).padStart(2, '0')}`;
        await at(date, () => paySalary({ employeeId: e.id, month: last, kind, amountFils: sum * 100, method: how === 'transfer' ? 'transfer' : 'cash', date, ...(how ? {} : { signature }) }));
      }
      if (name.startsWith('Imran')) await at(`${last}-22`, () => addDeduction({ employeeId: e.id, month: last, amountFils: 10000, note: 'Инструмент', date: `${last}-22` }));
    }
  });
}

/** The words and pieces every option takes. Every figure — from the app's own services. */
async function tools() {
  const { loadPayroll } = await import('/src/services/payroll.ts');
  const { cashState } = await import('/src/services/money.ts');
  const { shiftMonth, toPay, needsSignature } = await import('/src/domain/payroll.ts');
  const { monthWord } = await import('/src/domain/dates.ts');
  const now = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
  const month = shiftMonth(now, -1);
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const word = (x) => cap(monthWord(x, 'ru').replace(/\s*\d{4}.*$/, ''));
  const keys = [3, 2, 1, 0].map((n) => shiftMonth(now, -n));
  const pays = {};
  for (const k of keys) pays[k] = await loadPayroll(k);
  const p = pays[month];
  const root = document.querySelector('.screen[data-role="top"] [data-salaries]');
  const avs = [...root.querySelectorAll('.person-avatar')];
  const roles = { ac: 'Кондиционерщик', washer: 'Мойщик', helper: 'Помощник', electrician: 'Электрик', body: 'Маляр', mechanic: 'Механик' };
  const people = p.rows.map((r, i) => ({
    id: r.employee.id, name: r.employee.name, first: r.employee.name.split(' ')[0], role: roles[r.employee.role], m: r.month, left: toPay(r.month), net: r.month.leftFils,
    owed: r.month.carryFils + r.month.dueFils, paid: r.month.paidFils, unsigned: r.month.rows.filter(needsSignature).reduce((s, x) => s + x.amountFils, 0),
    av: (size = 44) => { const a = avs[i].cloneNode(true); a.style.width = a.style.height = `${size}px`; a.style.fontSize = `${Math.round(size * 0.38)}px`; a.style.flex = '0 0 auto'; return a.outerHTML; },
  }));
  const cash = (await cashState()).expected;
  const m = (fils) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const k = (fils) => `${fils < 0 ? '−' : ''}${String(Math.round(Math.abs(fils) / 100)).replace(/\B(?=(\d{3})+$)/g, ',')}`;
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:0 0 auto">${d}</svg>`;
  const icon = {
    ok: S('<path d="m5 12 5 5L20 7"/>'), x: S('<path d="M6 6l12 12M18 6 6 18"/>'), go: S('<path d="m9 6 6 6-6 6"/>', 18), back: S('<path d="m15 6-6 6 6 6"/>'), down: S('<path d="m6 9 6 6 6-6"/>', 18), plus: S('<path d="M12 5v14M5 12h14"/>'),
    pen: S('<path d="M4 20c3-9 5-13 7-13s0 6-1 9 3-4 5-4 0 5 5 3"/>'), cash: S('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>'), pdf: S('<path d="M14 3v5h5M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 13h6M9 17h4"/>'),
    card: S('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/>'),
  };
  const sig = (n, w = 62, h = 26) => `<svg viewBox="0 0 120 48" width="${w}" height="${h}" fill="none" stroke="var(--mantine-color-text)" stroke-width="3" stroke-linecap="round">${['<path d="M6 34C18 4 26 6 24 28s10-22 18-16 2 22 12 14 8-16 16-10 6 16 18 8 14-10 24-8"/>', '<path d="M8 20c10-16 24-12 16 8S6 44 22 34 44 8 50 14s-8 24 4 20 14-22 22-16 0 20 12 14 16-12 26-10"/>', '<path d="M6 36 28 8l2 28L54 8l2 26c10-6 12-18 20-14s0 16 10 14 14-10 28-12"/>'][n % 3]}</svg>`;
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const wait = people.filter((x) => x.left > 0);
  const done = people.filter((x) => x.left <= 0);
  const V = (window.V = { root, month, now, keys, pays, p, people, wait, done, cash, m, k, icon, sig, make, word, name: word(month), prev: word(shiftMonth(month, -1)), next: word(now), all: p.leftFils, screen: document.querySelector('.screen[data-role="top"]'), monthField: root.querySelector('.month-field') });
  V.gen = { Январь: 'января', Февраль: 'февраля', Март: 'марта', Апрель: 'апреля', Май: 'мая', Июнь: 'июня', Июль: 'июля', Август: 'августа', Сентябрь: 'сентября', Октябрь: 'октября', Ноябрь: 'ноября', Декабрь: 'декабря' };
  V.pre = { Январь: 'январе', Февраль: 'феврале', Март: 'марте', Апрель: 'апреле', Май: 'мае', Июнь: 'июне', Июль: 'июле', Август: 'августе', Сентябрь: 'сентябре', Октябрь: 'октябре', Ноябрь: 'ноябре', Декабрь: 'декабре' };
  V.by = (first) => people.find((x) => x.first === first);
  /** The tab's body drawn anew; `month` — the app's own field stays above it. */
  V.body = (html, { month: keep = true } = {}) => {
    root.style.gap = '14px';
    root.replaceChildren(...(keep ? [V.monthField] : []), make(`<div class="v v-page">${html}</div>`));
  };
  V.row = (x, { sub, right, size = 44, attr = '' } = {}) => `<div class="v-line-row" ${attr}>${x.av(size)}<div class="v-body"><b>${x.name}</b>${sub ? `<span class="v-dim">${sub}</span>` : ''}</div>${right ?? ''}</div>`;
  V.dock = (html) => V.screen.append((V.docked = make(`<div class="v v-dock">${html}</div>`)));
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v i{font-style:normal;font-size:.76em} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:inherit}
    .v-page{display:flex;flex-direction:column;gap:14px;padding-bottom:110px} .v .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);padding:16px} .v .v-list{background:var(--app-card);border-radius:var(--radius-group,22px);overflow:hidden} .v b{font-weight:650}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:14px;font-weight:400} .v-num{font-variant-numeric:tabular-nums;font-weight:650;white-space:nowrap} .v-big{font-size:38px;font-weight:700;line-height:1.1;letter-spacing:-.4px;font-variant-numeric:tabular-nums}
    .v .v-line-row{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:9px 16px;position:relative;background:var(--app-card)} .v-line-row + .v-line-row::before{content:'';position:absolute;top:0;right:0;left:72px;border-top:.5px solid var(--app-hairline)}
    .v-body{flex:1;min-width:0;display:flex;flex-direction:column} .v-body>b,.v-body>.v-dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .v-head{display:flex;justify-content:space-between;align-items:baseline;padding:6px 16px 0;margin-bottom:-6px;font-size:17px;font-weight:700}
    .v .v-btn{height:50px;border-radius:25px;background:var(--app-fill);font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;padding:0 16px;min-width:0}
    .v .v-chip{height:44px;padding:0 15px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap;font-variant-numeric:tabular-nums;flex:0 0 auto} .v .v-ink{background:#1c1c1e;color:#fff}
    .v-green{color:var(--mantine-color-green-8)} .v-warn{color:var(--mantine-color-orange-8)} .v-vio{color:var(--mantine-color-violet-7)} .v-bar{height:6px;border-radius:3px;background:var(--app-fill);overflow:hidden} .v-bar>s{display:block;height:100%;border-radius:3px;background:#1c1c1e}
    .v-dock{position:absolute;left:12px;right:12px;bottom:94px;z-index:40;background:var(--app-card);border-radius:28px;padding:10px;box-shadow:0 0 0 .5px var(--app-hairline),0 6px 24px rgba(0,0,0,.10)}
    .v-pad{height:118px;border-radius:18px;border:1px solid var(--app-hairline);display:flex;align-items:center;justify-content:center;position:relative} .v-pad>span{position:absolute;bottom:8px}`;
  document.head.append(css);
}

module.exports = {
  n: 35,
  title: 'Зарплаты',
  page: 'Деньги · Зарплаты · весь экран',
  route: '/money?tab=salaries',
  el: '.screen[data-role="top"]',
  seed,
  tools,
  open: async (page) => {
    await page.locator('[data-salaries] .month-field').waitFor();
    await page.getByLabel('Прошлый месяц').first().click();
    await page.waitForTimeout(700);
  },
  now: 'Три числа, потом люди по две кнопки у каждого. Видно двоих с половиной, остальные — прокруткой. Главное, сколько раздать, — мелко, третьим.',
  cut: { y: 60, h: 640 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Он на весь экран «Деньги»: «‹» могли нажать и в «Учёте».',
      items: [{ what: '«Money Tracker» в шапке', n: 3 }, { what: 'Прошлый месяц «‹»', n: 2 }, { what: 'Строка сотрудника', n: 1 }, { what: 'Кнопка «Аванс»', n: 0 }, { what: 'Кнопка «Зарплата»', n: 0 }, { what: '«＋ Сотрудник»', n: 0 }],
    },
    logic: [
      { bad: 'Три числа сверху не сходятся: 15,600 начислено − 8,600 выдано = 7,000, а «К выплате» — 7,500. Про долг с ноября и взятое вперёд здесь ни слова.', fix: 'Одно число — сколько раздать. Или все слагаемые на виду.' },
      { bad: '1-го числа открывается новый месяц: «Выдано 0.00», а «К выплате» — остаток декабря вместе со всем январём, который ещё не отработан. За декабрём идут стрелкой.', fix: 'Открывать месяц, за который ещё должны.' },
      { bad: 'У каждого «Аванс» и «Зарплата» — двенадцать кнопок на шестерых. И у того, кому всё выплачено: там «Зарплата» открывает пустую сумму.', fix: 'Кнопка — только где есть что выдать, и одна.' },
      { bad: '«Без подписи» — только слова: чтобы подписать, идут на страницу человека, в его аванс и там «Подписать».', fix: 'Подпись — одним касанием отсюда.' },
    ],
    less: ['«Начислено» и «Выдано» отдельными плитками.', 'Должность и оклад в каждой строке — есть на странице человека.', 'Полоску под именем: то же говорит сумма справа.', '«＋ Сотрудник» внизу — нового берут редко.'],
  },
  variants: [
    {
      name: 'Одна цифра', kind: 'look', pick: true, fixes: [1, 3],
      what: 'Сверху одно число — сколько раздать. Ниже люди по строке, без кнопок: коснулись — открылась выдача с готовой суммой. Кто рассчитан, свёрнут в одну строку.',
      plus: 'сразу говорит, хватит ли наличных в кассе и сколько не хватает.',
      dom: () => {
        const { all, cash, m, wait, done, row, icon } = V;
        V.body(`<div style="text-align:center;padding:2px 0 8px"><div class="v-dim" style="font-size:15px">Осталось раздать</div><div class="v-big" style="font-size:44px;margin:2px 0 8px">${m(all)}</div>
            <div class="v-row" style="justify-content:center;gap:6px;font-size:15px">${icon.cash}<span>В кассе ${m(cash)}</span>${cash < all ? `<b class="v-warn">не хватит ${m(all - cash)}</b>` : '<b class="v-green">хватит всем</b>'}</div></div>
          <div class="v-list">${wait.map((x) => row(x, { sub: x.unsigned ? `<span class="v-warn">не подписал ${m(x.unsigned)}</span>` : '', right: `<span class="v-num" style="font-size:18px">${m(x.left)}</span>` })).join('')}</div>
          <div class="v-list"><div class="v-line-row"><div class="v-row" style="gap:0">${done.map((x, i) => `<span style="margin-left:${i ? -10 : 0}px;display:flex">${x.av(36)}</span>`).join('')}</div><div class="v-body"><b>Рассчитаны · ${done.length}</b></div><span class="v-dim" style="display:flex">${icon.down}</span></div></div>`);
      },
    },
    {
      name: 'Месяц в заголовке', kind: 'place', fixes: [2, 1], against: '«месяц листается стрелками по краям» (v1.123). Здесь месяц — заголовок списка, стрелок нет.',
      what: 'Отдельного ряда месяца и плиток нет: одна строка «Декабрь ▾ · осталось 7,500», под ней сразу люди. Касание открывает месяцы.',
      plus: 'у каждого месяца написано, закрыт он или сколько ещё должны. 1-го числа сам открыт тот, где должны.',
      cut: { y: 60, h: 470 },
      dom: () => {
        const { all, m, people, row, icon, name } = V;
        V.body(`<div class="v-row v-sp" style="padding:2px 4px 0;min-height:48px" data-v-top><span class="v-row" style="gap:6px;font-size:24px;font-weight:700">${name}<span class="v-dim" style="display:flex">${icon.down}</span></span><span style="font-size:22px" class="v-num v-warn">${m(all)}</span></div>
          <div class="v-list">${people.map((x) => row(x, { sub: x.unsigned ? '<span class="v-warn">аванс без подписи</span>' : x.net < 0 ? `взял вперёд ${m(-x.net)}` : x.left ? `выдано ${m(x.paid)}` : '', right: x.left ? `<button class="v-chip">${V.k(x.left)}</button>` : `<span class="${x.net < 0 ? 'v-vio' : 'v-green'}" style="display:flex;padding-right:12px">${icon.ok}</span>` })).join('')}</div>`, { month: false });
      },
      steps: [{ say: 'Коснулись «Декабрь» — месяцы с остатком', do: async (page) => {
        await page.evaluate(() => {
          const { make, icon, m, keys, pays, word, month, now } = V;
          const top = document.querySelector('[data-v-top]');
          const own = (k) => pays[k].rows.reduce((s, r) => s + (r.month.counted ? Math.max(0, r.month.leftFils) : 0), 0);
          const rows = [...keys].reverse().map((k) => {
            const left = k === now ? null : own(k);
            const say = k === now ? '<span class="v-dim">идёт</span>' : k === month ? `<span class="v-num v-warn">осталось ${m(left)}</span>` : left ? `<span class="v-dim" style="font-size:15px">${m(left)} ушло в ${V.name.toLowerCase()}</span>` : `<span class="v-row v-green" style="gap:5px">${icon.ok}закрыт</span>`;
            return `<div class="v-row v-sp" style="min-height:52px;padding:0 16px;border-top:.5px solid var(--app-hairline)"><b style="font-size:17px">${word(k)}</b>${say}</div>`;
          });
          top.style.position = 'relative';
          top.style.zIndex = 30;
          top.append(make(`<div style="position:absolute;left:0;right:0;top:52px;background:var(--app-card);border-radius:22px;overflow:hidden;box-shadow:0 0 0 .5px var(--app-hairline),0 14px 44px rgba(0,0,0,.20)">${rows.join('').replace('border-top:.5px solid var(--app-hairline)', '')}</div>`));
        });
      } }],
    },
    {
      name: 'День зарплаты', kind: 'act', fixes: [3, 4],
      what: 'Под списком одна кнопка «Раздать». Люди подходят по одному: сумма, подпись — и сразу следующий.',
      plus: 'очередь выдачи. Кто не подписал аванс, подписывает его тут же, вместе с зарплатой.',
      cut: { y: 60, h: 540 },
      dom: () => {
        const { all, people, wait, row, m, icon } = V;
        V.body(`<div class="v-list">${people.map((x) => row(x, { size: 38, sub: x.unsigned ? '<span class="v-warn">аванс без подписи</span>' : '', right: x.left ? `<span class="v-num">${m(x.left)}</span>` : `<span class="v-green" style="display:flex">${icon.ok}</span>` }).replace('class="v-line-row"', 'class="v-line-row" style="min-height:54px;padding:6px 16px"')).join('')}</div>
          <button class="v-btn v-ink" style="flex:0 0 50px">Раздать ${V.k(all)} · ${wait.length} человека</button>`);
      },
      steps: [{ say: 'Первый подписал — дальше следующий', do: async (page) => {
        await page.evaluate(() => {
          const { wait, m, icon, sig } = V;
          const x = wait[0];
          V.body(`<div class="v-row v-sp" style="padding:0 2px"><div class="v-row" style="gap:6px">${wait.map((w, i) => `<span style="opacity:${i ? 0.4 : 1};display:flex">${w.av(i ? 36 : 44)}</span>`).join('')}</div><span class="v-dim" style="font-size:15px">1 из ${wait.length}</span></div>
            <div class="v-card" style="display:flex;flex-direction:column;gap:12px"><div><b style="font-size:22px">${x.name}</b><div class="v-big" style="margin:4px 0 2px">${m(x.left)}</div><div class="v-dim" style="font-size:15px">оклад ${m(x.m.salaryFils)} − аванс ${m(x.paid)}</div></div>
              <div class="v-row" style="gap:8px"><button class="v-chip v-ink">${icon.cash}Наличные</button><button class="v-chip">${icon.card}Перевод</button></div>
              <div class="v-pad">${sig(0, 190, 80)}<span class="v-dim" style="font-size:13px">и за аванс ${m(x.unsigned)} от 09/12</span></div></div>
            <div class="v-row"><button class="v-btn" style="flex:0 0 auto">Позже</button><button class="v-btn v-ink">${icon.ok}Выдать ${V.k(x.left)}</button></div>`, { month: false });
        });
      } }],
    },
    {
      name: 'Провести влево', kind: 'act', fixes: [3],
      what: 'Кнопок в списке нет, поэтому весь состав на одном экране. Провели по строке влево — «Аванс» и «Выдать», как у «Долгов».',
      plus: 'суммы уже на кнопках: аванс — как в прошлый раз, зарплата — весь остаток.',
      cut: { y: 60, h: 470 },
      dom: () => {
        const { all, p, people, row, m } = V;
        const due = people.reduce((s, x) => s + Math.max(0, x.owed), 0);
        V.body(`<div style="padding:0 4px"><div class="v-row v-sp" style="align-items:baseline;margin-bottom:8px"><span><b style="font-size:20px">${m(p.paidFils)}</b> <span class="v-dim">выдано</span></span><span><b style="font-size:20px" class="v-warn">${m(all)}</b> <span class="v-dim">осталось</span></span></div><div class="v-bar" style="height:10px;border-radius:5px"><s style="width:${(p.paidFils / (p.paidFils + all)) * 100}%;border-radius:5px"></s></div></div>
          <div class="v-list">${people.map((x) => row(x, { attr: `data-who="${x.first}"`, sub: x.unsigned ? '<span class="v-warn">аванс без подписи</span>' : x.net < 0 ? 'взял вперёд' : x.left ? '' : 'рассчитан', right: `<span class="v-num ${x.net < 0 ? 'v-vio' : x.left ? '' : 'v-dim'}" style="font-size:17px">${m(Math.abs(x.net))}</span>` })).join('')}</div>`);
      },
      steps: [{ say: 'Провели по строке Imran', do: async (page) => {
        await page.evaluate(() => {
          const x = V.by('Imran');
          const el = document.querySelector('[data-who="Imran"]');
          const last = x.m.rows.filter((r) => r.kind === 'advance').at(-1).amountFils;
          const act = (a, b, css) => `<button style="width:84px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:14px;${css}"><span>${a}</span><b style="font-size:17px" class="v-num">${V.k(b)}</b></button>`;
          const wrap = V.make(`<div style="position:relative;overflow:hidden;border-top:.5px solid var(--app-hairline)"><div style="position:absolute;inset:0 0 0 auto;display:flex">${act('Аванс', last, 'background:var(--app-fill)')}${act('Выдать', x.left, 'background:#1c1c1e;color:#fff')}</div></div>`);
          el.replaceWith(wrap);
          el.style.cssText += 'width:calc(100% - 168px);padding-right:8px';
          el.querySelector('.v-num').remove();
          wrap.append(el);
        });
      } }],
    },
    {
      name: 'Ведомость', kind: 'look', fixes: [1, 4],
      what: 'Таблица, как бумажная ведомость: кому сколько причитается, выдано, осталось и подпись. Каждая строка и итог сходятся на глаз.',
      plus: 'вся ведомость месяца одним листом PDF, с подписями всех. Сейчас листы только по одному человеку.',
      dom: () => {
        const { people, k, icon, sig, name, prev, all } = V;
        const sum = (f) => people.reduce((s, x) => s + f(x), 0);
        const cell = (v, css = '') => `<span class="v-num" style="text-align:right;${css}">${v}</span>`;
        const grid = 'display:grid;grid-template-columns:minmax(0,1fr) 62px 58px 62px 46px;gap:0 6px;align-items:center;padding:0 14px';
        const over = people.find((x) => x.net < 0);
        const old = people.find((x) => x.m.carryFils > 0);
        V.body(`<div class="v-list"><div style="${grid};min-height:40px" class="v-dim"><span style="font-size:13px"></span>${['Должны', 'Выдано', 'Осталось'].map((x) => `<span style="text-align:right;font-size:13px">${x}</span>`).join('')}<span></span></div>
            ${people.map((x, i) => `<div style="${grid};min-height:56px;border-top:.5px solid var(--app-hairline)"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.first}</b>${cell(k(x.owed), 'font-weight:500')}${cell(k(x.paid), 'font-weight:500')}${cell(x.net ? k(x.net) : '0', x.net < 0 ? 'color:var(--mantine-color-violet-7)' : x.net ? '' : 'color:var(--app-label-2);font-weight:400')}<span style="display:flex;justify-content:flex-end">${x.unsigned ? `<button class="v-warn" style="width:44px;height:44px;border-radius:22px;background:var(--mantine-color-orange-light);display:grid;place-items:center">${icon.pen}</button>` : sig(i, 42, 22)}</span></div>`).join('')}
            <div style="${grid};min-height:56px;border-top:1.5px solid var(--app-label-3);font-weight:700"><b>Итого</b>${cell(k(sum((x) => x.owed)))}${cell(k(sum((x) => x.paid)))}${cell(k(sum((x) => x.net)))}<span></span></div></div>
          <div class="v-dim" style="padding:0 14px;font-size:15px;line-height:1.45">Раздать ${k(all)}: ${over.first} уже взял ${k(-over.net)} вперёд.<br>У ${old.first} ${k(old.m.carryFils)} — ещё с ${V.gen[prev]}.</div>
          <button class="v-btn" style="flex:0 0 50px">${icon.pdf}Ведомость · ${name.toLowerCase()}</button>`);
      },
    },
    {
      name: 'Лента выдач', kind: 'look', fixes: [4],
      what: 'Сверху лица и остаток под каждым. Ниже по дням всё, что выдали: кому, когда, сколько — и подпись рядом. Кто не подписал — первым.',
      plus: '«Подписать» прямо в ленте. Коснулись лица — в ленте только его выдачи: видно, когда и сколько брал.',
      dom: () => {
        const { people, m, k, icon, sig } = V;
        const kind = { advance: 'Аванс', salary: 'Зарплата', bonus: 'Бонус', deduction: 'Удержание' };
        const all = people.flatMap((x, i) => x.m.rows.map((r) => ({ ...r, x, i }))).sort((a, b) => b.day.localeCompare(a.day));
        const head = all.find((r) => r.x.unsigned && r.method === 'cash' && !r.signatureMediaId);
        const list = [head, ...all.filter((r) => r !== head)];
        const line = (r) => `<div class="v-line-row">${r.x.av(40)}<div class="v-body"><b>${r.x.first}</b><span class="v-dim">${r.day.slice(8)}/${r.day.slice(5, 7)}${r === head ? '' : ` · ${kind[r.kind]}`}</span></div>${r === head ? `<button class="v-chip v-warn" style="background:var(--mantine-color-orange-light)">${icon.pen}Подписать</button>` : r.signatureMediaId ? sig(r.i, 56, 24) : r.kind === 'deduction' ? '' : '<span class="v-dim">перевод</span>'}<span class="v-num" style="min-width:58px;text-align:right">${k(r.kind === 'deduction' ? -r.amountFils : r.amountFils)}</span></div>`;
        V.body(`<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;padding:0 0 4px">${people.map((x) => `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">${x.av(48)}<span style="font-size:12px" class="v-dim">${x.first}</span><span class="v-num ${x.net < 0 ? 'v-vio' : x.left ? '' : 'v-green'}" style="font-size:15px;height:20px">${x.net ? k(x.net) : icon.ok}</span></div>`).join('')}</div>
          <div class="v-list">${list.map(line).join('')}</div>`);
      },
    },
    {
      name: 'Лица у пальца', kind: 'place', fixes: [3],
      what: 'Люди стоят рядом над нижней панелью, под большим пальцем. Коснулись — там же сумма и «Выдать», лист не открывается.',
      plus: 'аванс нескольким сразу: отметили троих, одна сумма каждому, подписи по очереди.',
      cut: { y: 330, h: 510 },
      dom: () => {
        const { people, all, cash, m, k, screen } = V;
        V.body(`<div class="v-card"><div class="v-dim" style="font-size:15px">Осталось раздать</div><div class="v-big" style="margin:2px 0 12px">${m(all)}</div>${people.filter((x) => x.left || x.net).map((x) => `<div class="v-row v-sp" style="min-height:44px;border-top:.5px solid var(--app-hairline)"><span>${x.name}</span><span class="v-num ${x.net < 0 ? 'v-vio' : ''}">${x.net < 0 ? `вперёд ${m(-x.net)}` : m(x.left)}</span></div>`).join('')}<div class="v-row v-sp" style="min-height:44px;border-top:.5px solid var(--app-hairline);padding-top:4px"><span class="v-dim" style="font-size:15px">В кассе</span><span class="v-num">${m(cash)}</span></div></div>`);
        V.faces = (on = []) => `<div style="display:grid;grid-template-columns:repeat(6,1fr)">${people.map((x) => `<button style="display:flex;flex-direction:column;align-items:center;gap:3px;position:relative;opacity:${on.length && !on.includes(x.first) ? 0.45 : 1}">${x.av(46)}<span style="font-size:12px;font-weight:600">${x.first}</span>${on.includes(x.first) ? `<span style="position:absolute;right:2px;top:-3px;width:20px;height:20px;border-radius:10px;background:#1c1c1e;color:#fff;display:grid;place-items:center;border:2px solid var(--app-card)"><svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="4"><path d="m5 12 5 5L20 7"/></svg></span>` : ''}</button>`).join('')}</div>`;
        V.dock(V.faces());
        V.docked.style.padding = '12px 8px 10px';
      },
      steps: [{ say: 'Отметили троих — аванс каждому', do: async (page) => {
        await page.evaluate(() => {
          const three = ['Bilal', 'Suresh', 'Tariq'];
          V.docked.innerHTML = `<div style="display:flex;flex-direction:column;gap:12px"><div class="v-row v-sp" style="padding:2px 8px 0"><b style="font-size:18px">Аванс за ${V.next.toLowerCase()}</b><span class="v-big" style="font-size:28px">300<i>.00</i></span></div>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:0 4px">${['200', '300', '500', 'Другая'].map((x, i) => `<button class="v-chip ${i === 1 ? 'v-ink' : ''}" style="padding:0">${x}</button>`).join('')}</div>${V.faces(three)}<button class="v-btn v-ink" style="flex:0 0 50px">Выдать троим · 900</button></div>`;
        });
      } }],
    },
    {
      name: 'Та кнопка, что нужна', kind: 'look', fixes: [1, 3, 4],
      what: 'Ближе всех к нынешнему: тот же список, но у человека одна кнопка, а числа сверху сходятся. Кому платить — сверху, рассчитанные — ниже.',
      plus: 'кнопка меняется сама: пока месяц идёт — «Аванс», кончился — «Выдать 2,300», не подписал — «Подписать».',
      dom: () => {
        const { people, wait, done, all, p, m, k, icon } = V;
        const owed = people.reduce((s, x) => s + x.owed, 0);
        const over = people.find((x) => x.net < 0);
        const tile = (a, b, c = '') => `<div style="min-width:0"><div class="v-dim" style="font-size:13px">${a}</div><div class="v-num ${c}" style="font-size:18px">${k(b)}</div></div>`;
        const sign = `<span style="align-self:flex-end;color:var(--app-label-2);font-size:18px">`;
        const line = (x) => `<div class="v-line-row" style="align-items:center;min-height:72px">${x.av(44)}<div class="v-body" style="gap:3px"><b>${x.name}</b><span class="v-dim">${x.net < 0 ? `вперёд ${k(-x.net)} · вычтется потом` : x.left ? `${k(x.paid)} из ${k(x.owed)}` : `выдано ${k(x.paid)}`}</span>${x.left ? `<div class="v-bar" style="margin-top:2px;max-width:130px"><s style="width:${(x.paid / x.owed) * 100}%"></s></div>` : ''}</div>${x.unsigned ? `<button class="v-chip v-warn" style="background:var(--mantine-color-orange-light)">${icon.pen}Подписать</button>` : x.left ? `<button class="v-chip">Выдать ${k(x.left)}</button>` : `<span class="v-green" style="display:flex;padding-right:10px">${icon.ok}</span>`}</div>`;
        V.body(`<div class="v-card" style="display:flex;justify-content:space-between">${tile('Должны', owed)}${sign}−</span>${tile('Выдано', p.paidFils)}${sign}+</span>${tile('Вперёд', -over.net)}${sign}=</span>${tile('Раздать', all, 'v-warn')}</div>
          <div class="v-list">${wait.map(line).join('')}</div><div class="v-head">Рассчитаны<span class="v-dim">${done.length}</span></div><div class="v-list">${done.map(line).join('')}</div>`);
      },
    },
    {
      name: 'Спрашивает сама', kind: 'act', fixes: [2, 4],
      what: 'Вместо списка — вопрос, как «Сошлось?» в кассе, и что мешает закрыть месяц. Все люди — за одной строкой.',
      plus: 'закрытие месяца: раздали, подписали — «Декабрь закрыт», остатки сами ушли в январь.',
      cut: { y: 60, h: 480 },
      dom: () => {
        const { people, wait, all, m, icon, name, next } = V;
        const un = people.find((x) => x.unsigned);
        const over = people.find((x) => x.net < 0);
        V.body(`<div class="v-card" style="padding:20px 18px 16px"><div class="v-dim" style="font-size:15px">${name} закончился</div><div style="font-size:30px;font-weight:700;line-height:1.15;margin:4px 0 16px">Раздать ${m(all)}?</div><div class="v-row"><button class="v-btn v-ink">Раздать · ${wait.length} человека</button></div></div>
          <div class="v-list"><div class="v-line-row">${un.av(40)}<div class="v-body"><b>Нет подписи</b><span class="v-dim">${un.first} · аванс ${V.k(un.unsigned)}</span></div><button class="v-chip">${icon.pen}Подпись</button></div>
            <div class="v-line-row">${over.av(40)}<div class="v-body"><b>${over.first} взял вперёд ${m(-over.net)}</b><span class="v-dim">вычтется в ${V.pre[next]}</span></div><span class="v-green" style="display:flex;padding-right:10px">${icon.ok}</span></div></div>
          <div class="v-list"><div class="v-line-row"><div class="v-row" style="gap:0">${people.map((x, i) => `<span style="margin-left:${i ? -12 : 0}px;display:flex">${x.av(34)}</span>`).join('')}</div><div class="v-body"><b>Все · ${people.length}</b></div><span class="v-dim" style="display:flex">${icon.go}</span></div></div>`, { month: false });
      },
      steps: [{ say: 'Раздали всем, подпись есть', do: async (page) => {
        await page.evaluate(() => {
          const { people, all, p, m, icon, name, next, pays, now } = V;
          const over = people.find((x) => x.net < 0);
          const due = pays[now].dueFils;
          V.body(`<div class="v-card" style="padding:20px 18px"><div class="v-row v-green" style="font-size:22px;font-weight:700">${icon.ok}${name} закрыт</div><div class="v-row v-sp" style="margin-top:12px;font-size:16px"><span class="v-dim" style="font-size:16px">Выдано за месяц</span><span class="v-num">${m(p.paidFils + all)}</span></div><div class="v-row v-sp" style="margin-top:8px;font-size:16px"><span class="v-dim" style="font-size:16px">Подписи</span><span>все на месте</span></div></div>
            <div class="v-card" style="padding:18px"><div class="v-dim" style="font-size:15px">${next} идёт</div><div class="v-row v-sp" style="margin-top:8px"><span>Оклады</span><span class="v-num">${m(due)}</span></div><div class="v-row v-sp" style="margin-top:8px"><span>${over.first} уже взял</span><span class="v-num v-vio">${m(over.net)}</span></div><div class="v-row v-sp" style="margin-top:10px;padding-top:10px;border-top:.5px solid var(--app-hairline)"><b>К концу ${V.gen[next]}</b><span class="v-num" style="font-size:20px">${m(due + over.net)}</span></div><div class="v-row" style="margin-top:16px"><button class="v-btn">Аванс</button></div></div>`, { month: false });
        });
      } }],
    },
    {
      name: 'Месяцы рядом', kind: 'look', fixes: [2], against: '«месяц листается стрелками по краям» (v1.123). Здесь листать нечего.',
      what: 'Люди — строками, месяцы — столбцами: галочка — рассчитан, число — ещё должны. Забытое видно сразу. Самый смелый вариант.',
      plus: 'под именем — сколько каждый получил за год. Клетка открывает выдачу за тот месяц.',
      dom: () => {
        const { people, pays, month, now, word, k, icon, all } = V;
        const keys = V.keys.slice(0, 3);
        const grid = 'display:grid;grid-template-columns:minmax(0,1fr) 52px 60px 68px;gap:0 6px;align-items:center;padding:0 14px';
        const got = (x) => keys.reduce((s, key) => s + (pays[key].rows.find((r) => r.employee.id === x.id)?.month.paidFils ?? 0), 0);
        const own = (x, key) => { const r = pays[key].rows.find((y) => y.employee.id === x.id); return !r || key < (r.employee.since ?? key) ? null : r.month.dueFils - r.month.paidFils; };
        const cell = (x, key) => {
          const v = own(x, key);
          const on = key === month ? 'background:var(--app-fill)' : '';
          const body = key === now ? '<span class="v-dim">·</span>' : v === null ? '<span class="v-dim">—</span>' : v === 0 ? `<span class="v-green" style="display:flex">${icon.ok}</span>` : `<span class="v-num ${v < 0 ? 'v-vio' : 'v-warn'}">${k(v)}</span>`;
          return `<button style="height:48px;border-radius:12px;display:grid;place-items:center;${v && key !== now ? on || 'background:var(--app-fill)' : ''}">${body}</button>`;
        };
        const foot = (key) => people.reduce((s, x) => s + Math.max(0, own(x, key) ?? 0), 0);
        const year = month.slice(0, 4);
        V.body(`<div class="v-row v-sp" style="padding:4px 4px 0;align-items:baseline"><b style="font-size:22px">Осталось раздать</b><span class="v-num v-warn" style="font-size:22px">${k(all)}</span></div>
          <div class="v-list"><div style="${grid};min-height:44px"><span class="v-dim" style="font-size:13px">получил в ${year}</span>${keys.map((key) => `<span style="text-align:center;font-size:14px;font-weight:${key === month ? 700 : 500}">${word(key).slice(0, 3)}</span>`).join('')}</div>
            ${people.map((x) => `<div style="${grid};min-height:64px;border-top:.5px solid var(--app-hairline)"><div class="v-row">${x.av(38)}<div class="v-body"><b>${x.first}</b><span class="v-dim v-num" style="font-weight:400">${k(got(x))}</span></div></div>${keys.map((key) => cell(x, key)).join('')}</div>`).join('')}
            <div style="${grid};min-height:52px;border-top:1.5px solid var(--app-label-3)"><b>Раздать</b>${keys.map((key) => `<span class="v-num" style="text-align:center">${key === now ? '' : foot(key) ? k(foot(key)) : ''}</span>`).join('')}</div></div>`, { month: false });
      },
    },
  ],
};
