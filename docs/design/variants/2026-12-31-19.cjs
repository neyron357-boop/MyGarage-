/*
 * №19 — заказ, низ списка позиций: последние строки, скидка, «Смета отправлена», «Не отправлены», «Закупка» и четыре плитки.
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2026-12-31-19.cjs   Заказ, клиент, магазины и суммы — придуманные.
 */
let job = '';

/** A made-up job in the same state: the quote out for five days, a line added after it, two parts waiting for the owner's word. */
async function seed(page) {
  job = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, updateItem, sendVersion } = await import('/src/services/estimate.ts');
    const { setDiscount } = await import('/src/services/discount.ts');
    const { agreeByClient, askOwner } = await import('/src/services/buyOk.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const at = (h, f) => runAt(new Date(Date.now() - h * 3600e3).toISOString(), f);
    await db.suppliers.bulkPut([
      { id: 'v-a', name: 'Al Noor Auto Parts', phone: '+971501110001' },
      { id: 'v-b', name: 'Falcon Brakes', phone: '+971501110002' },
    ]);
    const o = await at(24 * 6, () => checkIn({ plate: { emirate: 'DXB', code: 'S', number: '41207' }, make: 'Mazda', model: 'CX-5', year: 2019, name: 'Karim Nasser', phone: '050 700 1122', docLanguage: 'en', complaint: 'Brake noise, service', arrivedNow: true }));
    const id = o.id;
    const ids = {};
    const line = async (key, titleEn, kind, sell, cost, qty = 1, supplierId = 'v-a') => {
      const i = await addItem(id, { kind, block: 'A', titleEn, qty, unitPriceFils: sell * 100 });
      if (cost) await updateItem(i.id, { costPriceFils: cost * 100, supplierId });
      ids[key] = i.id;
    };
    await at(24 * 5 + 1, async () => {
      await line('pads', 'FRONT BRAKE PADS', 'part', 260, 180, 1, 'v-b');
      await line('disc', 'FRONT BRAKE DISC', 'part', 210, 150, 2, 'v-b');
      await line('oil', 'ENGINE OIL 5W-30', 'part', 140, 95);
      await line('filter', 'OIL FILTER', 'part', 45, 25);
      await line('cabin', 'CABIN FILTER', 'part', 70, 40);
      await line('belt', 'DRIVE BELT', 'part', 120, 75);
      await line('labour', 'LABOUR CHARGE', 'labor', 350);
      await setDiscount(id, { grossFils: 5000 });
    });
    await at(24 * 5, () => sendVersion(id, { via: 'whatsapp' }));
    await at(26, async () => {
      await agreeByClient(id, [ids.pads, ids.disc], { by: 'spoken' });
      await askOwner(id, [{ itemId: ids.pads, costFils: 18000, supplierId: 'v-b' }, { itemId: ids.disc, costFils: 15000, supplierId: 'v-b' }], 'card', { share: true });
    });
    await at(20, () => line('plug', 'SPARK PLUG SET', 'part', 190, 0));
    await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Khalid' }, on: false });
    return id;
  });
}

async function open(page) {
  await page.locator('.screen[data-role="top"] [data-buy-state-row]').waitFor();
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    const scr = document.querySelector('.screen[data-role="top"]');
    const box = scr.querySelector('.screen-scroll');
    const panel = scr.querySelector('.job-panel');
    const row = (t) => [...panel.querySelectorAll('.job-lines .list-row')].find((r) => r.textContent.includes(t));
    // (the stretch he drew round: the last lines, the states, the tiles)
    const from = row('LABOUR CHARGE');
    box.scrollTo(0, box.scrollTop + from.getBoundingClientRect().top - 112);
    const a = from.getBoundingClientRect();
    const b = panel.querySelector('.add-extras').getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    panel.style.position = 'relative';
    const mark = document.createElement('div');
    mark.id = 'pick-19';
    mark.style.cssText = `position:absolute;pointer-events:none;left:0;right:0;top:${a.top - p.top}px;height:${b.bottom - a.top}px`;
    panel.append(mark);
  });
}

/** What every option is made of: the app's own rows, card and icons; the sums — of the job itself. */
async function tools() {
  const scr = document.querySelector('.screen[data-role="top"]');
  const box = scr.querySelector('.screen-scroll');
  const panel = scr.querySelector('.job-panel');
  const list = panel.querySelector('.job-lines');
  const all = [...list.querySelectorAll('.list-row')];
  const row = (t) => all.find((r) => r.textContent.includes(t));
  const lines = { pads: row('BRAKE PADS'), disc: row('FRONT BRAKE DISC'), oil: row('ENGINE OIL'), filter: row('OIL FILTER'), cabin: row('CABIN FILTER'), belt: row('DRIVE BELT'), labour: all.find((r) => r.querySelector('[data-line]')?.textContent.startsWith('LABOUR')), plug: row('SPARK PLUG') };
  const wrap = (el) => { let x = el; while (x.parentElement !== list && x.parentElement) x = x.parentElement; return x; };
  const disc = wrap(list.querySelector('[data-line="discount"]'));
  const sent = wrap(list.querySelector('[data-quote-state="sent"]'));
  const unsent = wrap(list.querySelector('[data-quote-state="new-unsent"]'));
  const buy = wrap(list.querySelector('[data-buy-state-row]'));
  const tiles = panel.querySelector('.add-extras');
  const sums = panel.querySelector('.job-sums-box');
  const svg = (el, size) => { const s = el.querySelector('svg').cloneNode(true); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('stroke', 'currentColor'); s.removeAttribute('style'); s.removeAttribute('color'); return s.outerHTML; };
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const [tOff, tAsk, tBuy, tOwner] = tiles.children;
  const icon = {
    off: svg(tOff, 20), truck: svg(tAsk, 20), cart: svg(tBuy, 20), owner: svg(tOwner, 20), wait: svg(sent, 18), send: svg(unsent, 19),
    user: S('<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>'),
    ok: S('<path d="m5 12 5 5L20 7"/>', 18), go: S('<path d="m9 6 6 6-6 6"/>', 18), down: S('<path d="m6 9 6 6 6-6"/>', 18), up: S('<path d="m6 15 6-6 6 6"/>', 18),
    call: S('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', 19), plus: S('<path d="M12 5v14M5 12h14"/>', 19), minus: S('<path d="M5 12h14"/>', 20), x: S('<path d="M18 6 6 18M6 6l12 12"/>', 19),
  };
  const m = (n) => { const [a, b] = Math.abs(n).toFixed(2).split('.'); return `${n < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`; };
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  // The foot of the block stands over the bar: what changed is on the screen whole.
  const low = (el, y = 752) => { box.scrollTo(0, 99999); box.scrollTop += el.getBoundingClientRect().bottom - y; };
  const high = (el, y = 116) => { box.scrollTop += el.getBoundingClientRect().top - y; };
  const drop = (...els) => els.forEach((e) => { e.style.display = 'none'; });
  const hush = (...els) => els.forEach((r) => { const k = r.querySelector('.line-mark'); if (k) k.style.display = 'none'; });
  const total = (html) => sums.querySelector('.job-sums-total').insertAdjacentHTML('afterbegin', html);
  // The one main button is in the option's own card: the bar's goes grey.
  const quiet = () => { for (const b of scr.querySelectorAll('button')) if (/^Согласен/.test(b.textContent.trim())) { b.style.transition = 'none'; b.style.background = '#e5e5ea'; b.style.color = '#1c1c1e'; } };
  window.V = { quiet, scr, box, panel, list, lines, disc, sent, unsent, buy, tiles, tOff, tAsk, tBuy, tOwner, sums, icon, m, make, low, high, drop, hush, total };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v i,.job-sums-total i{font-style:normal;font-size:.76em;color:var(--app-label-2)}
    .v button{border:0;font:inherit;color:inherit;background:none;padding:0;cursor:pointer} .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);overflow:hidden;margin-top:12px}
    .v-r{position:relative;display:flex;align-items:center;gap:12px;min-height:64px;padding:8px 14px 8px 16px} .v-r + .v-r::before{content:'';position:absolute;left:64px;right:0;top:0;height:.5px;background:var(--app-hairline)}
    .v-ic{width:36px;height:36px;border-radius:9px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0;color:var(--app-label-2)} .v-b{flex:1;min-width:0} .v-t{font-weight:600} .v-s{font-size:13px;color:var(--app-label-2);margin-top:1px}
    .v-o{color:#b25e00} .v-g{color:#1e7b3a} .v-p{color:#8b3dba}
    .v .v-pill{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;gap:7px;justify-content:center} 
    .v .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0} .v .v-ink{background:#1c1c1e;color:#fff}
    .v-sum{display:flex;justify-content:space-between;align-items:baseline;gap:8px;min-height:28px;font-size:15px;color:var(--app-label-2)} .v-sum b{font-weight:600;color:var(--mantine-color-text)} .v-sum b.v-g{color:#1e7b3a}
    .v-line{height:.5px;background:var(--app-hairline)}
    .v-tnum,.v-sum b,.v-t{font-variant-numeric:tabular-nums}`;
  document.head.append(css);
}

module.exports = {
  n: 19,
  title: 'Низ списка позиций',
  page: 'Заказ · вкладка «Заказ»',
  get route() { return `/orders/${job || 'new'}`; },
  el: '#pick-19',
  seed,
  open,
  tools,
  now: 'Между последней позицией и «Итого» стоят скидка, три строки состояний и четыре плитки.',
  cut: { y: 104, h: 660 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, один день: для выводов мало.',
      items: [
        { what: 'Строка позиции', n: 3 },
        { what: 'Каждая из 4 плиток', n: 1 },
        { what: '«Напомнить», «Отправить»', n: 0 },
        { what: 'Строка «Закупка»', n: 0 },
      ],
    },
    logic: [
      { bad: '«Напомнить» и «Отправить» пишут одному клиенту. Напоминание просит «да» на старую сумму 1,425.25, а на экране уже 1,624.75.', fix: 'Одно сообщение с новой строкой и новой суммой.' },
      { bad: 'Плитка «Заказать» и строка «Закупка» открывают один и тот же лист. Плитка «Скидка» и строка скидки — тоже.', fix: 'Одно дело — одно место.' },
      { bad: 'В заказе скидка 50.00, а лист скидки открывает 0.00: строки, которые ждут клиента, он не видит. Поставили 50.00 снова — в заказе стало −100.00.', fix: 'Считать скидку от всего заказа.' },
      { bad: '«Владельцу» — про цены, «Закупка · ждём владельца» — про покупку. А показали ли ему цены, не видно нигде.', fix: 'Владелец в одном месте и с ответом.' },
      { bad: 'Состояния выглядят как ещё три позиции и отодвигают «Итого» вниз.', fix: 'Отделить состояния от позиций.' },
    ],
    less: ['Плитку «Скидка», когда скидка уже стоит строкой.', 'Плитку «Заказать», пока закупка ждёт владельца.', 'Часы у каждой строки: это уже сказала «Смета отправлена».'],
  },
  variants: [
    {
      name: 'По людям', kind: 'place', fixes: [1, 2, 4, 5],
      what: 'Под позициями одна карточка, и в ней те, кого ждём: клиент, владелец, магазин. У каждого одно действие. Скидка ушла в «Итого», плиток нет.',
      plus: 'касание имени открывает весь разговор с человеком по этому заказу: что ушло, когда и что он ответил.',
      cut: { y: 262, h: 480 },
      dom: () => {
        const { list, disc, sent, unsent, buy, tiles, icon, make, m, drop, total, high } = V;
        drop(disc, sent, unsent, buy, tiles);
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        const r = (id, ic, name, sub, btn, ink) => `<div class="v-r" data-v="${id}"><span class="v-ic">${ic}</span><div class="v-b"><div class="v-t">${name}</div><div class="v-s">${sub}</div></div><button class="v-pill ${ink ? 'v-ink' : ''}">${btn}</button></div>`;
        list.after(make(`<div class="v v-card" id="v1">${r('c', icon.user, 'Клиент', '<span class="v-o">ждём 5 д</span> · новое 1', 'Отправить')}${r('o', icon.owner, 'Владелец', '<span class="v-o">ждём 1 д</span> · закупка', 'Ответил')}${r('s', icon.truck, 'Магазины', 'нет цены: 1', 'Спросить')}</div>`));
        high(document.querySelector('#v1'), 318);
      },
      steps: [{ say: 'Коснулись «Клиент»: весь разговор с ним', do: async (page) => {
        await page.evaluate(() => {
          const { make, m, high } = V;
          const l = (d, t, s) => `<div style="display:flex;gap:10px;min-height:30px;align-items:center;font-size:15px"><span class="v-s" style="width:42px;margin:0">${d}</span><span style="flex:1">${t}</span><b style="font-weight:600">${s}</b></div>`;
          document.querySelector('[data-v="c"]').after(make(`<div style="padding:2px 16px 12px 64px">${l('26/12', 'Смета ушла', m(1425.25))}${l('30/12', 'Согласен: тормоза', m(714))}${l('31/12', '<span class="v-p">Не отправлено</span>', m(199.5))}</div>`));
          high(document.querySelector('#v1'), 318);
        });
      } }],
    },
    {
      name: 'Всё в «Итого»', kind: 'place', fixes: [2, 5],
      what: 'Список кончается последней позицией. Состояния и скидка стоят в «Итого» деньгами: сколько согласовано, сколько ждёт, что ещё не отправлено.',
      plus: 'касание «Ждёт клиента» подсвечивает эти строки в списке, и видно, за что он ещё не сказал «да».',
      dom: () => {
        const { disc, sent, unsent, buy, tiles, tOff, icon, m, drop, sums, low, tBuy } = V;
        drop(disc, sent, unsent, buy, tOff);
        tiles.style.gridTemplateColumns = 'repeat(3, 1fr)';
        tBuy.querySelector('.add-extra-word').innerHTML = 'Закупка<br><span style="color:#b25e00;font-weight:500">у владельца</span>';
        const box = sums.querySelector('.job-sums-total');
        const l = (name, sum, act) => `<div class="v-sum" style="min-height:44px;align-items:center"><span style="flex:1">${name}</span>${act ?? ''}<b style="min-width:78px;text-align:right">${sum}</b></div>`;
        box.insertAdjacentHTML('afterbegin', `<div class="v" style="margin:-4px 0 8px">${l(`<span class="v-g">Согласовано</span>`, m(714))}<div class="v-line"></div>${l('<span class="v-o">Ждёт клиента · 5 д</span>', m(761.25))}<div class="v-line"></div>${l('<span class="v-p">Не отправлено</span>', m(199.5), `<button class="v-round" style="color:#8b3dba">${icon.send}</button>`)}<div class="v-line"></div>${l('Скидка', `<span class="v-g">${m(-50)}</span>`)}<div class="v-line"></div></div>`);
        low(sums);
      },
    },
    {
      name: 'Одно сообщение', kind: 'act', fixes: [1],
      what: 'Вместо «Напомнить» и «Отправить» одна строка и одна кнопка. Перед отправкой видно, что именно получит клиент.',
      against: '«смета — всегда весь заказ» (v1.51). PDF таким и остаётся, разница стоит только в сообщении.',
      plus: 'клиенту пишется разница: что добавилось и какой была сумма. Искать новое во всей смете ему не нужно.',
      cut: { y: 268, h: 494 },
      dom: () => {
        const { list, sent, unsent, buy, icon, make, drop, low, sums, tiles } = V;
        drop(sent, unsent);
        const c = make(`<div class="v v-card" id="v3"><div class="v-r"><span class="v-ic v-o">${icon.wait}</span><div class="v-b"><div class="v-t">Клиент думает 5 д</div><div class="v-s">новая строка: 1</div></div><button class="v-pill">Написать</button></div></div>`);
        list.after(c);
        tiles.style.marginTop = '12px';
        low(sums);
      },
      steps: [{ say: 'Коснулись «Написать»', do: async (page) => {
        await page.evaluate(() => {
          const { icon, m, make, low, sums } = V;
          document.querySelector('#v3').replaceWith(make(`<div class="v v-card" id="v3" style="padding:14px 16px 16px"><div style="display:flex;justify-content:space-between;align-items:center"><span class="v-t">Клиенту</span><button class="v-round" style="margin:-4px -4px -4px 0">${icon.x}</button></div>
            <div class="v-sum" style="margin-top:4px"><span>Было</span><b style="font-weight:400;color:var(--app-label-2)">${m(1425.25)}</b></div><div class="v-sum"><span class="v-p">＋ SPARK PLUG SET</span><b>${m(199.5)}</b></div>
            <div class="v-line" style="margin:6px 0"></div><div class="v-sum"><span style="color:var(--mantine-color-text);font-weight:600">Стало</span><b style="font-size:20px">${m(1624.75)}</b></div>
            <button class="v-pill v-ink" style="width:100%;height:50px;border-radius:25px;margin-top:10px;font-size:16px">Проверить и отправить</button></div>`));
          low(sums);
        });
      } }],
    },
    {
      name: 'Кнопки у пальца', kind: 'place', fixes: [2, 5],
      what: 'Плитки ушли из списка вниз, к большому пальцу. Они на месте, где бы вы ни листали. Закупка стала кнопкой со своим состоянием.',
      plus: 'отметили строки, и кнопки работают только с ними: скидка, цены, заказ. Сейчас отмеченным можно только сменить магазин, группу, убрать.',
      cut: { y: 400, h: 440 },
      dom: () => {
        const { scr, buy, tiles, icon, make, drop, low, sums } = V;
        drop(buy, tiles);
        sums.style.marginBottom = '64px';
        scr.append(make(`<div class="v" id="v4" style="position:absolute;z-index:30;left:0;right:0;bottom:84px;padding:8px 0 10px;background:var(--app-canvas);border-top:.5px solid var(--app-hairline)"><div style="display:flex;gap:6px;padding:0 16px"><button class="v-pill" style="padding:0 10px;gap:5px;flex:1">${icon.cart}<span>Закупка <span class="v-o">1 д</span></span></button><button class="v-pill" style="padding:0 10px;gap:5px">${icon.truck}Цены</button><button class="v-pill" style="padding:0 10px;gap:5px">${icon.owner}Владелец</button></div></div>`));
        low(sums, 696);
      },
      steps: [{ say: 'Отметили две строки: кнопки только для них', do: async (page) => {
        await page.evaluate(() => {
          const { lines, icon, list, high } = V;
          for (const [k, r] of Object.entries(lines)) {
            const on = k === 'cabin' || k === 'belt';
            const mark = r.querySelector('.line-mark');
            mark.innerHTML = on ? `<span style="width:20px;height:20px;border-radius:10px;background:#1c1c1e;color:#fff;display:grid;place-items:center">${icon.ok.replace(/18/g, '13')}</span>` : '<span style="width:20px;height:20px;border-radius:10px;border:1.5px solid var(--app-label-3)"></span>';
            r.style.background = on ? 'var(--app-press)' : '';
          }
          const d = document.querySelector('#v4');
          d.innerHTML = `<div style="display:flex;align-items:center;gap:8px;padding:0 16px"><button class="v-round">${icon.x}</button><div style="flex:1"><div class="v-t">2 строки</div><div class="v-s">199.50</div></div><button class="v-round">${icon.off}</button><button class="v-round">${icon.truck}</button><button class="v-round">${icon.cart}</button></div>`;
          high(lines.oil, 410);
        });
      } }],
    },
    {
      name: 'Одна строка', kind: 'look', fixes: [2, 4, 5],
      against: 'плитки «Заказать» и «Поставщики» под позициями появились по вашим замечаниям (v0.82, v1.108). Здесь они уходят в «…» наверху, а отметки у строк пропадают.',
      what: 'Убрано почти всё. Под позициями одна строка: кого ждём и сколько дней. Скидка в «Итого».',
      plus: 'клиент молчит несколько дней, и строка сама предлагает позвонить. Звонок запишется в историю заказа.',
      dom: () => {
        const { list, disc, sent, unsent, buy, tiles, icon, make, m, drop, total, low, sums, hush, lines } = V;
        drop(disc, sent, unsent, buy, tiles);
        hush(...Object.values(lines));
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        list.after(make(`<div class="v" style="display:flex;align-items:center;gap:12px;padding:14px 4px 2px 16px"><div class="v-b"><div class="v-t v-o">Клиент молчит 5 дней</div><div class="v-s">новое: 1 · владелец 1 д</div></div><button class="v-pill">${icon.call}Позвонить</button></div>`));
        low(sums);
      },
    },
    {
      name: 'Следующий шаг', kind: 'act', fixes: [1, 2, 4], against: 'плитки под позициями вы просили сами (v1.108).',
      what: 'Самый смелый. Вместо строк и плиток одна карточка: что сделать сейчас. Сделали — на её месте следующее. Главная кнопка теперь в ней.',
      plus: 'приложение само держит очередь «клиент, владелец, магазин» и не даёт забыть шаг.',
      cut: { y: 338, h: 498 },
      dom: () => {
        const { list, disc, sent, unsent, buy, tiles, icon, make, m, drop, total, low, sums } = V;
        drop(disc, sent, unsent, buy, tiles);
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        V.quiet();
        list.after(make(`<div class="v v-card" id="v6" style="padding:14px 16px 16px"><div style="display:flex;justify-content:space-between"><span class="v-s">Сейчас</span><span class="v-s">1 из 3</span></div>
          <div style="font-size:19px;font-weight:700;margin-top:2px">Клиенту: новая строка</div><div class="v-s" style="font-size:15px">SPARK PLUG SET · 199.50</div>
          <div style="display:flex;gap:8px;margin-top:12px"><button class="v-pill v-ink" style="flex:1;height:50px;border-radius:25px;font-size:16px">${icon.send}Отправить</button><button class="v-pill" style="height:50px;border-radius:25px">Потом</button></div>
          <div class="v-line" style="margin:14px 0 8px"></div><div class="v-s" style="font-size:14px">Дальше: владелец, закупка тормозов</div></div>`));
        low(sums);
      },
      steps: [{ say: 'Отправили: карточка показала следующее дело', do: async (page) => {
        await page.evaluate(() => {
          const { icon, make, low, sums } = V;
          document.querySelector('#v6').replaceWith(make(`<div class="v v-card" id="v6" style="padding:14px 16px 16px"><div style="display:flex;justify-content:space-between"><span class="v-s"><span class="v-g">✓ Клиенту ушло</span></span><span class="v-s">2 из 3</span></div>
          <div style="font-size:19px;font-weight:700;margin-top:2px">Владелец думает 1 день</div><div class="v-s" style="font-size:15px">Закупка тормозов, оплата картой</div>
          <div style="display:flex;gap:8px;margin-top:12px"><button class="v-pill v-ink" style="flex:1;height:50px;border-radius:25px;font-size:16px">${icon.ok}Подтвердил</button><button class="v-pill" style="height:50px;border-radius:25px">Напомнить</button></div>
          <div class="v-line" style="margin:14px 0 8px"></div><div class="v-s" style="font-size:14px">Дальше: магазин, цена на SPARK PLUG SET</div></div>`));
          low(sums);
        });
      } }],
    },
    {
      name: 'По частям', kind: 'look', pick: true, fixes: [1, 2, 5], against: 'отметок у строк (v1.52) здесь нет.',
      what: 'Состояние стало заголовком над своими строками, с суммой и одним действием. Пока есть новое, «Напомнить» нет: новая смета сама напомнит.',
      plus: 'отметили ответ клиента, и строки сами переезжают в «Согласовано». Согласовано всё — заголовков нет.',
      dom: () => {
        const { list, lines, tiles, make, m, total, high, icon } = V;
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        const part = (name, cls, sub, btn, rows) => {
          const x = make(`<div class="v"><div style="display:flex;align-items:center;gap:12px;padding:4px 2px 3px 16px;min-height:50px"><div class="v-b"><div class="v-t ${cls}">${name}</div><div class="v-s">${sub}</div></div>${btn ? `<button class="v-pill" style="background:#e5e5ea">${btn}</button>` : ''}</div><div class="list job-lines"></div></div>`);
          for (const r of rows) { const c = r.cloneNode(true); c.querySelector('.line-mark')?.remove(); x.lastElementChild.append(c); }
          x.querySelector('.list-row .body').classList.add('v-first');
          if (rows.length === 1) x.querySelector('.sort-grip').style.marginLeft = '0';
          return x;
        };
        list.before(part('Согласовано', 'v-g', '2 строки · 714.00', 'Закупка', [lines.pads, lines.disc]), part('Ждёт клиента', 'v-o', '5 строк · 761.25 · 5 д', '', [lines.oil, lines.filter, lines.cabin, lines.belt, lines.labour]), part('Новое', 'v-p', '1 строка · 199.50', 'Отправить', [lines.plug]));
        list.style.cssText = 'height:0;overflow:hidden';
        tiles.replaceWith(make(`<div class="v" style="display:flex;gap:8px;margin-top:12px"><button class="v-pill" style="flex:1;background:var(--app-card)">${icon.truck}Поставщики</button><button class="v-pill" style="flex:1;background:var(--app-card)">${icon.owner}Владельцу</button></div>`));
        high(list.parentElement.querySelector('.v'), 109);
      },
      css: '.job-lines .v-first::before{display:none!important} .job-lines .subtitle, .job-lines [data-line] ~ * { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }',
    },
    {
      name: 'Скидка в «Итого»', kind: 'act', fixes: [2, 3],
      what: 'Скидку меняют прямо в «Итого»: коснулись суммы, и она стала полем. Счёт идёт от всего заказа, лист не открывается. Строка и плитка скидки не нужны.',
      plus: '«−» и «＋» двигают итог по 5 дирхам. Под суммой — сколько вы скидывали этому клиенту в прошлый раз.',
      cut: { y: 400, h: 368 },
      dom: () => {
        const { disc, tOff, tiles, drop, total, m, low, sums } = V;
        drop(disc, tOff);
        tiles.style.gridTemplateColumns = 'repeat(3, 1fr)';
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        low(sums);
      },
      steps: [{ say: 'Коснулись «Итого» и убрали до 1,600', do: async (page) => {
        await page.evaluate(() => {
          const { sums, icon, m, low } = V;
          sums.querySelector('.job-sums').innerHTML = `<div class="v" style="padding:14px 16px 16px"><div class="v-sum"><span>Без скидки</span><b>${m(1674.75)}</b></div><div class="v-sum"><span>Скидка 4.5 %</span><b class="v-g">${m(-74.75)}</b></div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin:12px 0"><button class="v-round" style="width:52px;height:52px;border-radius:26px">${icon.minus}</button><div style="text-align:center"><div style="font-size:32px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums">${m(1600)}</div><div class="v-s">с VAT 76.19</div></div><button class="v-round" style="width:52px;height:52px;border-radius:26px">${icon.plus}</button></div>
            <div class="v-line"></div><div class="v-sum" style="min-height:40px;align-items:center"><span>В прошлый раз</span><span>3.5 % · <b>${m(-60)}</b></span></div>
            <div style="display:flex;gap:8px;margin-top:4px"><button class="v-pill">Отмена</button><button class="v-pill v-ink" style="flex:1">${icon.ok}Поставить</button></div></div>`;
          low(sums);
        });
      } }],
    },
    {
      name: 'Путь денег', kind: 'look', fixes: [2, 4, 5], against: 'закупку без касания вы просили не показывать (v1.126).',
      what: 'Вместо трёх строк одна дорожка по вашему правилу: клиент, владелец, магазин. На каждом шаге сумма и чьего слова ждём.',
      plus: 'видно, где застряли деньги: 960.75 ждут клиента, 504.00 ждут владельца, у магазина пусто. Касание шага — его действие.',
      dom: () => {
        const { list, disc, sent, unsent, buy, tiles, icon, make, m, drop, total, low, sums } = V;
        drop(disc, sent, unsent, buy, tiles);
        total(`<div class="v v-sum" style="margin-bottom:4px"><span>Скидка</span><b class="v-g">${m(-50)}</b></div>`);
        const stop = (ic, name, sum, sub, state) => `<button style="flex:1;min-width:0;text-align:center;position:relative"><span style="position:relative;z-index:1;width:44px;height:44px;border-radius:22px;margin:0 auto 8px;display:grid;place-items:center;${state === 'wait' ? 'background:#ffefd9;color:#b25e00' : 'background:#ededf0;color:#8e8e93'}">${ic}</span><span style="display:block;font-size:15px;font-weight:600">${name}</span><span style="display:block;font-size:17px;font-weight:700;margin-top:3px;${state === 'idle' ? 'color:var(--app-label-2);font-weight:500' : ''}">${sum}</span><span style="display:block;font-size:13px;margin-top:2px;color:${state === 'wait' ? '#b25e00' : 'var(--app-label-2)'}">${sub}</span></button>`;
        list.after(make(`<div class="v v-card" style="padding:18px 8px 16px"><div style="position:relative;display:flex"><span style="position:absolute;left:16.6%;right:16.6%;top:21px;height:2px;background:var(--app-hairline)"></span>${stop(icon.user, 'Клиент', m(960.75), 'ждём 5 д', 'wait')}${stop(icon.owner, 'Владелец', m(504), 'ждём 1 д', 'wait')}${stop(icon.cart, 'Магазин', '—', 'не заказано', 'idle')}</div>
          <div style="display:flex;gap:8px;margin:16px 8px 0"><button class="v-pill" style="flex:1">${icon.send}Новую строку клиенту</button><button class="v-round" aria-label="Цены">${icon.truck}</button></div></div>`));
        low(sums);
      },
    },
    {
      name: 'Плитки говорят', kind: 'look', fixes: [1, 2, 4],
      what: 'Ближе всего к нынешнему. Плитки остались, но крупнее, и каждая сама говорит, что с её делом. Строки состояний больше не нужны.',
      plus: '«Владельцу» помнит, когда ему показали цены и ответил ли он. Сейчас этого не видно нигде.',
      dom: () => {
        const { sent, unsent, buy, tiles, icon, make, drop, low, sums } = V;
        drop(sent, unsent, buy);
        const t = (ic, name, sub, cls) => `<button style="text-align:left;background:var(--app-card);border-radius:18px;padding:12px 14px;min-height:92px;display:flex;flex-direction:column;justify-content:space-between"><span style="display:flex;justify-content:space-between;color:var(--app-label-2)">${ic}<span style="color:var(--app-label-3)">${icon.go}</span></span><span><span class="v-t" style="display:block">${name}</span><span class="v-s ${cls ?? ''}" style="display:block">${sub}</span></span></button>`;
        tiles.replaceWith(make(`<div class="v" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">${t(icon.send, 'Клиенту', 'ждём 5 д · новое 1', 'v-o')}${t(icon.cart, 'Закупка', 'у владельца 1 д', 'v-o')}${t(icon.truck, 'Поставщики', 'нет цены: 1')}${t(icon.owner, 'Владельцу', 'цены не показаны')}</div>`));
        low(sums);
      },
    },
  ],
};
