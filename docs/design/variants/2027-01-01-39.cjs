/*
 * «10 вариантов» №39 (01/01/2027): лист «Запчасть» — вся карточка строки детали. `seed` берёт и №40 — та же придуманная машина, те же магазины.
 * Данные — только демо.
 */
const base = require('./2026-12-31-22.cjs');

async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const ago = (d, fn) => runAt(addDays(nowIso(), -d), fn);
    const who = {};
    for (const [k, name, phone] of [
      ['creek', 'Creek Spares', '+971500000301'],
      ['union', 'Union Parts', '+971500000302'],
      ['falcon', 'Falcon Used Parts', '+971500000303'],
      ['marina', 'Marina Auto', '+971500000304'],
    ]) who[k] = (await ago(90, () => saveSupplier({ name, phone, makes: ['Nissan'], parts: 'Spare parts' }))).id;
    const c = await createCustomer({ name: 'Samir Haddad', phone: '+971500000201', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const cars = [];
    for (const [model, year, code, number] of [['X-Trail', 2019, 'T', '20417'], ['X-Trail', 2017, 'H', '61150'], ['Qashqai', 2018, 'M', '33806']])
      cars.push(await createVehicle(c.id, { plate: { emirate: 'DXB', code, number }, make: 'Nissan', model, year }));
    // the same part bought before, for other cars
    for (const [d, car, cost, price, sup] of [[38, 1, 24000, 31500, 'creek'], [74, 2, 23000, 30000, 'creek'], [121, 1, 28000, 36500, 'marina']])
      await ago(d, async () => {
        const o = await createOrder({ customerId: c.id, vehicleId: cars[car].id, complaint: 'Battery light', arrivedNow: true });
        const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: price, costPriceFils: cost, supplierId: who[sup] });
        await db.items.update(i.id, { approvalState: 'approved', procurementStatus: 'installed', done: true });
      });
    const job = await ago(1, () => createOrder({ customerId: c.id, vehicleId: cars[0].id, complaint: 'Battery light on, squeal', arrivedNow: true }));
    const line = await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: 27500, costPriceFils: 25000 });
    await addItem(job.id, { kind: 'part', block: 'A', titleEn: 'DRIVE BELT', qty: 1, unitPriceFils: 9500, costPriceFils: 7000, supplierId: who.creek });
    await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', qty: 1, unitPriceFils: 20000 });
    const day = nowIso().slice(0, 10);
    const ask = (k, n, time, text) => ({ id: `ask-${k}`, supplierId: who[k], phone: `97150000030${n}`, at: `${day}T05:10:00.000Z`, items: [line.id], text: 'ALTERNATOR · NISSAN X-TRAIL 2019', via: 'server', replies: [{ id: `false_97150000030${n}@c.us_M${n}`, at: `${day}T${time}:00.000Z`, text, lines: 1 }] });
    await db.orders.update(job.id, { asks: [ask('creek', 1, '05:24', '250 aftermarket, ready'), ask('union', 2, '05:41', '310 korea'), ask('falcon', 3, '06:02', 'used 180')] });
    await db.items.update(line.id, {
      supplierId: who.creek,
      detail: 'AFTERMARKET · WARRANTY 6 MONTHS',
      offers: [
        { id: 'o1', kind: 'aftermarket', costFils: 25000, supplierId: who.creek, msg: 'false_971500000301@c.us_M1', ai: true, note: 'ready in shop' },
        { id: 'o2', kind: 'aftermarket', costFils: 31000, supplierId: who.union, msg: 'false_971500000302@c.us_M2', unsure: true, brand: 'KOREA' },
        { id: 'o3', kind: 'used', costFils: 18000, supplierId: who.falcon, msg: 'false_971500000303@c.us_M3', note: '1 hour order' },
      ],
      costBy: { offer: 'o1', fils: 25000, price: 27500, at: `${day}T05:24:00.000Z` },
    });
    localStorage.setItem('v.job', job.id);
    localStorage.setItem('v.line', line.id);
  });
}

async function open(page) {
  await base.open(page);
  await page.waitForTimeout(900);
  await page.locator('.screen[data-role="top"] .job-lines [data-line]').first().click();
  await page.locator('.line-sheet .sheet-footer').waitFor();
}


/** Over №23's pieces (V: ic, m, make, fill, row, title, lean): the shops of this part, its picture, a toast. */
const tools = `${require('./2026-12-31-23.cjs').tools};
  (() => {
    const { ic, m, make } = V;
    // the shops' words of the demo; «client», «left» — with VAT, by the app's own markup
    const shops = [
      { k: 'creek', name: 'Creek', kind: 'копия', when: 'есть на месте', buy: 250, buyVat: 262.5, net: 275, client: 288.75, left: 26.25 },
      { k: 'falcon', name: 'Falcon Used', kind: 'б/у', when: 'через час', buy: 180, buyVat: 189, net: 215, client: 225.75, left: 36.75 },
      { k: 'union', name: 'Union', kind: 'копия, Korea', when: '', buy: 310, buyVat: 325.5, net: 340, client: 357, left: 31.5 },
    ];
    const art = '<g fill="none" stroke-linecap="round"><path d="M-62 22l-26 20M58 30l30 14" stroke="#7d848e" stroke-width="16"/><circle cx="-88" cy="43" r="11" fill="#7d848e" stroke="none"/><circle cx="88" cy="45" r="11" fill="#7d848e" stroke="none"/><circle r="66" fill="#a9afb8" stroke="none"/><circle r="66" stroke="#878e98" stroke-width="5"/><circle r="52" stroke="#5b616b" stroke-width="15" stroke-dasharray="17 10.200"/><circle r="36" fill="#c6cad0" stroke="none"/><circle r="27" fill="#4b5059" stroke="none"/><circle r="27" stroke="#30343b" stroke-width="2.500"/><circle r="20" stroke="#737a85" stroke-width="2"/><circle r="10" fill="#d9dce0" stroke="none"/><circle r="4.500" fill="#5b616b" stroke="none"/></g>';
    const part = (w = 100, h = 100, k = 0.52) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid slice"><rect width="' + w + '" height="' + h + '" fill="#e7e8ec"/><ellipse cx="' + w / 2 + '" cy="' + (h / 2 + 76 * k) + '" rx="' + 78 * k + '" ry="' + 9 * k + '" fill="#d3d5da"/><g transform="translate(' + w / 2 + ' ' + h / 2 + ') scale(' + k + ')">' + art + '</g></svg>');
    const shop = (s, on, sub) => '<button class="v-shop' + (on ? ' on' : '') + '"><b>' + (on ? ic('ok', 16) : '') + s.name + '</b><span>' + (sub || m(s.buy) + ' · ' + s.kind) + '</span></button>';
    const head = (sub, extra = '') => '<div class="v-card"><div class="v-g" style="padding:12px 16px 12px 12px;gap:12px"><img class="v-photo" style="width:52px;height:52px;border-radius:12px" src="' + part() + '"><div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:600">ALTERNATOR</div><div class="v-dim" style="font-size:14px">' + sub + '</div></div>' + extra + '</div></div>';
    const cell = (a, b) => '<div style="flex:1"><div class="v-dim">' + a + '</div><div style="font-size:18px;font-weight:600;margin-top:3px">' + b + '</div></div>';
    const band = (cells) => '<div class="v-g" style="margin:0 8px 8px;padding:12px 10px;border-radius:14px;background:color-mix(in srgb,var(--app-fill) 55%,transparent)">' + cells.map((c) => cell(c[0], c[1])).join('') + '</div>';
    const field = (v, w = 128, on) => { const [a, b] = v.toFixed(2).split('.'); return '<span class="v-field" style="width:' + w + 'px;justify-content:flex-end;font-variant-numeric:tabular-nums' + (on ? ';box-shadow:inset 0 0 0 1.500px #1c1c1e' : '') + '">' + a + '<i>.' + b + '</i>' + (on ? '<b class="v-caret"></b>' : '') + '</span>'; };
    const plus = (n, big) => '<span class="v-green"' + (big ? ' style="font-size:' + big + 'px;font-weight:700"' : '') + '>+' + m(n) + '</span>';
    const toast = (text, act = 'Отменить') => { document.querySelector('.v-toast')?.remove(); document.body.append(make('<div class="v v-toast"><span>' + text + '</span><b>' + act + '</b></div>')); };
    Object.assign(V, { shops, by: Object.fromEntries(shops.map((s) => [s.k, s])), part, shop, head, band, field, plus, toast });
    const css = document.createElement('style');
    css.textContent = \`.v .v-shop{min-height:60px;padding:8px 14px;border-radius:18px;background:var(--app-card);display:grid;gap:2px;justify-items:start;align-content:center;text-align:left;flex-shrink:0;white-space:nowrap} .v-shop b{font-size:16px;font-weight:600;display:flex;align-items:center;gap:5px} .v-shop span{font-size:14px;color:var(--app-label-2)} .v .v-shop.on{background:#1c1c1e;color:#fff} .v .v-shop.on span,.v .v-shop.on i{color:rgba(255,255,255,.75)}
      .v-strip{display:flex;gap:8px;margin:0 -16px;padding:0 16px;overflow:hidden} .v-toast{position:fixed;left:16px;right:16px;bottom:34px;z-index:99999;display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:8px 18px;border-radius:26px;background:#1c1c1e;color:#fff;font-size:15px;box-shadow:0 6px 20px rgba(0,0,0,.28)} .v-toast b{font-weight:600;white-space:nowrap}
      .v .v-main i{color:rgba(255,255,255,.7)} .v-h{font-size:13px;font-weight:600;color:var(--app-label-2);padding:4px 4px 0}\`;
    document.head.append(css);
  })()`;

module.exports = {
  n: 39,
  title: 'Лист «Запчасть»',
  page: 'Заказ · карточка детали',
  route: '/',
  seed,
  open,
  tools,
  el: '.line-sheet',
  now: 'Название, номер, описание, четыре чипа, три поля, три итога, VAT, скидка, магазины, деталь клиента, четыре плитки. Чтобы взять другую цену, надо уйти на другой экран.',
  cut: { y: 52, h: 792 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня: для выводов мало. Он идёт по экрану заказа, сам лист отдельно не считался.',
      items: [
        { what: 'Строка позиции (открывает лист)', n: 6 },
        { what: '«Изменить», на всех экранах', n: 3 },
        { what: '«Изменить цену»', n: 1 },
        { what: '«Проверьте цены»', n: 1 },
        { what: '«Фото детали» в строке', n: 0 },
      ],
    },
    logic: [
      { bad: 'Сменили магазин чипом, а закупка осталась от прежнего. Creek просил 250, Union 310: стоит Union и 250.', fix: 'Имя и цена магазина меняются вместе.' },
      { bad: 'Взяли предложение «Б/у», а в описании осталось AFTERMARKET. Это уйдёт клиенту в смету.', fix: 'Вид детали приходит вместе с ценой.' },
      { bad: 'Цена клиенту равна закупке: прибыль 0.00 стоит обычной цифрой, без предупреждения. Наценки 20 · 30 · 40 % есть только в «+ Цена».', fix: 'Сказать, что прибыли нет, и дать наценку тут же.' },
      { bad: 'Вид и гарантия написаны и словами, и чипами. Слово VAT на листе шесть раз.', fix: 'Каждое один раз.' },
      { bad: '«Предложения» показывают только число. Взять другую цену: открыть, кружок, закрыть, сохранить.', fix: 'Цены магазинов прямо здесь, одно касание.' },
    ],
    less: ['Плитку «В архив»: строку уже можно провести вправо.', '«Деталь клиента», VAT и скидку — в «Ещё».', '«Каталоги» — к номеру детали.'],
  },
  variants: [
    {
      name: 'Как карточка услуги', kind: 'place', pick: true, fixes: [1, 2, 4, 5], against: '«не возвращать подписи слева от полей цен» (v1.44). Но для услуги вы сами выбрали такой порядок.',
      what: 'Тот же порядок, что вы выбрали для услуги: что, у кого, деньги, «Ещё». Магазины сразу с ценами, лупа — любой другой.',
      plus: 'касание магазина меняет всё вместе: закупку, цену клиенту и вид детали в описании.',
      say: 'Открыли лист', cut: { y: 292, h: 470 },
      dom: () => {
        const { title, fill, row, head, shop, shops, band, field, plus, m, ic } = V;
        title('Запчасть');
        V.show = (k) => {
          const s = V.by[k];
          fill(`${head(k === 'falcon' ? 'USED' : 'AFTERMARKET · 6 MONTHS')}
            <div class="v-strip"><button class="v-round" aria-label="Другой магазин" style="width:52px;height:60px;border-radius:18px;background:var(--app-card)">${ic('find', 20)}</button>${shops.map((x) => shop(x, x === s)).join('')}</div>
            <div class="v-card">${row('Закупка', field(s.buy), 'style="min-height:60px"')}${row('Цена клиенту', field(s.net), 'style="min-height:60px"')}${band([['Платим с VAT', m(s.buyVat)], ['Клиенту с VAT', m(s.client)], ['Останется', plus(s.left)]])}</div>
            <div class="v-card">${row('Ещё', `<span class="v-dim" style="font-size:15px">номер, 1 шт., скидка</span>${ic('down', 18)}`)}</div>`);
        };
        V.show('creek');
      },
      steps: [{ say: 'Коснулись Falcon Used: сменилось всё сразу', do: (page) => page.evaluate(() => { V.show('falcon'); }) }],
    },
    {
      name: 'Две цифры', kind: 'look', fixes: [3, 4], against: '«всю карточку в пределах одного экрана смартфона» (v1.44). Здесь на виду две суммы, остальное в «Ещё».',
      what: 'Убрано почти всё. Осталось, за сколько берём и за сколько отдаём.',
      plus: 'кнопка сама говорит итог. Если прибыли нет, она об этом скажет, пока не поздно.',
      say: 'Всё в порядке', cut: { y: 444, h: 400 },
      dom: () => {
        const { title, lean, fill, ic, m } = V;
        title('ALTERNATOR'); lean(false);
        V.two = (buy, sell, foot, bad) => {
          const box = (a, n, b, dark) => `<button style="flex:1;border-radius:24px;padding:16px;text-align:left;display:grid;gap:6px;${dark ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-card)'}"><span style="font-size:15px;opacity:.8">${a}</span><span style="font-size:30px;font-weight:700;line-height:1.1">${m(n)}</span><span class="v-g" style="font-size:14px;gap:4px;opacity:.8">${b}</span></button>`;
          fill(`<div class="v-g" style="align-items:stretch;gap:10px;padding-top:6px">${box('Берём с VAT', buy, `Creek ${ic('down', 15)}`)}${box('Клиенту с VAT', sell, 'за 1 шт.', true)}</div><button class="v-g" style="height:44px;justify-content:center;color:var(--app-label-2);font-size:15px;width:100%">Ещё ${ic('down', 16)}</button>`, { foot });
          for (const i of V.stack.querySelectorAll('button[style*="1c1c1e"] i')) i.style.color = 'rgba(255,255,255,.7)';
          if (bad) V.stack.querySelector('.v-main').style.background = 'var(--mantine-color-orange-7)';
        };
        V.two(262.5, 288.75, `<span>Сохранить · +${m(26.25)}</span>`);
      },
      steps: [{ say: 'Клиенту поставили столько же, сколько закупка', do: (page) => page.evaluate(() => { V.two(262.5, 262.5, 'Прибыли нет · сохранить', true); }) }],
    },
    {
      name: 'Заказ не прячется', kind: 'place', fixes: [1, 5],
      what: 'Лист вдвое ниже, над ним виден сам заказ. Открытая строка подсвечена. Касание другой строки сразу открывает её.',
      plus: 'заказ живой: цена и вид в строке над листом меняются, пока выбираете магазин, ещё до «Сохранить».',
      css: '.mantine-Modal-overlay{display:none!important} .line-sheet{box-shadow:0 -6px 30px rgba(0,0,0,.18)!important;border:0}',
      dom: async () => {
        const { lean, title, fill, shops, shop, field, m, ic, screen, rows } = V;
        title('ALTERNATOR'); lean(true);
        const s = V.by.falcon;
        fill(`<div class="v-strip">${shops.map((x) => shop(x, x === s)).join('')}</div>
          <div class="v-card"><div class="v-g" style="padding:12px 16px;gap:14px"><label style="flex:1;display:grid;gap:5px"><span class="v-dim">Закупка</span>${field(180, 146)}</label><label style="flex:1;display:grid;gap:5px"><span class="v-dim">Цена клиенту</span>${field(215, 146)}</label></div></div>
          <div class="v-g v-sp" style="padding:0 6px"><span style="font-size:15px">Весь заказ</span><span class="v-g" style="font-size:16px;gap:8px"><span class="v-dim" style="font-size:15px">${m(598.5)}</span>${ic('go', 15)}<b style="font-size:19px">${m(535.5)}</b></span></div>`);
        const box = screen.querySelector('.screen-scroll');
        await new Promise((r) => setTimeout(r, 200));
        box.scrollTop += rows[0].getBoundingClientRect().top - 150;
        rows[0].style.background = 'var(--app-fill)';
        const w = document.createTreeWalker(rows[0], NodeFilter.SHOW_TEXT);
        for (let n; (n = w.nextNode()); ) { if (/288|AFTERMARKET|Creek/.test(n.data)) n.data = n.data.replace('288', '225').replace('AFTERMARKET · WARRANTY 6 MONTHS', 'USED').replace('Creek', 'Falcon Used'); }
      },
    },
    {
      name: 'Купили и продали', kind: 'look', fixes: [3, 4],
      what: 'Две половины: слева магазин и закупка, справа клиент и цена. Под ними — что останется. Наценка под рукой.',
      plus: 'замок. Закрыли — и при смене магазина цена клиенту стоит. Сейчас стоит только набранная рукой, и этого не видно.',
      dom: () => {
        const { title, fill, m, ic, head, row } = V;
        title('Запчасть');
        const lock = (on) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.500-2'}"/></svg>`;
        const half = (a, who, n, vat, on, dark) => `<div style="flex:1;min-width:0;padding:14px 14px 16px;border-radius:22px;${dark ? 'background:#1c1c1e;color:#fff' : 'background:var(--app-card)'}"><div class="v-g v-sp"><span style="font-size:14px;opacity:.75">${a}</span><span style="opacity:${on ? 1 : 0.45};width:44px;height:44px;margin:-10px -12px -10px 0;display:grid;place-items:center">${lock(on)}</span></div><div style="font-size:17px;font-weight:600;margin:8px 0 12px">${who}</div><div style="font-size:30px;font-weight:700;line-height:1.1">${m(n)}</div><div style="font-size:13px;opacity:.75;margin-top:4px">${vat}</div></div>`;
        fill(`${head('Копия · гарантия 6 мес.')}<div style="position:relative"><div class="v-g" style="align-items:stretch;gap:8px">${half('Покупаем', 'Creek', 262.5, 'без VAT 250.00', false)}${half('Продаём', 'Клиенту', 288.75, 'без VAT 275.00', true, true)}</div></div>
          <div class="v-g v-sp" style="padding:4px 6px"><span style="font-size:16px">Останется</span>${V.plus(26.25, 24)}</div>
          <div class="v-g" style="gap:8px"><button class="v-chip v-on" style="flex:1">+10 %</button>${['+20 %', '+30 %', '+40 %'].map((x) => `<button class="v-chip" style="flex:1;background:var(--app-card)">${x}</button>`).join('')}</div>
          <div class="v-card">${row('Ещё', `<span class="v-dim" style="font-size:15px">номер, 1 шт., скидка</span>${ic('down', 18)}`)}</div>`);
        for (const i of V.stack.querySelectorAll('[style*="1c1c1e"] i')) i.style.color = 'rgba(255,255,255,.7)';
      },
    },
    {
      name: 'Как в магазине', kind: 'look', fixes: [2, 5],
      what: 'Самый смелый. Деталь как товар: крупное фото, виды на выбор с ценой для клиента, внизу цена и кнопка.',
      plus: 'никто не назвал оригинал — касание готовит вопрос магазинам только о нём. Отправляете вы.',
      css: '.line-sheet .mantine-Modal-header{position:absolute!important;left:0;right:0;z-index:3;background:none!important} .line-sheet .mantine-Modal-title{opacity:0}',
      dom: () => {
        const { lean, fill, part, m, ic } = V;
        lean(false);
        const opt = (a, b, c, on) => `<button style="flex:1;min-width:0;min-height:92px;padding:12px 10px;border-radius:18px;background:var(--app-card);text-align:left;display:grid;align-content:space-between;${on ? 'box-shadow:inset 0 0 0 2px #1c1c1e' : ''}"><span style="font-size:15px;font-weight:600">${a}</span><span><span style="font-size:18px;font-weight:700">${b}</span><br><span class="v-dim">${c}</span></span></button>`;
        fill(`<img src="${part(374, 236, 1.25)}" style="display:block;width:calc(100% + 32px);margin:0 -16px 4px;height:236px;object-fit:cover"><div class="v-g v-sp" style="align-items:flex-start"><div><div style="font-size:22px;font-weight:700">ALTERNATOR</div><div class="v-dim" style="font-size:15px">Nissan X-Trail 2019</div></div><button class="v-chip" style="background:var(--app-card);padding:0 12px">6 мес. ${ic('down', 15)}</button></div>
          <div class="v-g" style="gap:8px;align-items:stretch">${opt('Оригинал', '<span style="font-size:16px">Спросить</span>', 'не назвали')}${opt('Копия', m(288.75), 'Creek · 250', true)}${opt('Б/у', m(225.75), 'Falcon · 180')}</div>
          <div class="v-g" style="font-size:15px;color:var(--app-label-2);padding:2px 4px"><span>Останется <b class="v-green">+${m(26.25)}</b></span><span style="margin-left:auto" class="v-g">Ещё ${ic('down', 16)}</span></div>`, { foot: '' });
        V.stack.insertAdjacentHTML('beforeend', `<div class="v-g" style="gap:16px;padding-bottom:8px"><div style="padding-left:4px"><div style="font-size:26px;font-weight:700;line-height:1.1">${m(288.75)}</div><div class="v-dim">клиенту с VAT</div></div><button class="v-main">Сохранить</button></div>`);
      },
    },
    {
      name: 'Листать магазины', kind: 'act', fixes: [1, 2, 5],
      what: 'Магазины лежат карточками. Ведёте вбок — меняются имя, закупка, цена и вид сразу. Осталось сохранить.',
      plus: 'последняя карточка — кто сейчас не ответил, но продавал эту деталь раньше: когда и почём.',
      say: 'Первый магазин', cut: { y: 420, h: 424 },
      dom: () => {
        const { title, lean, fill, m, plus, shops, ic } = V;
        title('ALTERNATOR'); lean(false);
        const old = { name: 'Marina', kind: 'раньше', when: '02/09', buy: 280, client: 325.5, left: 31.5 };
        const all = [...shops, old];
        V.at = (i) => {
          const card = (s) => s ? `<div style="flex:0 0 292px;padding:16px 18px;border-radius:24px;background:var(--app-card)"><div class="v-g v-sp"><b style="font-size:19px">${s.name}</b><span class="v-dim" style="font-size:15px">${s.kind}</span></div><div class="v-dim" style="font-size:15px;min-height:20px">${s.when}</div><div class="v-g v-sp" style="margin-top:14px;align-items:flex-end"><div><div class="v-dim">Закупка</div><div style="font-size:32px;font-weight:700;line-height:1.15">${m(s.buy)}</div></div><span class="v-round">${ic('chat', 20)}</span></div><div class="v-hr" style="margin:14px 0 10px"></div><div class="v-g v-sp" style="font-size:16px"><span>Клиенту <b>${m(s.client)}</b></span><b>${plus(s.left)}</b></div></div>` : '';
          fill(`<div class="v-strip" style="gap:10px;${i === 3 ? 'justify-content:flex-end' : i ? 'justify-content:center' : ''}">${i ? card(all[i - 1]) : ''}${card(all[i])}${card(all[i + 1])}</div><div class="v-g" style="justify-content:center;gap:7px;height:12px">${[0, 1, 2, 3].map((x) => `<b style="width:${x === i ? 22 : 8}px;height:8px;border-radius:4px;background:${x === i ? '#1c1c1e' : 'var(--app-label-3)'}"></b>`).join('')}</div>`);
        };
        V.at(0);
      },
      steps: [{ say: 'Долистали до конца: у кого брали раньше', do: (page) => page.evaluate(() => V.at(3)) }],
    },
    {
      name: 'Спросит, если не сходится', kind: 'act', fixes: [1, 2, 3], against: '«заменить кнопку… на архивировать» (v1.72). Здесь плитки «В архив» нет, остаётся свайп строки.',
      what: 'Ближе всех к нынешнему: лист тот же, без «В архив». Не сходятся магазин и цена, вид или прибыль — «Сохранить» задаёт один вопрос.',
      plus: 'ответ «Сторговались» запоминается: в следующий раз видно, что Union уже уступал.',
      say: 'Сменили Creek на Union, закупка стоит старая', cut: { y: 372, h: 472 },
      dom: async () => {
        const { sheet } = V;
        sheet.querySelector('[data-line-tool="archive"]').remove();
        sheet.querySelector('.line-tools').style.gridTemplateColumns = 'repeat(3,1fr)';
        const chip = [...sheet.querySelectorAll('.supplier-row .chip-supplier')].find((x) => /Union/.test(x.textContent));
        chip.click();
        await new Promise((r) => setTimeout(r, 900));
        chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
      },
      steps: [{ say: 'Нажали «Сохранить»', do: (page) => page.evaluate(() => {
        const { sheet, make, m } = V;
        const foot = sheet.querySelector('.sheet-footer');
        sheet.querySelector('.line-tools').remove();
        foot.replaceWith(make(`<div class="v" style="background:var(--app-card);border-radius:24px;padding:18px 16px 16px;margin-bottom:8px"><div style="font-size:19px;font-weight:700">Union просил ${m(310)}</div><div class="v-dim" style="font-size:15px;margin:3px 0 14px">В закупке стоит 250.00, это цена Creek</div><div style="display:grid;gap:8px"><button class="v-main">Поставить 310.00</button><button class="v-main v-soft">Сторговались на 250.00</button></div></div>`));
        for (const e of [sheet, ...sheet.querySelectorAll('*')]) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = 9999;
      }) }],
    },
    {
      name: 'Читать, а не заполнять', kind: 'act', fixes: [1, 4, 5],
      what: 'Вместо полей — одна фраза крупно. Касание подчёркнутого слова открывает выбор. Магазин меняется вместе с ценой.',
      plus: 'рядом с закупкой сказано, почём брали раньше. Сейчас это только в «+ Цена» и в «Истории покупок».',
      say: 'Открыли лист', cut: { y: 420, h: 424 },
      dom: () => {
        const { title, fill, m } = V;
        title('Запчасть');
        const u = (t, on) => `<span style="border-bottom:2px ${on ? 'solid #1c1c1e' : 'dotted var(--app-label-3)'};${on ? 'background:var(--app-card);border-radius:6px 6px 0 0;padding:0 4px;' : ''}font-weight:700">${t}</span>`;
        V.say = (s, pick) => fill(`<div style="font-size:23px;line-height:1.62;padding:4px 4px 6px">${u('ALTERNATOR')}, ${u(s.kind)}, ${u(s.k === 'falcon' ? 'без гарантии' : 'гарантия 6 мес.')} Берём у ${u(s.name, !!pick)} за ${u(m(s.buy))}<div class="v-dim" style="font-size:16px;margin:-2px 0 4px">в ноябре брали за 240.00</div>Клиенту ${u(m(s.client))} с VAT. Останется ${V.plus(s.left)}</div>${pick || ''}`, pick ? { foot: '' } : {});
        V.say(V.by.creek);
      },
      steps: [{ say: 'Коснулись «Creek»: кто ещё ответил', do: (page) => page.evaluate(() => {
        const { shops, shop, ic } = V;
        V.say(V.by.creek, `<div class="v-strip" style="padding-bottom:10px">${shops.map((x, i) => shop(x, !i)).join('')}</div><button class="v-chip" style="background:var(--app-card);width:100%;height:48px;border-radius:24px;margin-bottom:8px">${ic('find', 18)} Другой магазин</button>`);
      }) }],
    },
    {
      name: 'Цифры под пальцем', kind: 'place', fixes: [3],
      what: 'Своя клавиатура прямо в листе: ничего не прыгает и поля видны. Наценка и «до 5» — такими же клавишами.',
      plus: 'считает сама: «250+15» или «−10 %» прямо в поле, без калькулятора.',
      dom: () => {
        const { title, lean, fill, m, ic, plus } = V;
        title('ALTERNATOR'); lean(true);
        const f = (a, b, on) => `<div style="flex:1;border-radius:18px;padding:10px 14px;background:var(--app-card);${on ? 'box-shadow:inset 0 0 0 2px #1c1c1e' : ''}"><div class="v-dim" style="font-size:14px">${a}</div><div style="font-size:25px;font-weight:700;line-height:1.3;white-space:nowrap">${b}</div></div>`;
        const key = (k, s = '') => `<button style="height:54px;border-radius:14px;background:var(--app-card);font-size:${/^\d|^[.⌫+−%]$/.test(k) ? 24 : 16}px;font-weight:${/^\d/.test(k) ? 500 : 600};${s}">${k}</button>`;
        const side = 'background:var(--app-fill)';
        fill(`<div class="v-g" style="gap:8px">${['Creek', 'Копия', '6 мес.', '1 шт.'].map((x) => `<button class="v-chip" style="background:var(--app-card);padding:0 13px">${x}</button>`).join('')}</div>
          <div class="v-g" style="gap:8px;align-items:stretch">${f('Закупка', `250+15<b class="v-caret" style="height:24px;vertical-align:-3px"></b>`, true)}${f('Клиенту', '290<i>.00</i>')}</div>
          <div class="v-g v-sp" style="padding:0 6px;font-size:15px"><span class="v-dim" style="font-size:15px">265.00 · с VAT ${m(278.25)}</span><span>Останется <b>${plus(26.25)}</b></span></div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr) 1.25fr;gap:7px">${key('1')}${key('2')}${key('3')}${key('+', side)}${key('+20 %', side)}${key('4')}${key('5')}${key('6')}${key('−', side)}${key('+30 %', side)}${key('7')}${key('8')}${key('9')}${key('%', side)}${key('+40 %', side)}${key('.')}${key('0')}${key('⌫')}${key('до 5', side + ';grid-column:span 2')}</div>`);
      },
    },
    {
      name: 'Слова магазина', kind: 'place', fixes: [1, 2, 5],
      what: 'Сверху — сообщение магазина, под ним то, что из него взято. Сейчас за ним надо уходить в чат.',
      plus: 'видно, из каких слов взялась цена. Ошибку чтения поправите касанием, до сметы.',
      dom: () => {
        const { title, fill, row, field, ic, m, head, plus } = V;
        title('Запчасть');
        const tag = (t) => `<span class="v-chip" style="height:36px;padding:0 12px;font-size:15px">${ic('ok', 15)}${t}</span>`;
        fill(`<div class="v-card" style="padding:14px 16px 16px"><div class="v-g v-sp"><span class="v-g"><b style="font-size:17px">Creek</b><span class="v-dim" style="font-size:14px">сегодня 09:24</span></span><span class="v-round" style="margin:-4px -6px -4px 0">${ic('chat', 20)}</span></div>
            <div style="display:inline-block;margin:10px 0 12px;padding:10px 14px;border-radius:4px 18px 18px 18px;background:var(--app-canvas,#f2f2f7);font-size:17px"><b style="background:#d9f3df;border-radius:5px;padding:1px 3px">250</b> <b style="background:#d9f3df;border-radius:5px;padding:1px 3px">aftermarket</b>, <b style="background:#d9f3df;border-radius:5px;padding:1px 3px">ready</b></div>
            <div class="v-g" style="gap:6px">${tag('250.00')}${tag('копия')}${tag('на месте')}</div></div>
          <div class="v-card">${row('Другие', `<span class="v-dim" style="font-size:15px">Falcon 180 · Union 310</span>${ic('go', 18)}`)}</div>
          ${head('Гарантия 6 мес. · 1 шт.')}
          <div class="v-card">${row('Цена клиенту', field(275), 'style="min-height:60px"')}${row('С VAT · останется', `<span>${m(288.75)}</span><span style="margin-left:6px">${plus(26.25)}</span>`)}</div>`);
      },
    },
  ],
};
