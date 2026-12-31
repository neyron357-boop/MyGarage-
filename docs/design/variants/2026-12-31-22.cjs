/*
 * «10 вариантов» №22 (31/12/2026): строка услуги «замена масла» в позициях заказа. `seed`, `open` и `tools` берут и №23, №24 —
 * та же придуманная машина, те же подрядчики. Данные — только демо.
 */
async function seed(page) {
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
    const { createCustomer, createVehicle } = await import('/src/services/customers.ts');
    const { createOrder } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { saveSupplier } = await import('/src/services/parts.ts');
    const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
    const ago = (d, fn) => runAt(addDays(nowIso(), -d), fn);
    const who = {};
    for (const [k, name, phone, parts] of [
      ['tyre', 'Falcon Tyre Van', '+971500000101', 'Tyres, on site'],
      ['diesel', 'Rashid Diesel Works', '+971500000102', 'Diesel pumps, injectors'],
      ['gear', 'Deira Gearbox Centre', '+971500000103', 'Gearbox, gear oil'],
      ['rad', 'Creek Radiator', '+971500000104', 'Radiators'],
      ['align', 'Union Alignment', '+971500000105', 'Wheel alignment'],
      ['paint', 'Shine Paint Works', '+971500000106', 'Body paint'],
    ]) who[k] = (await ago(90, () => saveSupplier({ name, phone, service: true, parts }))).id;
    const oil = await addShelfProduct({ name: 'LUBEX GEAR OIL 80W-90 4L', role: 'gearOil', brand: 'LUBEX', place: 'Shelf A' });
    await countShelf(oil.id, 12);
    const c = await createCustomer({ name: 'Samir Haddad', phone: '+971500000201', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const cars = [];
    for (const [make, model, year, code, number] of [['Nissan', 'X-Trail', 2019, 'T', '20417'], ['Nissan', 'Qashqai', 2018, 'H', '61150'], ['Honda', 'CR-V', 2017, 'M', '33806'], ['Toyota', 'RAV4', 2020, 'S', '70928']])
      cars.push(await createVehicle(c.id, { plate: { emirate: 'DXB', code, number }, make, model, year }));
    // the same work before: twice outside, once by the garage itself
    for (const [d, car, cost, price, sup] of [[52, 2, 19000, 32000, 'gear'], [31, 3, 18000, 30000, 'gear'], [17, 1, undefined, 28000, undefined]])
      await ago(d, async () => {
        const o = await createOrder({ customerId: c.id, vehicleId: cars[car].id, complaint: 'Gear oil', arrivedNow: true });
        await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'GEAR OIL CHANGE', qty: 1, unitPriceFils: price, ...(cost ? { costPriceFils: cost, outsource: { state: 'back', supplierId: who[sup] } } : {}) });
      });
    const job = await ago(2, () => createOrder({ customerId: c.id, vehicleId: cars[0].id, complaint: 'Gearbox jerks, oil', arrivedNow: true }));
    const line = await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'GEAR OIL CHANGE', detail: '7LTR ATF WS', qty: 1, unitPriceFils: 0 });
    await db.items.update(line.id, { fromPhoto: { kind: 'oil', chat: 'demo@g.us', msg: 'm1', at: `${nowIso().slice(0, 10)}T10:20:00.000Z`, detail: '7LTR ATF WS' } });
    await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', qty: 1, unitPriceFils: 12000, costPriceFils: 8000, outsource: { state: 'todo', supplierId: who.align } });
    localStorage.setItem('v.job', job.id);
    localStorage.setItem('v.line', line.id);
  });
}
async function open(page) {
  await page.evaluate(() => { location.hash = `#/orders/${localStorage.getItem('v.job')}`; });
  await page.locator('.screen[data-role="top"] .job-lines .list-row').first().waitFor();
  await page.waitForFunction(() => { const i = document.querySelector('.screen[data-role="top"] .job-car-row img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => undefined);
}

/** The pieces every option takes: icons, the garage's «photo», money, the app's own rows and buttons. */
function tools() {
  const S = (d, w = 20) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;display:block">${d}</svg>`;
  const D = {
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', ok: '<path d="m5 12 5 5L20 7"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    go: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', up: '<path d="m6 15 6-6 6 6"/>', find: '<circle cx="10" cy="10" r="6"/><path d="m21 21-6-6"/>',
    drop: '<path d="M7.5 19.4c2.6 2.1 6.4 2.1 9 0s3.3-5.7 1.6-8.5l-4.9-7.3a1.4 1.4 0 0 0-2.3 0l-5 7.3c-1.7 2.8-1 6.4 1.6 8.5"/>',
    shop: '<path d="M3 21h18M3 7v1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7m0 1a3 3 0 0 0 6 0V7H3l2-4h14l2 4M5 21V10.900M19 21V10.900M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4"/>',
    home: '<path d="M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7M10 21v-6h4v6"/>',
    cam: '<path d="M5 7h2l2-2h6l2 2h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/>',
    send: '<path d="M10 14 21 3M21 3l-6.500 18a.55.55 0 0 1-1 0L10 14l-7-3.500a.55.55 0 0 1 0-1z"/>', tag: '<circle cx="7.500" cy="7.500" r="1"/><path d="M3 6v5.200a2 2 0 0 0 .6 1.400l7.700 7.700a2.400 2.400 0 0 0 3.400 0l5.600-5.600a2.400 2.400 0 0 0 0-3.400l-7.700-7.700A2 2 0 0 0 11.200 3H6a3 3 0 0 0-3 3"/>',
    call: '<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', chat: '<path d="m3 20 1.300-3.900A9 8 0 1 1 7.700 19z"/>',
    bell: '<path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a4 4 0 0 0 2 3H4a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6M9 17v1a3 3 0 0 0 6 0v-1"/>',
    day: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16"/>', user: '<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>',
    mic: '<path d="M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0M8 21h8M12 17v4"/>', wrench: '<path d="M7 10h3V7L6.500 3.500a6 6 0 0 1 8 8l6 6a2.100 2.100 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z"/>',
    box: '<path d="M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 0 4H5a2 2 0 0 1-2-2M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4"/>', eye: '<circle cx="12" cy="12" r="2"/><path d="M22 12c-2.700 4.700-6 7-10 7s-7.300-2.300-10-7c2.700-4.700 6-7 10-7s7.300 2.300 10 7"/>',
    ai: '<path d="M16 18a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2M16 6a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2M9 18a6 6 0 0 1 6-6 6 6 0 0 1-6-6 6 6 0 0 1-6 6 6 6 0 0 1 6 6"/>', dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    grip: '<path d="M4 6h16M4 12h16M4 18h16"/>', pen: '<path d="M4 20h4L18.500 9.500a2.800 2.800 0 0 0-4-4L4 16zM13.500 6.500l4 4"/>', back: '<path d="m15 6-6 6 6 6"/>', star: '<path d="m12 17.800-6.200 3.200 1.200-6.900-5-4.900 6.900-1L12 2l3.100 6.200 6.900 1-5 4.900 1.200 6.900z" fill="currentColor"/>',
  };
  const ic = (name, w) => S(D[name], w);
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const m = (dirhams, sign = '') => { const [a, b] = Math.abs(dirhams).toFixed(2).split('.'); return `<span class="v-n">${sign}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i></span>`; };
  // the mechanics' picture of the oil: made up, drawn
  const can = (x, k, label) => `<g transform="translate(${x} 0) scale(${k})"><path d="M8 34q0-8 8-8h10v-9q0-3 3-3h12q3 0 3 3v9h6q12 0 12 13v72q0 7-7 7H15q-7 0-7-7z" fill="#8d9299"/><path d="M29 8h12v8H29z" fill="#2c2f36"/><path d="M50 33q7 0 7 8v16q0 4-4 4t-4-4V41z" fill="#5c6169"/><rect x="13" y="62" width="44" height="42" rx="3" fill="#f4f4f2"/><rect x="13" y="62" width="44" height="12" rx="3" fill="#b3282d"/><text x="35" y="71.500" font-family="Arial" font-size="8.500" font-weight="700" fill="#fff" text-anchor="middle">LUBEX</text><text x="35" y="86" font-family="Arial" font-size="11" font-weight="700" fill="#1c1c1e" text-anchor="middle">${label}</text><text x="35" y="98" font-family="Arial" font-size="7.500" fill="#555" text-anchor="middle">1 LITRE</text></g>`;
  const pic = (one) => `data:image/svg+xml,${encodeURIComponent(one
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#50565f"/><rect y="78" width="100" height="22" fill="#3b4047"/><g transform="translate(17 -10)">${can(0, 0.95, 'ATF WS')}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 330 112" preserveAspectRatio="xMidYMid slice"><rect width="330" height="112" fill="#5a616b"/><rect y="78" width="330" height="34" fill="#3e434b"/><rect width="70" height="78" fill="#525963"/><rect x="250" width="80" height="78" fill="#4c535c"/><g transform="translate(4 16)">${[0, 1, 2, 3, 4, 5, 6].map((n) => can(n * 46, 0.66, 'ATF WS')).join('')}</g></svg>`)}`;
  const screen = document.querySelector('.screen[data-role="top"]');
  const list = screen.querySelector('.job-lines');
  const rows = list ? [...list.querySelectorAll('.list-row')] : [];
  const grip = '<span class="sort-grip" aria-hidden="true">' + ic('grip', 18) + '</span>';
  /** A row of the list drawn anew: the app's row, its own left, words, right and what is under them. */
  const put = (row, { left = '', title, sub = '', right = '', below = '', hold = true }) => {
    row.removeAttribute('data-below');
    row.classList.add('v', 'v-r');
    row.innerHTML = `<div class="v-line">${left}<div class="v-body"><div class="v-t">${title}</div>${sub ? `<div class="v-s">${sub}</div>` : ''}</div>${right}${hold ? grip : ''}</div>${below}`;
    return row;
  };
  const thumb = (name) => `<span class="kind-thumb">${ic(name, 20)}</span>`;
  const add = `<button class="price-add">${ic('plus', 15)}Цена</button>`;
  const sum = (n) => `<span class="v-sum">${m(n)}</span>`;
  /** The figures' keyboard of the phone. */
  const keys = (done = 'Готово') => make(`<div class="v v-keys"><div class="v-keybar"><span></span><b>${done}</b></div><div class="v-keygrid">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((k) => `<span${/\d/.test(k) ? '' : ' class="v-flat"'}>${k}</span>`).join('')}</div></div>`);
  /** The big button at the bottom: other words, graphite. */
  const main = (html, orange) => { const b = screen.querySelector('[data-price-missing]'); if (!b) return; b.innerHTML = `<span style="display:flex;align-items:center;justify-content:center;gap:8px;height:100%">${html}</span>`; if (!orange) b.style.background = '#1c1c1e'; return b; };
  const head = (html) => { const b = screen.querySelector('.phase-state'); if (b) b.innerHTML = html; };
  const sheet = [...document.querySelectorAll('.mantine-Modal-content')].at(-1);
  window.V = { ic, make, m, pic, screen, list, rows, row: rows[0], next: rows[1], put, thumb, add, sum, keys, main, head, grip, sheet };
  const css = document.createElement('style');
  css.textContent = `.v *,.v{box-sizing:border-box} .v i{font-style:normal;font-size:.78em;font-weight:500;color:var(--app-label-2)} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;cursor:pointer}
    .list-row.v-r{display:block;padding:0 0 0 16px} .list-row.v-r{position:relative} .list-row.v-r::before{display:none} .list-row.v-r::after{content:'';display:block;position:absolute;left:var(--w,16px);right:0;bottom:0;border:0;height:.5px;background:var(--app-hairline);inset-inline-start:var(--w,16px)} .v-line{display:flex;align-items:center;gap:12px;min-height:64px;padding:10px 0} .v-r .v-line{padding-right:2px} .v-r .sort-grip{margin-left:-8px}
    .v-body{flex:1;min-width:0} .v-t{font-size:16px;font-weight:600;line-height:20.800px} .v-s{font-size:15px;line-height:20px;color:var(--app-label-2);margin-top:2px} .v-sum{font-size:16px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
    .v .price-add,.v-r .price-add{flex-shrink:0;background:var(--mantine-color-orange-light);color:var(--mantine-color-orange-7);padding:0 10px;height:32px} .v-n{white-space:nowrap;font-variant-numeric:tabular-nums} .v-warn{color:var(--mantine-color-orange-7);font-weight:500}
    .v-photo{width:48px;height:48px;border-radius:10px;object-fit:cover;display:block;flex-shrink:0} .v-g{display:flex;align-items:center;gap:8px} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2);font-size:13px;line-height:1.35;font-weight:400}
    .v .v-chip{height:44px;padding:0 14px;border-radius:22px;background:var(--app-fill);display:inline-flex;align-items:center;justify-content:center;gap:6px;font-weight:600;font-size:15px;white-space:nowrap;flex-shrink:0} .v .v-on{background:#1c1c1e;color:#fff} .v .v-on i,.v .v-on .v-dim{color:rgba(255,255,255,.7)}
    .v .v-main{height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;flex:1;width:100%;display:flex;align-items:center;justify-content:center;gap:8px} .v .v-soft{background:var(--app-fill);color:inherit}
    .v .v-round{width:44px;height:44px;border-radius:22px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0} .v-green{color:var(--mantine-color-green-7)} .v-hr{border-top:.5px solid var(--app-hairline)}
    .v-seg{display:flex;padding:3px;border-radius:22px;background:var(--app-fill);height:44px} .v-seg b{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:19px;font-size:15px;font-weight:600;white-space:nowrap;padding:0 10px} .v-seg b.on{background:var(--app-card);box-shadow:0 1px 3px rgba(0,0,0,.12)}
    .v-keys{position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#d5d7dd;padding:0 6px 30px;font-size:24px} .v-keybar{display:flex;justify-content:space-between;align-items:center;height:44px;padding:0 10px;font-size:17px} .v-keygrid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px} .v-keygrid span{height:46px;border-radius:8px;background:#fff;display:grid;place-items:center;box-shadow:0 1px 0 rgba(0,0,0,.25)} .v-keygrid .v-flat{background:none;box-shadow:none;font-size:20px}
    .v-field{display:flex;align-items:center;height:44px;border-radius:12px;background:var(--app-fill);padding:0 12px;font-size:19px;font-weight:600} .v-caret{display:inline-block;width:2px;height:22px;background:#1c1c1e;margin:0 2px}`;
  document.head.append(css);
  // still at once: a picture is taken of where a thing comes to, not of its way there
  setInterval(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* endless */ } }), 40);
}

/** Rows without their marks: the words of every row in one column — `--w` where it is. */
const words = (w) => `.job-lines { --w: ${w}px } .job-lines > .list-row:not(.v-r) > :first-child:not(.body) { display: none } .job-lines > .list-row:not(.v-r) { padding-left: var(--w) !important }
  .job-lines > .list-row:not(.v-r)::before, .job-lines > .list-row:not(.v-r)::after { left: var(--w) !important }`;
const plainRows = words(16);
const signRows = words(64);

module.exports = {
  n: 22,
  title: 'Строка услуги',
  page: 'Заказ · позиции · «замена масла»',
  route: '/',
  seed,
  open,
  tools,
  el: '.screen[data-role="top"] .job-lines > .list-row >> nth=0',
  now: 'Пять строк текста, кружок, значок, чип масла и «+ Цена». Строка вдвое выше соседней.',
  cut: { y: 200, h: 530 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, это один день. Для выводов мало.',
      items: [
        { what: 'Сама строка услуги', n: 1 },
        { what: '«+ Цена» в строке', n: 0 },
        { what: 'Чип масла под строкой', n: 0 },
        { what: '«В архив» (провести вправо)', n: 0 },
      ],
    },
    logic: [
      { bad: 'В строке масло ATF WS, а чип под ней предлагает с полки 80W-90. Это другое масло, но спишется оно.', fix: 'Сверять с описанием. Не то масло не списывать, а сказать.' },
      { bad: 'Кружок похож на пустую галочку, а значит «не отправлено». Значок магазина стоит и у своей работы, и у чужой. Кому отдали, не написано: только «Отдать».', fix: 'Значок говорит, сами или отдаём, а рядом имя.' },
      { bad: '«С фото группы» — самое яркое в строке, но фото по касанию не открывается: выходит обычная карточка.', fix: 'Показать само фото, касание открывает его.' },
      { bad: '«Нет цены» сказано трижды: сверху, в строке и большой кнопкой внизу.', fix: 'Одно место, где цену ставят.' },
    ],
    less: ['Кружок «не отправлено»: про смету уже есть своя строка ниже.', 'Слова «с фото группы · 14:20».', 'Значок магазина у своей работы.'],
  },
  variants: [
    {
      name: 'Фото вместо значка', kind: 'look', pick: true, fixes: [1, 2, 3], against: 'кружок «не отправлено» — отметка строк из v1.52. Здесь его нет: про смету говорит своя строка ниже.',
      what: 'Слева само фото масла из группы, под названием одна короткая строка. Кружка, значка и чипа нет.',
      plus: 'касание по фото показывает снимок и что с него прочитано. Не то масло на полке — видно до списания.',
      say: 'Строка стала вдвое ниже',
      cut: { y: 212, h: 436 },
      css: words(76),
      dom: () => {
        V.put(V.row, { left: `<img class="v-photo" src="${V.pic(true)}">`, title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: V.add });
        V.put(V.next, { left: `<span class="kind-thumb" style="width:48px;height:48px;flex-basis:48px">${V.ic('shop', 22)}</span>`, title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
      },
      steps: [{ say: 'Коснулись фото', do: (page) => page.evaluate(() => {
        const { row, make, pic, ic } = V;
        row.append(make(`<div class="v" style="padding:0 16px 14px 0"><img src="${pic()}" style="width:100%;height:108px;object-fit:cover;border-radius:14px;display:block"><div class="v-g" style="padding:12px 0 10px;font-size:15px;color:var(--mantine-color-orange-7)">${ic('drop', 18)}<span>На полке только 80W-90, не подходит</span></div><div class="v-g"><button class="v-chip v-on" style="flex:1">${ic('ok', 17)} ATF WS · 7 л</button><button class="v-chip">Исправить</button></div></div>`));
      }) }],
    },
    {
      name: 'Имя и цена', kind: 'look', fixes: [1, 2, 4], against: '«+ Цена» у строки без цены вы просили сами (v0.81). Здесь её ставят одной кнопкой внизу.',
      what: 'Убрано почти всё: название в одну строку и сумма. Ни значков, ни кружков, ни чипов.',
      plus: 'строка молчит, пока всё в порядке. Появилось оранжевое слово — значит, что-то не сходится.',
      css: plainRows + ' .job-lines .v-line { min-height: 56px }',
      dom: () => {
        V.head('<span style="padding:0 4px">Смотрим · 2 дн.</span>');
        V.put(V.row, { title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л <span class="v-warn">· нет на полке</span>', right: '<span class="v-sum" style="color:var(--app-label-3)">—</span>' });
        V.put(V.next, { title: 'WHEEL ALIGNMENT', right: V.sum(126) });
      },
    },
    {
      name: 'Цена на месте', kind: 'act', fixes: [4], against: 'цену прямо в строке в v1.95 отложили: выбрали лист с «Дальше».',
      what: '«+ Цена» не открывает лист. Строка сама становится полем, клавиатура уже внизу.',
      plus: 'под полем — сколько брали за эту услугу на других машинах. Касание ставит цену.',
      cut: { y: 212, h: 420 },
      css: signRows,
      dom: () => {
        V.put(V.row, { left: V.thumb('drop'), title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: V.add });
        V.put(V.next, { left: V.thumb('shop'), title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
        V.head('<span style="padding:0 4px">Смотрим · 2 дн.</span>');
      },
      steps: [{ say: 'Коснулись «+ Цена»: 300 без VAT', do: (page) => page.evaluate(() => {
        const { row, put, thumb, keys, m } = V;
        put(row, { left: thumb('drop'), title: 'GEAR OIL CHANGE', sub: `клиенту ${m(315)} с VAT`, hold: false, right: '<span class="v-field" style="width:104px;margin-right:14px;box-shadow:inset 0 0 0 1.500px #1c1c1e">300<b class="v-caret"></b></span>',
          below: `<div class="v-g" style="padding:0 0 14px;gap:6px"><button class="v-chip v-on">RAV4 300</button><button class="v-chip">Qashqai 280</button><button class="v-chip">CR-V 320</button></div>` });
        row.scrollIntoView({ block: 'nearest' });
        document.body.append(keys('Дальше ›'));
      }) }],
    },
    {
      name: 'Масло своей строкой', kind: 'place', fixes: [1, 2], against: '«масло отдельной строкой не пишется» (v1.79). Клиенту и здесь не пишется, строка только для вас.',
      what: 'Услуга сверху, под ней тише — что на неё уйдёт. Чип с чужим маслом пропал.',
      plus: 'нужного масла на полке нет — рядом «Спросить». Вопрос магазину готов, отправляете вы.',
      css: signRows,
      dom: () => {
        V.put(V.row, { left: V.thumb('wrench'), title: 'GEAR OIL CHANGE', right: V.add,
          below: `<div class="v-g" style="margin:0 16px 14px 0;padding:8px;gap:10px;border-radius:14px;background:color-mix(in srgb,var(--app-fill) 55%,transparent)"><img class="v-photo" src="${V.pic(true)}" style="width:44px;height:44px"><div class="v-body"><div style="font-size:15px;font-weight:600">ATF WS · 7 л</div><div class="v-dim v-warn" style="color:var(--mantine-color-orange-7)">на полке нет</div></div><button class="v-chip">${V.ic('send', 17)} Спросить</button></div>` });
        V.put(V.next, { left: V.thumb('shop'), title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
      },
    },
    {
      name: 'Один вопрос', kind: 'act', fixes: [4],
      what: 'Самый смелый. Строка без цены превращается в вопрос с готовыми ответами. Ответили — стала обычной строкой.',
      plus: 'ответили — на том же месте следующий вопрос, про смету. Сейчас после цены взгляд идёт искать кнопку внизу.',
      cut: { y: 212, h: 400 },
      css: signRows,
      dom: () => {
        const { row, make, head, screen } = V;
        head('<span style="padding:0 4px">Смотрим · 2 дн.</span>');
        row.className = 'v'; row.removeAttribute('data-below');
        row.innerHTML = `<div style="padding:16px"><div class="v-g"><img class="v-photo" src="${V.pic(true)}" style="width:40px;height:40px"><div><div style="font-weight:600">GEAR OIL CHANGE</div><div class="v-dim">ATF WS · 7 л</div></div></div><div style="font-size:22px;font-weight:700;margin:14px 0 12px">Сколько берём?</div><div class="v-g" style="gap:6px"><button class="v-chip" style="flex:1">280</button><button class="v-chip" style="flex:1">300</button><button class="v-chip" style="flex:1">320</button><button class="v-chip">Другая</button></div></div><div class="v-hr" style="margin-left:16px"></div>`;
        V.put(V.next, { left: V.thumb('shop'), title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
        screen.querySelector('.screen-bottom .bar-swap').style.visibility = 'hidden';
      },
      steps: [{ say: 'Коснулись «300»: дальше смета', do: (page) => page.evaluate(() => {
        const { row, put, sum, ic, make, list, m } = V;
        row.className = 'list-row';
        put(row, { left: `<img class="v-photo" src="${V.pic(true)}" style="width:36px;height:36px">`, title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: sum(315) });
        list.querySelector('.list-row [data-quote-unsent], .list-row:last-child')?.remove();
        list.append(make(`<div class="v"><div class="v-hr" style="margin-left:16px"></div><div style="padding:16px"><div style="font-size:22px;font-weight:700;margin-bottom:12px">Отправить смету на ${m(441)}?</div><div class="v-g"><button class="v-main">${ic('send', 19)} Посмотреть и отправить</button><button class="v-round" style="width:52px;height:52px;border-radius:26px">${ic('ok', 20)}</button></div></div></div>`));
      }) }],
    },
    {
      name: 'Провести влево', kind: 'act', fixes: [2, 3], against: 'свайп влево у строк вы убрали (v0.83), потому что там было удаление. Здесь удаления нет.',
      what: 'В строке только название, масло и цена. Остальное под ней: ведёте влево и видите три дела.',
      plus: 'кто делает и фото — одним движением, карточку открывать не надо.',
      cut: { y: 212, h: 330 },
      css: signRows,
      dom: () => {
        V.put(V.row, { left: V.thumb('drop'), title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: V.add });
        V.put(V.next, { left: V.thumb('shop'), title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
      },
      steps: [{ say: 'Провели строку влево', do: (page) => page.evaluate(() => {
        const { row, ic } = V;
        const line = row.querySelector('.v-line');
        row.style.position = 'relative'; row.style.overflow = 'hidden';
        line.style.transform = 'translateX(-234px)';
        row.insertAdjacentHTML('beforeend', `<div class="v-g" style="position:absolute;top:0;bottom:0;right:0;gap:0">${[['ok', 'Мы сами', '#1c1c1e', '#fff'], ['shop', 'Отдать', '#636366', '#fff'], ['cam', 'Фото', '#aeaeb2', '#1c1c1e']].map(([i, w, b, c]) => `<button style="width:78px;height:100%;background:${b};color:${c};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;font-size:13px;font-weight:600">${ic(i, 21)}${w}</button>`).join('')}</div>`);
      }) }],
    },
    {
      name: 'Чего не хватает', kind: 'look', fixes: [1, 2],
      what: 'Вместо кружка, значка и мелких слов — три отметки под названием: масло, цена, клиент.',
      plus: 'видно, на чём строка стоит. Касание отметки открывает именно её: масло, цену или смету.',
      css: plainRows,
      dom: () => {
        const { ic } = V;
        const bit = (w, st) => `<span style="flex:1;display:flex;align-items:center;gap:6px;height:44px;padding:0 10px;border-radius:12px;font-size:14px;font-weight:600;white-space:nowrap;${st === 1 ? 'background:var(--app-fill)' : st === 2 || st === 4 ? 'background:var(--mantine-color-orange-light);color:var(--mantine-color-orange-7)' : 'box-shadow:inset 0 0 0 1px var(--app-hairline);color:var(--app-label-2);font-weight:500'}">${ic(st === 1 ? 'ok' : st === 2 ? 'plus' : st === 4 ? 'shop' : 'send', 16)}${w}</span>`;
        V.put(V.row, { title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л · на полке нет', right: '<span class="v-sum" style="color:var(--app-label-3)">—</span>',
          below: `<div class="v-g" style="padding:0 16px 14px 0;gap:6px">${bit('Масло', 2)}${bit('Цена', 2)}${bit('Клиент', 3)}</div>` });
        V.put(V.next, { title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126), below: `<div class="v-g" style="padding:0 16px 14px 0;gap:6px">${bit('Отдать', 4)}${bit('Цена', 1)}${bit('Клиент', 3)}</div>` });
      },
    },
    {
      name: 'Как сейчас, но тише', kind: 'look', fixes: [1, 2, 3],
      what: 'Ближе всего к нынешней: значок капли у своей работы, магазин у чужой. Кружок и слова про группу ушли.',
      plus: 'чип сверяет масло сам и оранжевым говорит, что на полке не то. Маленькое фото открывает снимок.',
      css: signRows,
      dom: () => {
        V.put(V.row, { left: V.thumb('drop'), title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: V.add,
          below: `<div class="v-g" style="padding:0 0 12px 48px"><img class="v-photo" src="${V.pic(true)}" style="width:44px;height:44px"><button class="v-chip" style="background:var(--mantine-color-orange-light);color:var(--mantine-color-orange-7)">${V.ic('drop', 17)} 80W-90 не подходит</button></div>` });
        V.put(V.next, { left: V.thumb('shop'), title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) });
      },
    },
    {
      name: 'Сами и на стороне', kind: 'place', fixes: [2],
      what: 'Список делится надвое: что делаем сами и что отдаём. Кто делает — в заголовке, а не значком на каждой строке.',
      plus: 'строку можно перетащить из раздела в раздел — и она уже отдана. Под глазом — сколько мы заплатим подрядчику.',
      css: plainRows,
      dom: () => {
        const { row, next, make, put, add, sum, m, ic } = V;
        put(row, { title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: add });
        put(next, { title: 'WHEEL ALIGNMENT', right: sum(126) });
        const h = (i, w, r = '') => make(`<div class="v v-g v-sp" style="padding:14px 16px 0;font-size:14px;font-weight:600;color:var(--app-label-2)"><span class="v-g" style="gap:6px">${ic(i, 17)}${w}</span><span style="font-weight:500">${r}</span></div>`);
        row.before(h('wrench', 'Делаем сами'));
        next.before(h('shop', 'Union Alignment', `<span class="v-g" style="gap:6px">платим ${ic('eye', 17)} •••</span>`));
        next.previousElementSibling.style.cssText += 'border-top:8px solid var(--app-canvas);padding-top:12px';
      },
    },
    {
      name: 'Раскрыть на месте', kind: 'act', fixes: [1, 2, 3], against: 'карточку строки вы просили собрать в один лист (v1.44). Здесь листа нет совсем.',
      what: 'Касание не открывает лист. Строка раздвигается, а соседние остаются на виду.',
      plus: 'готово с одной — сама раскрывается следующая без цены. Весь заказ проходите сверху вниз.',
      cut: { y: 212, h: 440 },
      css: plainRows,
      dom: () => {
        const open = `<span style="color:var(--app-label-3);padding-right:14px">${V.ic('down', 20)}</span>`;
        V.put(V.row, { title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л', right: '<span class="v-warn" style="font-size:15px;font-weight:600">нет цены</span>' + open, hold: false });
        V.put(V.next, { title: 'WHEEL ALIGNMENT', sub: 'Union Alignment', right: V.sum(126) + open, hold: false });
      },
      steps: [{ say: 'Коснулись строки', do: (page) => page.evaluate(() => {
        const { row, put, ic, pic, m } = V;
        put(row, { title: 'GEAR OIL CHANGE', sub: 'ATF WS · 7 л <span class="v-warn">· нет на полке</span>', hold: false, right: `<span style="color:var(--app-label-3);padding-right:14px">${ic('up', 20)}</span>`,
          below: `<div style="padding:0 16px 16px 0;display:grid;gap:12px"><img src="${pic()}" style="width:100%;height:110px;object-fit:cover;border-radius:14px;display:block"><div class="v-seg"><b class="on">Мы сами</b><b>На стороне</b></div><div class="v-g"><span class="v-field" style="flex:1"><span class="v-dim" style="font-size:15px;margin-right:auto">Клиенту</span>300<i>.00</i></span><button class="v-chip v-on">${ic('ok', 17)} Дальше</button></div></div>` });
      }) }],
    },
  ],
};
