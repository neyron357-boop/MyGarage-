/*
 * «10 вариантов» №10 (31/12/2026): чипы и компании под поиском на Доске. Данные — демо приложения и придуманные машины (`seed`), чтобы доска
 * была так же нагружена. Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-10.cjs
 */
/** Twenty-one more cars on the demo's board: a company with six, a person with two, the rest one each — all made up. */
async function seed(page) {
  await page.evaluate(async () => {
    const S = (x) => import(`/src/services/${x}.ts`);
    const [{ db }, { runAt }, C, O, E, M, F, I, P, H] = await Promise.all([import('/src/db/db.ts'), import('/src/domain/dates.ts'), S('customers'), S('orders'), S('estimate'), S('money'), S('flow'), S('inspections'), S('demoPhotos'), import('/src/db/syncHooks.ts')]);
    const at = (h, f) => runAt(new Date(Date.now() - h * 36e5).toISOString(), f);
    const who = (name, phone, companyName) => at(900, () => C.createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: companyName ? 'company' : 'individual', ...(companyName ? { companyName } : {}) }));
    const paints = { white: '#f4f5f7', silver: '#c3c8d0', black: '#22252b', red: '#c0392b', blue: '#2f5fb3' };
    const pics = {};
    let n = 0;
    // One car: whose, what, its paint, how long ago, what it waits for.
    const car = async (c, make, model, paint, h, state) => {
      n += 1;
      const plate = { emirate: ['DXB', 'SHJ', 'AJM'][n % 3], code: n % 3 === 1 ? '2' : 'BHLNPS'[n % 6], number: String(20000 + ((n * 7919) % 70000)) };
      const v = await at(890, () => C.createVehicle(c.id, { plate, make, model, year: 2015 + (n % 9), color: paint }));
      const o = await at(h, () => O.createOrder({ customerId: c.id, vehicleId: v.id, complaint: 'Service', arrivedNow: state !== 'away', ...(state === 'away' ? { bookedFor: new Date(Date.now() + (20 + n) * 36e5).toISOString() } : {}) }));
      if (state !== 'away') {
        const slot = ['front_left', 'front', 'right', 'rear_left'][n % 4];
        const i = await I.getOrCreateInspection(o.id, 'intake');
        await I.addInspectionPhoto(i.id, slot, (pics[paint + slot] ??= await P.demoPhoto(slot, paints[paint])));
      }
      if (state === 'away' || state === 'look') return o;
      const price = state === 'ask' ? 0 : 18000 + n * 1500;
      await at(h * 0.8, () => E.addItem(o.id, { kind: 'labor', block: 'A', titleRu: 'Замена колодок', titleEn: 'Brake pads replacement', unitPriceFils: price }));
      await at(h * 0.8, () => E.addItem(o.id, { kind: 'part', block: 'A', titleRu: 'Колодки', titleEn: 'Brake pads', unitPriceFils: price }));
      if (state === 'quoted' || state === 'work' || state === 'pay') {
        const q = await at(h * 0.7, () => E.sendVersion(o.id, { via: 'whatsapp' }));
        if (state !== 'quoted') await at(h * 0.6, () => E.recordDecisions(q.id, q.items.map((x) => ({ itemId: x.itemId, decision: 'approve' })), 'messenger'));
      }
      if (state === 'pay') await at(h * 0.4, () => M.issueInvoice(o.id));
      return o;
    };
    const oryx = await who('Bilal Aziz', '050 700 1101', 'Oryx Dunes Facility Services LLC');
    const samir = await who('Samir Haddad', '050 700 1102');
    const one = [];
    for (const [i, name] of ['Lina Farouk', 'Victor Almeida', 'Noor Saleh', 'Yusuf Rahman', 'Grace Okoro', 'Pavel Novak', 'Hana Iqbal', 'Marco Bianchi', 'Sara Nasser', 'Deepak Rao', 'Elena Costa', 'Tariq Zaman', 'Jonas Weber'].entries()) one.push(await who(name, `050 700 12${10 + i}`));
    await car(oryx, 'Toyota', 'Hiace', 'white', 60, 'work');
    await car(oryx, 'Nissan', 'Urvan', 'white', 52, 'work');
    await car(oryx, 'Toyota', 'Hilux', 'silver', 44, 'ask');
    await car(oryx, 'Mitsubishi', 'Canter', 'white', 38, 'look');
    await car(oryx, 'Toyota', 'Corolla', 'white', 31, 'work');
    await car(oryx, 'Nissan', 'Sunny', 'silver', 22, 'away');
    await car(one[0], 'Honda', 'Civic', 'black', 70, 'told');
    await car(one[1], 'Suzuki', 'Ertiga', 'silver', 49, 'told');
    await car(one[2], 'Hyundai', 'Accent', 'red', 10, 'look');
    await car(samir, 'Dodge', 'Charger', 'blue', 2, 'look');
    await car(samir, 'Jeep', 'Wrangler', 'black', 18, 'quoted');
    await car(one[3], 'Ford', 'Edge', 'blue', 30, 'quoted');
    await car(one[4], 'Kia', 'Cerato', 'red', 27, 'quoted');
    await car(one[5], 'Mazda', 'CX-5', 'red', 20, 'ask');
    await car(one[6], 'Lexus', 'ES 350', 'white', 6, 'ask');
    await car(one[7], 'Toyota', 'Yaris', 'silver', 90, 'pay');
    await car(one[8], 'Nissan', 'Altima', 'black', 80, 'pay');
    await car(one[9], 'Chevrolet', 'Tahoe', 'black', 26, 'away');
    await car(one[10], 'Honda', 'CR-V', 'blue', 24, 'away');
    await car(one[11], 'Volkswagen', 'Golf', 'red', 15, 'quoted');
    await car(one[12], 'Hyundai', 'Tucson', 'silver', 8, 'told');
  });
}

/** The board's own rows, list by list, taken off the screen: an option moves real rows, it does not draw them. */
async function tools() {
  const screen = document.querySelector('.screen[data-role="top"]');
  const body = screen.querySelector('.screen-body');
  const $ = (s, r = body) => r.querySelector(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const S = (d, n = 20, w = 2) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${d}</svg>`;
  const icon = {
    go: S('<path d="m9 6 6 6-6 6"/>', 18), down: S('<path d="m6 9 6 6 6-6"/>', 18, 2.4), up: S('<path d="m6 15 6-6 6 6"/>', 18, 2.4), x: S('<path d="M18 6 6 18M6 6l12 12"/>', 18, 2.4),
    people: S('<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 3.1a4 4 0 0 1 0 7.8M21 21v-2a4 4 0 0 0-3-3.9"/>', 22),
    send: S('<path d="M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1z"/>', 20), day: S('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>', 20), ok: S('<path d="m5 12 5 5L20 7"/>', 20, 2.4), next: S('<path d="M5 12h14M13 6l6 6-6 6"/>', 20, 2.2),
  };
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html;
    return t.firstElementChild;
  };
  const still = (img, w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    c.getContext('2d').drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
    return c.toDataURL('image/jpeg', 0.88);
  };
  const hours = (s) => {
    const m = /(\d+)\s*(мин|ч|д)/.exec(s) ?? [0, 0, 'ч'];
    return Number(m[1]) * { мин: 1 / 60, ч: 1, д: 24 }[m[2]];
  };
  const take = () =>
    [...body.querySelectorAll('.tab-panel .job-row')].map((r) => {
      const el = r.cloneNode(true);
      const img = r.querySelector('img');
      const pic = img?.naturalWidth ? still(img, 720, 460) : '';
      if (pic) Object.assign(el.querySelector('img'), { loading: 'eager', decoding: 'sync', src: pic });
      const text = (s) => r.querySelector(s)?.textContent.trim() ?? '';
      return { el, pic, name: text('.job-mini-name'), who: text('.job-mini-who'), step: text('.job-mini-step-name').replace(/\s*·\s*$/, ''), time: text('.job-mini-time'), hours: hours(text('.job-mini-time')), late: !!r.querySelector('.job-mini-time[data-late]'), amount: r.querySelector('.job-mini-amount .money')?.outerHTML ?? '', plate: r.querySelector('.plate')?.outerHTML ?? '', pill: r.querySelector('.job-mini-step')?.outerHTML ?? '', soft: r.getAttribute('style') };
    });
  const rows = {};
  const seen = async () => {
    // (a loaded machine is slow with the photos: each row's own is waited for)
    const bare = () => [...body.querySelectorAll('.tab-panel .job-row')].some((r) => !r.querySelector('img')?.naturalWidth);
    for (let i = 0; i < 60 && bare(); i++) await wait(100);
    await wait(350);
  };
  for (const k of ['me', 'client', 'mech', 'away']) {
    $(`[data-quick="${k}"]`).click();
    await wait(250);
    await seen();
    rows[k] = take();
  }
  $('[data-quick="away"]').click();
  $('[data-quick-customer]').click();
  await wait(250);
  await seen();
  rows.company = take();
  $('[data-quick-customer]').click();
  await wait(250);
  await seen();
  const same = (a, b) => a.name === b.name && a.plate === b.plate;
  rows.all = take().map((x) => ['me', 'client', 'mech', 'away'].flatMap((k) => rows[k]).find((y) => y.pic && same(x, y)) ?? x);
  rows.pay = rows.client.filter((x) => /оплат/i.test(x.step));
  rows.answer = rows.client.filter((x) => !/оплат/i.test(x.step));
  const n = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length]));
  n.every = n.me + n.client + n.mech + n.away;
  n.late = rows.me.filter((x) => x.late).length;
  const list = (items) => {
    const d = make('<div class="list mini-list"></div>');
    d.append(...items.map((x) => x.el.cloneNode(true)));
    return d;
  };
  const drawn = (at) => Promise.all([...at.querySelectorAll('.job-row img')].map((x) => x.decode().catch(() => {})));
  const oldest = (items) => [...items].sort((a, b) => b.hours - a.hours);
  const thumbs = (items, max = 3) => `<span class="v-thumbs">${items.slice(0, max).map((x) => `<b style="background-image:url(${x.pic})"></b>`).join('')}</span>`;
  const face = (name, bg, ink, round) => `<span class="v-face" style="background:${bg};color:${ink};border-radius:${round ? 22 : 11}px">${name}</span>`;
  const word = (k, one, few, many) => (k % 10 === 1 && k % 100 !== 11 ? one : k % 10 > 1 && k % 10 < 5 && (k % 100 < 10 || k % 100 > 20) ? few : many);
  window.V = { screen, body, find: $('.board-find'), quick: $('[data-board-quick]'), people: $('[data-board-people]'), panel: $('.tab-panel'), nav: screen.querySelector('.nav-title'), rows, n, list, drawn, oldest, thumbs, icon, make, word, cars: (k) => `${k} ${word(k, 'машина', 'машины', 'машин')}`,
    faces: { oryx: face('OD', '#d9f5f2', '#0b7a70'), samir: face('SH', '#dff5e4', '#1e7b3a', true) } };
  const css = document.createElement('style');
  css.textContent = `.v{font-size:16px;color:var(--mantine-color-text)} .v *{box-sizing:border-box} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:left}
    .v-row{display:flex;align-items:center;gap:10px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:13px} .v-n{color:var(--app-label-2);font-variant-numeric:tabular-nums;font-weight:500} .v-red{color:var(--mantine-color-red-8)}
    .v .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex:none} .v .v-ink{background:var(--app-pill);color:var(--app-pill-text)}
    .v .v-main{height:52px;border-radius:26px;background:var(--app-pill);color:var(--app-pill-text);font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:8px}
    .v .v-chip{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;gap:8px;font-weight:500;font-size:15px;white-space:nowrap;flex:none}
    .v .v-line{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;border-bottom:.5px solid var(--app-hairline);font-weight:500;font-size:17px} .v .v-line:last-child{border-bottom:0} .v .v-line small{display:block;font-size:13px;font-weight:400;color:var(--app-label-2);margin-top:1px} .v .v-line>.v-grow,.v-grow{flex:1;min-width:0}
    .v-cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .v-face{width:44px;height:44px;display:grid;place-items:center;font-weight:700;font-size:15px;flex:none}
    .v-thumbs{display:flex;flex:none;width:88px} .v-thumbs b{width:40px;height:32px;border-radius:8px;background-size:cover;background-position:center;box-shadow:0 0 0 2px var(--app-card)} .v-thumbs b+b{margin-left:-16px}
    .v-pop{background:var(--app-card);border-radius:22px;box-shadow:0 0 0 .5px var(--app-hairline),0 12px 40px rgb(0 0 0 / .18)}
    .v-float{background:var(--app-card);box-shadow:0 0 0 .5px var(--app-hairline),0 8px 24px rgb(0 0 0 / .12)}`;
  document.head.append(css);
  // (the board's white ground is given to a screen that has its chips)
  body.append(make('<i class="board-quick" style="display:none"></i>'));
}

const TOP = { y: 0, h: 430 };

module.exports = {
  n: 10,
  title: 'Чипы и компании под поиском',
  page: 'Доска',
  feel: ['лишнее', 'непонятно', 'громко'],
  route: '/',
  el: '[data-v-area]',
  // Both rows are what he drew round: one frame over them.
  open: async (page) => {
    await page.locator('[data-board-people]').waitFor();
    await page.evaluate(() => {
      const [a, b] = ['quick', 'people'].map((k) => document.querySelector(`[data-board-${k}]`));
      const box = document.createElement('div');
      box.dataset.vArea = '1';
      box.style.cssText = `position:absolute;left:0;right:0;pointer-events:none;top:${a.offsetTop}px;height:${b.offsetTop + b.offsetHeight - a.offsetTop}px`;
      a.parentElement.append(box);
    });
  },
  seed,
  now: 'Два ряда кнопок до первой машины. Оба уходят за край экрана, все одинаково заметны.',
  cut: { y: 0, h: 844 },
  tools,
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день — для выводов мало.',
      items: [
        { what: 'Открыли машину из списка', n: 10 },
        { what: 'Поиск', n: 2 },
        { what: 'Чипы «Все · Мне · Клиент…»', n: 0 },
        { what: 'Компании и клиенты', n: 0 },
      ],
    },
    logic: [
      { bad: '«Все» — это не все. На демо там 25, а по остальным чипам 27: две машины ждут оплаты и в «Все» не входят.', fix: 'Ждущих оплаты показать отдельно, чтобы числа сходились.' },
      { bad: 'Красная «7» у «Мне» читается как «семь просрочено». Просрочены две, красится всё число.', fix: 'Красным — только сколько просрочено.' },
      { bad: '«Клиент» сверху — «ждём от клиента». Ряд под ним — «чьи машины». Рядом и похоже, а смысл разный.', fix: 'Развести: чей ход — в одном месте, люди — в другом.' },
      { bad: '«Очередь» выглядит как список, а открывает отдельное окно.', fix: 'Убрать её из этого ряда.' },
      { bad: 'Из семи чипов целиком видны три. Нажали компанию — её имя стоит в чипе, под ним и в каждой строке.', fix: 'Всё в один экран без прокрутки вбок, имя — один раз.' },
    ],
    less: ['«Очередь» и «Архив» — в меню «≡».', 'Ряд клиентов: их машины и так находит поиск по имени.', 'Строку с именем компании под её же чипом.'],
  },
  variants: [
    {
      name: 'Всё внутри поиска', kind: 'act', fixes: [1, 3, 4, 5], cut: { y: 0, h: 560 }, against: 'вкладки наверх просили вы (v1.15: «Добавить наверху вкладки»). Здесь до них одно касание.',
      what: 'Под поиском пусто, машины начинаются сразу. Коснулись поиска — там все списки и клиенты.',
      plus: 'готовые вопросы одним касанием: кому нужна цена, что просрочено, кто не заплатил.',
      say: 'Как стоит', dom: () => { V.quick.remove(); V.people.remove(); V.find.style.marginBottom = '4px'; },
      steps: [{ say: 'Коснулись поиска, ещё ничего не набрали', do: async (page) => {
        await page.evaluate(() => {
          const { find, panel, rows, n, icon, make, faces, cars } = V;
          panel.style.display = 'none';
          const price = rows.me.filter((x) => x.step.startsWith('Нужна цена')).length;
          const line = (name, k) => `<button class="v-line"><span class="v-grow">${name}</span><span class="v-n">${k}</span></button>`;
          const who = (f, name, k) => `<button class="v-line" style="min-height:60px">${f}<span class="v-grow v-cut">${name}</span><span class="v-n">${k}</span></button>`;
          find.replaceWith(make(`<div class="v"><div class="v-row" style="margin-top:4px">${find.querySelector('.search-bar').outerHTML.replace('class="search-bar"', 'class="search-bar" style="flex:1;min-width:0;width:auto"')}<button style="font-weight:600;height:44px;flex:none">Отмена</button></div>
            <div class="v-row" style="gap:6px;margin:14px 0 6px"><button class="v-chip" style="padding:0 11px;gap:6px">Нужна цена <span class="v-n">${price}</span></button><button class="v-chip" style="padding:0 11px;gap:6px">Просрочено <span class="v-n">${n.late}</span></button><button class="v-chip" style="padding:0 11px;gap:6px">Долг <span class="v-n">${n.pay}</span></button></div>
            ${line('Мои дела', n.me)}${line('Ждём ответа клиента', n.answer)}${line('Ждём оплату', n.pay)}${line('У механиков', n.mech)}${line('Машины ещё нет', n.away)}
            <div class="group-title" style="margin:20px 0 4px">Клиенты</div>${who(faces.oryx, 'Oryx Dunes Facility Services', cars(6))}${who(faces.samir, 'Samir Haddad', cars(2))}</div>`));
        });
      } }],
    },
    {
      name: 'Список в заголовке', kind: 'place', fixes: [1, 3, 4, 5], cut: { y: 0, h: 500 }, against: 'вы просили вкладки наверху (v1.15) и «Все» без ждущих оплаты (v1.19). Здесь вкладки в меню, а «Все» полное.',
      what: 'Вместо слова «Доска» — какой список открыт. Касание открывает меню со всеми списками, оба ряда уходят.',
      plus: 'меню говорит, что именно ждёт: «сказать цену 4, нужна цена 3», а не просто число.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, nav, n, icon, find } = V;
        quick.remove(); people.remove(); find.style.marginBottom = '4px';
        nav.innerHTML = `<span class="v" style="display:inline-flex;align-items:center;gap:7px;font:inherit">Все машины <span class="v-n" style="font-weight:600">${n.every}</span>${icon.down}</span>`;
      },
      steps: [{ say: 'Коснулись заголовка', do: async (page) => {
        await page.evaluate(() => {
          const { screen, rows, n, icon, make, faces, cars } = V;
          const say = (list) => Object.entries(list.reduce((a, x) => { const k = x.step.split(' · ')[0].toLowerCase(); a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, c]) => `${k} ${c}`).join(' · ');
          const line = (name, sub, k, on) => `<button class="v-line" style="min-height:56px"><span class="v-grow">${name}${sub ? `<small class="v-cut">${sub}</small>` : ''}</span><span class="v-n">${k}</span>${on ? icon.ok : ''}</button>`;
          screen.append(make('<div style="position:absolute;inset:0;z-index:30;background:rgb(0 0 0 / .16)"></div>'), make(`<div class="v v-pop" style="position:absolute;z-index:31;left:12px;top:62px;width:330px;padding:4px 16px">
            ${line('Все машины', '', n.every, true)}${line('Мои дела', say(rows.me), n.me)}${line('Ждём клиента', say(rows.client), n.client)}${line('У механиков', say(rows.mech), n.mech)}${line('Машины ещё нет', '', n.away)}
            <button class="v-line" style="min-height:56px">${faces.oryx}<span class="v-grow v-cut">Oryx Dunes Facility…</span><span class="v-n">${n.company}</span></button><button class="v-line" style="min-height:56px">${faces.samir}<span class="v-grow v-cut">Samir Haddad</span><span class="v-n">2</span></button></div>`));
        });
      } }],
    },
    {
      name: 'Четыре без прокрутки', kind: 'look', fixes: [1, 5], cut: { y: 0, h: 430 }, against: 'вы просили не держать ждущих оплаты во «Все» (v1.19). Здесь число полное, а сами они — в конце «Ждём».',
      what: 'Ближе всего к нынешнему, но один ряд и весь на экране. Клиент, механики и оплата сложены в «Ждём». Компании — за значком людей.',
      plus: 'у ждущих оплаты свой список с числом. Сейчас они спрятаны внутри «Клиента».',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, find, n, icon, make, word } = V;
        people.remove();
        find.classList.add('v', 'v-row');
        find.style.marginBottom = '12px';
        find.querySelector('.search-bar').style.cssText = 'flex:1;min-width:0';
        find.append(make(`<button class="v-round">${icon.people}</button>`));
        const seg = (name, k, on) => `<button style="flex:1 1 auto;height:40px;padding:0 9px;border-radius:20px;text-align:center;font-weight:${on ? 600 : 500};font-size:15px;white-space:nowrap;${on ? 'background:var(--app-card);box-shadow:0 1px 4px rgb(0 0 0 / .14)' : ''}">${name} <span class="v-n">${k}</span></button>`;
        window.V.seg = (at) => `<div class="v" style="display:flex;padding:2px;border-radius:22px;background:var(--app-fill);margin-bottom:12px">${seg('Все', n.every, at === 0)}${seg('Мне', n.me, at === 1)}${seg('Ждём', n.client + n.mech, at === 2)}${seg('Нет машины', n.away, at === 3)}</div>`;
        const bar = make(V.seg(0));
        quick.replaceWith(bar);
        V.bar = bar;
      },
      steps: [{ say: 'Коснулись «Ждём» — видно, от кого', do: async (page) => {
        await page.evaluate(() => {
          const { bar, panel, rows, n, list, make } = V;
          const at = make(V.seg(2));
          bar.replaceWith(at);
          at.after(make(`<div class="v v-row" style="gap:0;margin:-4px 0 6px;height:44px;font-size:15px"><b style="font-weight:600;padding-right:16px">Все</b><span style="padding-right:16px">Клиент <span class="v-n">${n.answer}</span></span><span style="padding-right:16px">Механики <span class="v-n">${n.mech}</span></span><span>Оплата <span class="v-n">${n.pay}</span></span></div>`));
          panel.replaceChildren(list([...rows.answer.slice(0, 2), ...rows.mech, ...rows.pay]));
        });
      } }],
    },
    {
      name: 'Компания одной строкой', kind: 'act', fixes: [3, 5], cut: { y: 0, h: 520 },
      what: 'Ряда клиентов нет: шесть машин компании стоят в списке одной строкой. Касание раскрывает их на месте. Списки сверху — тихие слова без кнопок.',
      plus: '«Написать про все»: одно сообщение компании обо всех её машинах. Перед отправкой вы его проверяете.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, panel, rows, n, list, make, icon, faces, thumbs } = V;
        people.remove();
        const word = (name, k, on) => `<button style="height:44px;display:inline-flex;align-items:center;gap:5px;font-size:16px;${on ? 'font-weight:700' : 'color:var(--app-label-2)'}">${name}${k ? ` <span class="v-n" style="font-size:13px">${k}</span>` : ''}</button>`;
        quick.replaceWith(make(`<div class="v v-row v-sp" style="gap:0;margin:-8px 0 4px">${word('Все', '', true)}${word('Мне', n.me)}${word('Клиент', n.client)}${word('Механики', n.mech)}${word('Едут', n.away)}</div>`));
        const ours = new Set(rows.company.map((x) => x.name + x.plate));
        const rest = rows.all.filter((x) => !ours.has(x.name + x.plate));
        const price = rows.company.filter((x) => x.step.startsWith('Нужна цена')).length;
        const head = (open) => `<button class="v v-row" data-v-co style="border:0;background:none;font:inherit;font-size:16px;text-align:left;width:100%;gap:12px;padding:12px 0;border-bottom:${open ? 0 : '.5px solid var(--app-hairline)'}"><span style="width:88px;height:60px;border-radius:12px;overflow:hidden;display:grid;grid-template-columns:1fr 1fr;gap:2px;flex:none">${rows.company.slice(0, 4).map((x) => `<b style="background:var(--app-fill) center/cover url(${x.pic})"></b>`).join('')}</span><span class="v-grow"><b class="v-cut" style="display:block;font-weight:500;font-size:17px">Oryx Dunes Facility Services</b><span class="v-dim" style="font-size:15px">${n.company} машин · <span style="color:var(--mantine-color-grape-8)">нужна цена ${price}</span></span></span>${open ? icon.up : icon.down}</button>`;
        V.head = head;
        V.rest = rest;
        const first = list(rest.slice(0, 1));
        panel.replaceChildren(first, make(head(false)), list(rest.slice(1, 9)));
        return V.drawn(panel);
      },
      steps: [{ say: 'Коснулись компании — её машины под ней', do: async (page) => {
        await page.evaluate(() => {
          const { panel, rows, list, make, icon, n } = V;
          panel.querySelector('[data-v-co]').replaceWith(make(V.head(true)));
          const inside = make(`<div style="margin:0;padding:0 0 0 14px;border-left:2px solid var(--app-hairline)"></div>`);
          inside.append(make(`<div class="v" style="padding:0 0 8px"><button class="v-chip" style="width:100%;justify-content:center;font-weight:600">${icon.send} Написать про все ${n.company}</button></div>`), list(rows.company));
          inside.querySelectorAll('.job-mini-who').forEach((x) => x.remove());
          panel.querySelector('[data-v-co]').after(inside);
        });
      } }],
    },
    {
      name: 'Одна полоса', kind: 'look', fixes: [1, 2, 3, 4, 5], against: 'клиентов отдельным рядом просили вы (№34). Здесь их машины находит поиск.',
      what: 'Вместо кнопок — полоса: длиннее кусок, больше машин. Чёрное — ваше, красное — просроченное. Касание куска оставляет его машины.',
      plus: 'строка под полосой: сколько машин пришло к вам за последние сутки.',
      dom: () => {
        const { quick, people, rows, n, make } = V;
        people.remove();
        const part = (name, k, bg, extra = '') => `<button style="flex:${k} 1 0;min-width:52px"><span style="display:flex;height:14px;border-radius:7px;overflow:hidden;background:${bg}">${extra}</span><span style="display:block;margin-top:7px;font-size:13px;color:var(--app-label-2);white-space:nowrap">${name}</span><b style="font-size:17px;font-weight:600;font-variant-numeric:tabular-nums">${k}</b></button>`;
        const fresh = rows.me.filter((x) => x.hours < 24).length;
        quick.replaceWith(make(`<div class="v" style="margin:0 0 10px"><div style="display:flex;gap:4px">${part('Мне', n.me, 'var(--app-pill)', `<i style="flex:0 0 ${(n.late / n.me) * 100}%;background:var(--mantine-color-red-7)"></i>`)}${part('Ответ', n.answer, '#8e8e93')}${part('Оплата', n.pay, '#8e8e93')}${part('Механики', n.mech, '#b9b9be')}${part('Едут', n.away, '#dcdce0')}</div>
          <div style="margin-top:8px;font-size:15px"><b class="v-red" style="font-weight:600">Просрочено ${n.late}</b><span class="v-n"> · за сутки пришло к вам ${fresh}</span></div></div>`));
      },
    },
    {
      name: 'Под большим пальцем', kind: 'place', fixes: [1, 3, 5], cut: { y: 420, h: 424 }, against: 'вы просили вкладки наверху (v1.15) и «Все» без ждущих оплаты (v1.19). Здесь вкладки внизу, а «Все» полное.',
      what: 'Списки стоят внизу, над панелью: достаёт большой палец. Сверху остаётся один поиск, и за край ничего не уходит.',
      plus: 'листаете — капсула сжимается и считает: «Мне · 6 из 7». Видно, сколько машин ещё осталось.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, find, screen, n, make, icon } = V;
        quick.remove(); people.remove(); find.style.marginBottom = '4px';
        const seg = (name, k, on) => `<button style="flex:1 1 auto;height:44px;padding:0 8px;border-radius:22px;text-align:center;font-size:15px;font-weight:${on ? 600 : 500};white-space:nowrap;${on ? 'background:var(--app-pill);color:var(--app-pill-text)' : ''}">${name} <span style="opacity:.6">${k}</span></button>`;
        V.dock = make(`<div class="v v-float" style="position:absolute;z-index:19;left:21px;right:21px;bottom:92px;display:flex;align-items:center;padding:4px;border-radius:26px">${seg('Все', n.every, true)}${seg('Мне', n.me)}${seg('Ждём', n.client + n.mech)}${seg('Едут', n.away)}<button class="v-round" style="background:none">${icon.people}</button></div>`);
        screen.append(V.dock);
      },
      steps: [{ say: 'Выбрали «Мне» и листаете', do: async (page) => {
        await page.evaluate(async () => {
          const { panel, rows, n, list, make, dock, icon, screen } = V;
          panel.replaceChildren(list(rows.me), make('<div style="height:180px"></div>'));
          screen.querySelector('.screen-scroll').scrollTo(0, 40);
          await new Promise((r) => setTimeout(r, 300));
          dock.replaceWith(make(`<div class="v v-float v-ink" style="position:absolute;z-index:19;left:50%;transform:translateX(-50%);bottom:92px;height:44px;padding:0 6px 0 20px;border-radius:22px;display:flex;align-items:center;gap:8px;font-weight:600;background:var(--app-pill);color:var(--app-pill-text)">Мне · 6 из ${n.me}<span style="width:36px;height:36px;display:grid;place-items:center">${icon.x}</span></div>`));
        });
      } }],
    },
    {
      name: 'По одной машине', kind: 'act', fixes: [1, 2, 3, 4, 5], cut: { y: 0, h: 600 }, against: 'вкладки и ряд клиентов просили вы (v1.15, №34). Здесь списки — в «≡», клиенты — в поиске.',
      what: 'Самый смелый. Вместо чипов — одна фраза о ваших делах и кнопка «По одной». Она ведёт от машины к машине.',
      plus: 'разбор дел: первой — та, что ждёт дольше всех, с её следующим шагом. Сделали или отложили — сразу следующая.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, n, make, icon, word } = V;
        people.remove();
        quick.replaceWith(make(`<div class="v v-row v-sp" style="margin:0 0 12px;min-height:56px"><div><b style="display:block;font-size:20px;line-height:1.25;letter-spacing:-.02em">Вас ${word(n.me, 'ждёт', 'ждут', 'ждут')} ${n.me} из ${n.every}</b><span class="v-red" style="font-size:15px">Просрочено ${n.late}</span></div><button class="v-main" style="flex:none;padding:0 16px 0 20px">По одной ${icon.next}</button></div>`));
      },
      steps: [{ say: 'Нажали «По одной»', do: async (page) => {
        await page.evaluate(() => {
          const { body, find, panel, rows, oldest, n, make, icon } = V;
          const q = oldest(rows.me);
          const x = q[0];
          for (const e of [...body.children]) if (e !== body.firstElementChild) e.style.display = 'none';
          body.append(make(`<div class="v" style="padding-top:4px"><div class="v-row v-sp" style="height:44px"><b style="font-size:17px">1 из ${n.me}</b><button class="v-round">${icon.x}</button></div>
            <div style="display:flex;gap:4px;margin:8px 0 16px">${q.map((_, i) => `<i style="flex:1;height:4px;border-radius:2px;background:${i ? 'var(--app-fill)' : 'var(--app-pill)'}"></i>`).join('')}</div>
            <div style="height:188px;border-radius:22px;background:center/cover url(${x.pic})"></div>
            <div class="v-row v-sp" style="margin-top:14px;font-size:20px;font-weight:600"><span>${x.name}</span>${x.amount}</div>
            <div class="v-row" style="margin:8px 0 10px">${x.plate}<span class="v-dim" style="font-size:15px">${x.who}</span></div><div style="${x.soft}">${x.pill}</div>
            <div class="v-row" style="margin-top:20px"><button class="v-chip" style="height:52px;border-radius:26px;padding:0 24px;font-weight:600">Потом</button><button class="v-main">${icon.send} Сказать цену</button></div>
            <div class="v-row" style="margin-top:18px;padding-top:12px;border-top:.5px solid var(--app-hairline)"><span class="v-thumbs" style="width:auto"><b style="background-image:url(${q[1].pic})"></b></span><span class="v-dim v-cut" style="font-size:15px">Дальше: ${q[1].name} · ${q[1].time}</span></div></div>`));
        });
      } }],
    },
    {
      name: 'Разделы прямо в списке', kind: 'place', fixes: [1, 2, 3, 4, 5], against: 'вкладки наверху просили вы (v1.15). Здесь их нет, свежие сверху — в каждом разделе.',
      what: 'Чипов нет. Сам список поделён: сначала ваши дела, под ними свёрнутые строки остальных. Коснулись строки — она раскрылась.',
      plus: 'свёрнутый раздел говорит, сколько ждёт самая старая машина в нём. Открывать, чтобы проверить, не нужно.',
      dom: () => {
        const { quick, people, find, panel, rows, n, list, make, icon, thumbs, oldest } = V;
        quick.remove(); people.remove(); find.style.marginBottom = '10px';
        const fold = (name, items, sub) => `<button class="v-line" style="min-height:60px">${sub ? `<span style="width:88px;height:32px;border-radius:8px;background:var(--app-fill);color:var(--app-label-2);display:grid;place-items:center;flex:none">${icon.day}</span>` : thumbs(items)}<span class="v-grow">${name}<small>${sub ?? `дольше всех ${oldest(items)[0].time}`}</small></span><span class="v-n">${items.length}</span>${icon.down}</button>`;
        const mine = make('<div></div>');
        mine.append(make(`<div class="v v-row v-sp" style="height:32px"><b style="font-size:17px;letter-spacing:-.02em">Мои дела <span class="v-n">${n.me}</span></b><span class="v-red" style="font-size:15px;font-weight:500">Просрочено ${n.late}</span></div>`), list(rows.me.slice(0, 3)),
          make(`<div class="v">${`<button class="v-line" style="min-height:48px;justify-content:center;font-size:15px;color:var(--app-label-2)">Ещё ${n.me - 3}</button>`}${fold('Ждём ответа', rows.answer)}${fold('Ждём оплату', rows.pay)}${fold('У механиков', rows.mech)}${fold('Машины ещё нет', rows.away, `ближайшая ${rows.away[0].time}`)}</div>`));
        panel.replaceChildren(mine);
        return V.drawn(panel);
      },
    },
    {
      name: 'Одна кнопка «Мне»', kind: 'place', pick: true, fixes: [2, 3, 4, 5], cut: { y: 0, h: 430 }, against: 'вкладки и ряд клиентов просили вы (v1.15, №34). Здесь списки — в «≡», машины компании — по её имени в поиске.',
      what: 'Остаётся поиск и рядом «Мне». Нажали — только ваши машины, ещё раз — снова все. Остальные списки — в «≡».',
      plus: '«Мне» ставит первой ту, что ждёт дольше всех, и красным говорит, сколько просрочено, а не сколько всего.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, find, n, make } = V;
        quick.remove(); people.remove();
        find.classList.add('v', 'v-row');
        find.style.cssText += 'gap:8px;margin-bottom:6px';
        find.querySelector('.search-bar').style.cssText = 'flex:1;min-width:0';
        V.btn = (on) => `<button class="v-chip" style="padding:0 14px 0 16px;font-weight:600;${on ? 'background:var(--app-pill);color:var(--app-pill-text)' : ''}">Мне ${on ? n.me : `<span class="v-n">${n.me}</span>`}</button>`;
        find.append(make(V.btn(false)));
      },
      steps: [{ say: 'Нажали «Мне» — первой самая старая', do: async (page) => {
        await page.evaluate(() => {
          const { find, panel, rows, n, list, oldest, make } = V;
          find.lastElementChild.replaceWith(make(V.btn(true)));
          panel.replaceChildren(make(`<div class="v v-red" style="font-size:15px;font-weight:500;padding:6px 0 0">Просрочено ${n.late}</div>`), list(oldest(rows.me)));
        });
      } }],
    },
    {
      name: 'Листать вбок', kind: 'act', fixes: [3, 4, 5], cut: { y: 0, h: 430 }, against: 'сейчас свайп вбок по доске ведёт в «Деньги» (v0.81). Здесь он листает списки, «Деньги» — на панели.',
      what: 'Одно крупное слово — какой список открыт, рядом бледно — следующий. Ведёте пальцем вбок: Все, Мне, Клиент, Механики.',
      plus: 'последняя страница — «Компании»: у каждой её машины с фото, и под каждой — чего она ждёт. Такого экрана сейчас нет.',
      say: 'Как стоит',
      dom: () => {
        const { quick, people, n, make } = V;
        people.remove();
        V.pivot = (names, at) => `<div class="v" style="display:flex;align-items:baseline;gap:18px;margin:-2px -16px 8px 0;height:44px;overflow:hidden;white-space:nowrap;line-height:44px">${names.map(([name, k], i) => `<span style="font-size:22px;font-weight:700;letter-spacing:-.02em;${i === at ? '' : 'color:var(--app-label-3)'}">${name}${k ? ` <span class="v-n" style="font-size:16px;${i === at ? '' : 'color:inherit'}">${k}</span>` : ''}</span>`).join('')}</div>`;
        V.bar = make(V.pivot([['Все', n.every - n.pay], ['Мне', n.me], ['Клиент', n.client], ['Механики', n.mech]], 0));
        quick.replaceWith(V.bar);
      },
      steps: [{ say: 'Долистали до последней', do: async (page) => {
        await page.evaluate(() => {
          const { bar, panel, rows, n, make, icon, faces, cars } = V;
          bar.replaceWith(make(V.pivot([['Компании', 0], ['Все', n.every - n.pay], ['Мне', n.me]], 0)));
          const samir = [...rows.client, ...rows.mech].filter((x) => x.who === 'Samir Haddad');
          const firm = (f, name, items) => `<div style="padding:10px 0 14px;border-bottom:.5px solid var(--app-hairline)"><button class="v-row" style="width:100%;gap:12px;min-height:52px">${f}<span class="v-grow"><b class="v-cut" style="display:block;font-weight:500;font-size:17px">${name}</b><span class="v-n" style="font-size:15px">${cars(items.length)}</span></span>${icon.go}</button>
            <div style="display:flex;gap:10px;margin:8px -16px 0 0;overflow:hidden">${items.map((x) => `<span style="width:92px;flex:none"><b style="display:block;height:62px;border-radius:12px;background:center/cover url(${x.pic})"></b><span style="display:block;font-size:13px;margin-top:5px;white-space:nowrap;${x.step.startsWith('Нужна цена') ? 'font-weight:600;color:var(--mantine-color-grape-8)' : 'color:var(--app-label-2)'}">${x.step.split(' · ')[0]}</span></span>`).join('')}</div></div>`;
          panel.replaceChildren(make(`<div class="v">${firm(faces.oryx, 'Oryx Dunes Facility Services', rows.company)}${firm(faces.samir, 'Samir Haddad', samir)}</div>`));
        });
      } }],
    },
  ],
};
