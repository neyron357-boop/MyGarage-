/*
 * Доска ПК для «10 вариантов» №4 и №5 (31/12/2026): демо приложения — шесть машин, на настоящей доске их больше, и
 * много «Нужна цена» и «Сказать цену». Здесь — 28 придуманных машин (машины, работы, владельцы, номера, дни и суммы — выдуманные; с его снимка не брать ничего), через сервисы приложения.
 * Язык экрана — английский, как на ПК у владельца.
 */
const CARS = [
  // [make, model, year, plate code, number, whose, days ago, own photo, lines, what]  — a line: [name, price AED | 0 when it has none, kind]
  ['Toyota', 'Yaris', 2016, 'F', '41873', '', 5, 1, [['CABIN FILTER', 0], ['WHEEL BEARING', 0]]],
  ['Kia', 'Sportage', 2015, 'R', '20418', 'Victor Hale', 19, 1, [['WHEEL BALANCING', 70, 'l'], ['AC CHECK', 120, 'l'], ['TIE ROD ENDS', 0], ['DOOR HANDLE', 0], ['BRAKE SHOES', 0]]],
  ['Suzuki', 'Swift', 2022, 'X', '31590', '', 2, 0, [['RADIATOR FLUSH', 0, 'l']]],
  ['Mazda', 'CX-5', 2017, 'D', '52207', 'Nadia Karim', 4, 1, [['INJECTOR CLEANING', 0, 'l']]],
  ['Hyundai', 'Staria', 2022, 'C', '60331', 'Blue Palm Trading LLC', 11, 0, [['TOWING', 220, 'l'], ['TURBO REPAIR', 0, 'l']]],
  ['Nissan', 'Altima', 2014, '', '', '', 5, 0, [['TYRE ROTATION', 90, 'l'], ['SPARK PLUGS', 310], ['WIPER BLADES', 0], ['SIDE MIRROR LEFT', 0], ['RADIATOR CAP', 0]]],
  ['Toyota', 'Camry', 2019, 'N', '73915', 'Steven Cole', 7, 1, [['WHEEL ALIGNMENT', 130, 'l'], ['REAR SHOCK ABSORBERS', 740], ['ENGINE MOUNTING', 390]]],
  ['Lexus', 'IS', 2016, '', '', '', 2, 0, [['HORN', 110], ['FUEL FILTER', 95], ['HAND BRAKE CABLE', 175]]],
  ['Jeep', 'Wrangler', 2021, 'T', '18846', 'Leila Nasser', 6, 0, [['SIDE STEP', 1150]]],
  ['BMW', 'X5', 2020, 'E', '27754', 'Peter Novak', 16, 0, [['WATER PUMP', 1240], ['THERMOSTAT', 360], ['DRIVE BELT', 185], ['LABOUR', 420, 'l']]],
  ['Mitsubishi', 'Lancer', 2015, 'H', '90162', 'Joel Santos', 14, 0, [['STEERING RACK', 1380], ['STEERING OIL', 85], ['LABOUR', 350, 'l']]],
  ['Mitsubishi', 'Lancer', 2017, 'Q', '36028', 'Omar Said', 12, 0, [['RADIATOR', 670], ['RADIATOR HOSES', 140], ['LABOUR', 260, 'l']]],
  // with the customer: a quote sent
  ['Toyota', 'Hilux', 2021, 'J', '82640', 'Maria Lopez', 8, 0, [['LEAF SPRING', 520], ['SPRING BUSHES', 160]], 'sent'],
  ['Ford', 'Edge', 2016, 'U', '15507', 'Tariq Nabil', 8, 1, [['OXYGEN SENSOR', 460], ['IGNITION COIL', 275]], 'sent'],
  ['Nissan', 'Patrol', 2018, 'P', '75190', 'Helen Ward', 9, 1, [['CYLINDER HEAD REPAIR', 2650, 'l'], ['ENGINE OIL SERVICE', 310], ['GASKET SET', 1190]], 'sent'],
  ['Hyundai', 'Tucson', 2019, 'G', '44381', 'Green Oasis FZE', 1, 0, [['BRAKE DISCS FRONT', 540], ['BRAKE PADS FRONT', 260]], 'sent'],
  ['Suzuki', 'Vitara', 2018, 'B', '53276', 'Ivan Petrov', 5.5, 1, [['STARTER MOTOR', 640]], 'refused'],
  // with a supplier: a price asked
  ['Ford', 'Transit', 2017, 'V', '38415', 'Sam Wilson', 1.5, 0, [['ENGINE OIL SERVICE', 280, 'l'], ['FUEL PUMP', 0], ['CLUTCH CABLE', 0]], 'asked'],
  // with the mechanics
  ['Toyota', 'Land Cruiser', 2016, 'A', '66302', 'Hassan Jaber', 2, 1, [['TIMING CHAIN KIT', 2400], ['LABOUR', 900, 'l']], 'work'],
  ['Toyota', 'Hiace', 2019, 'V', '54073', 'Blue Palm Trading LLC', 1, 0, [['CLUTCH KIT', 1250], ['LABOUR', 450, 'l']], 'work'],
  ['Ford', 'Explorer', 2018, 'L', '29961', 'Dana White', 3, 0, [['WATER PUMP', 780], ['COOLANT', 90], ['LABOUR', 350, 'l']], 'work'],
  ['Lexus', 'ES', 2015, 'C', '11834', 'Yousef Amin', 0.3, 0, [], 'look'],
  ['Kia', 'Sorento', 2020, 'N', '67720', 'Irina Volkova', 0.1, 0, [], 'look'],
  // invoiced, the money due — «Все» leaves them out
  ['Toyota', 'Corolla', 2020, 'P', '83312', 'Adam Fox', 2, 0, [['FRONT SHOCK ABSORBERS', 860], ['LABOUR', 240, 'l']], 'pay'],
  ['Nissan', 'Sunny', 2017, 'R', '22915', 'Rita Gomes', 1, 0, [['BATTERY', 320]], 'pay'],
  // not here yet
  ['Hyundai', 'Creta', 2022, 'Q', '50648', 'Victor Lang', 0.5, 0, [], 'away'],
  ['Toyota', 'Fortuner', 2018, 'Z', '19077', 'Green Oasis FZE', 1, 0, [], 'away'],
  ['Ford', 'Ranger', 2021, 'X', '70459', 'Paul Meyer', 2, 0, [['DIESEL FILTER', 220]], 'request'],
];

async function put(cars) {
  const { db } = await import('/src/db/db.ts');
  const { runAt } = await import('/src/domain/dates.ts');
  const { checkIn } = await import('/src/services/orders.ts');
  const { addItem, sendVersion } = await import('/src/services/estimate.ts');
  const { approveAll, refuseAll, archiveJob } = await import('/src/services/flow.ts');
  const { quickInvoice } = await import('/src/services/money.ts');
  const { setCover } = await import('/src/services/cover.ts');
  const { stockCarSrc } = await import('/src/ui/StockCar.tsx');
  const { muteLocalWrites } = await import('/src/db/syncHooks.ts');
  /** A photo of its own: the model's picture seen close and a little aslant, as a phone takes it at the car. */
  const near = async (src, k) => {
    const img = await createImageBitmap(await (await fetch(src)).blob());
    const c = new OffscreenCanvas(960, 540);
    const g = c.getContext('2d');
    g.translate(480, 270);
    g.rotate((k % 2 ? 1 : -1) * 0.05);
    g.scale(1.9, 1.9);
    const s = Math.max(960 / img.width, 540 / img.height);
    g.filter = 'brightness(.82) contrast(1.08) saturate(.85)';
    g.drawImage(img, (-img.width * s) / 2 - (k % 2 ? 150 : -130), (-img.height * s) / 2 - 50, img.width * s, img.height * s);
    return new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })], 'car.jpg', { type: 'image/jpeg' });
  };
  await muteLocalWrites(async () => {
    for (const o of await db.orders.toArray()) if (o.stage !== 'closed' && o.stage !== 'delivered' && o.stage !== 'cancelled') await archiveJob(o.id, true);
    const sup = (await db.suppliers.toArray())[0];
    let k = 0;
    // The oldest first: the board puts what moved last on top.
    for (const [make, model, year, code, number, name, days, own, lines, how] of [...cars].sort((a, z) => z[6] - a[6])) {
      k++;
      const ago = (d) => new Date(Date.now() - d * 86400e3).toISOString();
      const away = how === 'away';
      const o = await runAt(ago(days + 0.1), () =>
        checkIn({ plate: { emirate: 'DXB', code, number }, make, model, year, name, phone: name ? `050 100 ${1000 + k}` : '', docLanguage: 'en', complaint: how === 'look' ? 'Noise from the engine' : away ? 'Service' : '', arrivedNow: !away, ...(away ? { bookedFor: new Date(Date.now() + k * 5400e3).toISOString() } : {}) }),
      );
      const company = / (LLC|FZE)$/.test(name);
      if (company) await db.customers.update(o.customerId, { type: 'company', companyName: name, consent: 'ask' });
      if (own) await setCover(o.vehicleId, await near(stockCarSrc(make, model), k), o.id);
      const ids = [];
      await runAt(ago(days), async () => {
        for (const [title, price, kind] of lines) ids.push((await addItem(o.id, { kind: kind === 'l' ? 'labor' : 'part', block: 'A', titleEn: title, unitPriceFils: price * 100, ...(price ? { pricedAt: ago(days) } : {}) })).id);
        if (how === 'sent' || how === 'refused') await sendVersion(o.id, { via: 'whatsapp' });
        if (how === 'work' || how === 'pay') {
          await sendVersion(o.id, { via: 'in_person' });
          await approveAll(o.id);
        }
        if (how === 'pay') await quickInvoice(o.id);
      });
      if (how === 'refused') await runAt(ago(days), () => refuseAll(o.id));
      if (how === 'request') await db.orders.update(o.id, { boardTab: 'request' });
      if (how === 'asked')
        await db.orders.update(o.id, { asks: ['a', 'b', 'c', 'd', 'e'].map((x, i) => ({ id: x, supplierId: i ? `${sup.id}-${i}` : sup.id, phone: '97143334455', at: ago(days), items: ids.slice(1), text: '', via: 'server', ...(i ? {} : { replies: [{ id: 'r', at: ago(1), text: 'checking', lines: 0 }] }) })) });
      // (The first card of his board: something was done on it a moment ago.)
      if (number === '41873') await db.orders.update(o.id, { updatedAt: new Date().toISOString() });
      if (k % 9 === 4) await db.orders.update(o.id, { promisedReadyAt: new Date(Date.now() + 6 * 3600e3).toISOString() });
    }
  });
}

/**
 * For the options: the cars of the board as the page shows them (`V.cars`, in its order — the card, the facts the app itself reads: status,
 * lines, sums, days), and small pieces — signs, a plate, a photo, a pill. Put into the page once, before an option.
 */
async function tools() {
  const { db } = await import('/src/db/db.ts');
  const { loadOrderBundle } = await import('/src/services/orders.ts');
  const { statusOf } = await import('/src/services/flow.ts');
  const { itemAmounts } = await import('/src/domain/items.ts');
  const make = (html) => {
    const t = document.createElement('div');
    t.innerHTML = html.trim();
    return t.firstElementChild;
  };
  const m = (fils) => {
    const [a, b] = (Math.abs(fils) / 100).toFixed(2).split('.');
    return `${fils < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i>`;
  };
  const S = (d, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const icon = {
    plus: S('<path d="M12 5v14M5 12h14"/>'), send: S('<path d="M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.500a.55.55 0 0 1 0-1z"/>'), ok: S('<path d="m5 12 5 5L20 7"/>'), go: S('<path d="m9 6 6 6-6 6"/>', 16),
    down: S('<path d="m6 9 6 6 6-6"/>', 16), x: S('<path d="M18 6 6 18M6 6l12 12"/>', 16), find: S('<circle cx="10" cy="10" r="6"/><path d="m21 21-6-6"/>'), truck: S('<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3V6h10v11M9 17h6M13 9h5l3 4v4h-2"/>'),
    chat: S('<path d="m3 21 1.7-4.3A8.5 8.5 0 1 1 8 20z"/>'), call: S('<path d="M5 4h4l2 5-2.5 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'), clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', 15),
    dots: S('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'), pdf: S('<path d="M14 3v5h5M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/>'), wrench: S('<path d="M7 10h3V7L6.5 3.500a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z"/>'),
    back: S('<path d="m15 6-6 6 6 6"/>', 16), user: S('<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>'), cam: S('<path d="M5 7h2l2-2h6l2 2h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/>'),
  };
  const cars = [];
  for (const el of document.querySelectorAll('.dcard')) {
    const b = await loadOrderBundle(el.dataset.card);
    const st = statusOf(b);
    const live = b.items.filter((i) => i.kind !== 'discount' && i.approvalState !== 'declined' && i.approvalState !== 'cancelled');
    const lines = live.map((i) => ({ id: i.id, name: i.titleEn, sum: itemAmounts(i).gross, kind: i.kind }));
    const hours = (Date.now() - Date.parse(st.since)) / 3600e3;
    const img = el.querySelector('.dcard-pic img');
    const c = b.customer;
    cars.push({
      el, id: b.order.id, no: b.order.number, st, kind: st.kind, tab: st.tab, late: st.late, hours, days: Math.max(0, Math.floor(hours / 24)),
      time: st.kind === 'coming' ? el.querySelector('.dstep-time').textContent : hours < 1 ? `${Math.round(hours * 60)} min` : hours < 48 ? `${Math.round(hours)} h` : `${Math.floor(hours / 24)} d`,
      word: el.querySelector('.dstep-name').textContent, pill: el.querySelector('.dstep').outerHTML, name: el.querySelector('.dcard-name').textContent, who: (c.type === 'company' && c.companyName) || c.name || '',
      year: b.vehicle.year, plate: b.vehicle.plate.number ? el.querySelector('.dcard-sub > :first-child').outerHTML : '', number: b.vehicle.plate.number, src: img?.src ?? '', own: !!img?.src.startsWith('blob:') || !!img?.src.startsWith('data:'),
      lines, open: lines.filter((l) => !l.sum), sum: lines.reduce((s, l) => s + l.sum, 0), what: b.order.complaint, due: b.order.promisedReadyAt,
    });
  }
  cars.sort((a, z) => Number(a.el.style.order || 990) - Number(z.el.style.order || 990));
  const pic = (c, w, h, r = 8) => (c.src ? `<img src="${c.src}" style="width:${typeof w === 'number' ? `${w}px` : w};height:${h}px;border-radius:${r}px;object-fit:cover;display:block;flex-shrink:0" alt="">` : `<b style="width:${typeof w === 'number' ? `${w}px` : w};height:${h}px;border-radius:${r}px;background:var(--app-fill);display:block;flex-shrink:0"></b>`);
  // Invoiced and not paid: «Все» leaves them out, only «Customer» has them.
  const { stockCarSrc } = await import('/src/ui/StockCar.tsx');
  const pay = [];
  for (const o of await db.orders.toArray()) {
    if (o.archivedAt || cars.some((c) => c.id === o.id)) continue;
    const b = await loadOrderBundle(o.id);
    if (statusOf(b).kind === 'waitPay') pay.push({ kind: 'waitPay', name: `${b.vehicle.make} ${b.vehicle.model}`, who: b.customer.name, number: b.vehicle.plate.number, src: stockCarSrc(b.vehicle.make, b.vehicle.model), sum: b.invoices.reduce((s, i) => s + i.totalFils, 0) });
  }
  const sum = (list) => list.reduce((s, c) => s + c.sum, 0);
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:14px;line-height:1.35;color:var(--mantine-color-text)} .v i{font-style:normal;font-size:.76em;color:var(--app-label-2)} .v button{border:0;font:inherit;color:inherit;background:none;padding:0;text-align:start;cursor:pointer}
    .v p{margin:0} .v b{font-weight:600} .v-row{display:flex;align-items:center;gap:8px;min-width:0} .v-sp{justify-content:space-between} .v-dim{color:var(--app-label-2)} .v-s{font-size:12px} .v-clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .v-card{background:var(--app-card);border-radius:12px;box-shadow:0 0 0 1px color-mix(in srgb,var(--mantine-color-text) 10%,transparent),0 1px 2px rgb(0 0 0/.04);overflow:hidden} .v .v-btn{height:34px;padding:0 14px;border-radius:17px;background:var(--app-fill);font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;flex-shrink:0}
    .v .v-ink{background:#1c1c1e;color:#fff} .v .v-round{width:34px;height:34px;border-radius:17px;background:var(--app-fill);display:inline-grid;place-items:center;flex-shrink:0} .v-red{color:#c4001a} .v-green{color:#1e7b3a} .v-num{font-variant-numeric:tabular-nums} .v-line{border-top:1px solid color-mix(in srgb,var(--mantine-color-text) 9%,transparent)}
    .v-h{font-size:15px;font-weight:600} .v-in{height:34px;border-radius:9px;background:#fff;box-shadow:inset 0 0 0 1.500px #1c1c1e;display:inline-flex;align-items:center;justify-content:flex-end;padding:0 10px;font-weight:600;font-variant-numeric:tabular-nums} .v-in::after{content:'';width:1.500px;height:17px;background:#1c1c1e;margin-left:2px} .v-in0{box-shadow:inset 0 0 0 1px #c7c7cc;color:var(--app-label-2);font-weight:400} .v-in0::after{display:none}`;
  document.head.append(css);
  const grid = document.querySelector('.dboard-grid');
  const n0 = (fils) => Math.round(fils / 100).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  /** Every card redrawn by `fn`, in its place. */
  const swap = (fn, cols) => {
    if (cols) grid.style.gridTemplateColumns = cols;
    for (const c of cars) {
      const el = make(fn(c));
      el.classList.add('v');
      el.style.order = c.el.style.order;
      c.el.replaceWith(el);
      c.el = el;
    }
  };
  /** The one step of a car, in a word: what its status asks for — mine (`my`) or somebody else's. */
  const step = (c) => {
    const n = c.open.length;
    const lost = !c.who;
    return { needPrice: [`Set ${n} price${n > 1 ? 's' : ''}`, 'plus', 1], tellPrice: lost ? ['Add phone', 'call', 1] : [`Send · ${m(c.sum).replace(/<\/?i>/g, '')}`, 'send', 1], waitAnswer: ['Remind', 'chat', 0], waitPrice: ['0 of 5 prices', 'truck', 0], inspect: ['Add lines', 'plus', 0], work: ['Finish', 'ok', 0], coming: ['Arrived', 'ok', 0], waitPay: ['Take payment', 'ok', 1], refused: ['Return the car', 'ok', 0] }[c.kind] ?? ['Open', 'go', 0];
  };
  /** A whole screen drawn anew at the right of the menu. */
  const screen = (html, bg = 'var(--app-canvas,#f2f2f7)') => {
    document.querySelector('.v-screen')?.remove();
    const el = make(`<div class="v v-screen" style="position:fixed;z-index:50;left:82px;top:0;right:0;bottom:0;padding:18px 28px 0 22px;background:${bg};overflow:hidden">${html}</div>`);
    document.body.append(el);
    return el;
  };
  const old = (list) => [...list].sort((a, z) => z.hours - a.hours);
  const mine = { need: old(cars.filter((c) => c.kind === 'needPrice')), tell: old(cars.filter((c) => c.kind === 'tellPrice' && c.tab === 'me')) };
  const others = cars.filter((c) => c.tab !== 'me');
  const short = (c) => c.word.replace(/ · .*/, '');
  window.V = { pay, screen, old, mine, others, short, cars, n0, swap, step, make, m, icon, pic, sum, grid, bar: document.querySelector('.dboard-bar'), by: (...kinds) => cars.filter((c) => kinds.includes(c.kind)), car: (number) => cars.find((c) => c.number === number), S };
}

module.exports = {
  CARS,
  tools,
  put,
  /** These cars first, in this order (their numbers; '' — the Lexus without one) — «Сейчас» and every option alike. */
  first: (numbers) => (page) =>
    page.waitForSelector('.dcard').then(() => page.waitForTimeout(1200)).then(() =>
      page.evaluate((list) => {
        for (const el of document.querySelectorAll('.dcard')) {
          const t = el.innerText;
          const i = list.findIndex((n) => (n ? t.includes(n) : t.includes('No plate') && t.includes('Lexus IS')));
          el.style.order = i < 0 ? 990 : (i + 1) * 10;
        }
      }, numbers),
    ),
  /** The board as he has it: English, «Карточки», the menu folded. */
  async seed(page) {
    await page.evaluate(() => {
      localStorage.setItem('mygarage.lang', 'en');
      localStorage.setItem('mygarage.deskBoard', JSON.stringify({ mode: 'cards', important: [], pinned: [], looks: 3 }));
    });
    await page.evaluate(put, CARS);
  },
};
