/*
 * №32 — заказ, лист «Поставщики»: детали, кому, уже спрошенные, робот, «Отправить», «Позже».
 * Собрать: cd app && npm run variants -- ../docs/design/variants/2027-01-01-32.cjs   Машина, клиент, магазины и цены — придуманные.
 * `madeJob`, `playWa`, `kit` берут и соседние описания: №33 (лист «Заказать») и №41 (плитки под строками).
 */
let job = '';

/**
 * A made-up job. `ask` — no prices yet, three shops asked yesterday: one gave prices, one has none, one is silent.
 * `buy` — priced, the quote with the customer since the morning. `tiles` — priced, the quote not sent.
 */
async function madeJob(page, stage) {
  return page.evaluate(async (stage) => {
    const { db, uid } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem, updateItem, sendVersion } = await import('/src/services/estimate.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const at = (h, f) => runAt(ago(h), f);
    await db.settings.update('main', { cashStartFils: 12000 });
    await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Hamid' }, on: false });
    const shop = (id, name, n, more) => { const phone = `+9715077700${n}`; return { id, name, phone, whatsapp: phone, waBy: 'hand', createdAt: ago(3000), ...more }; };
    await db.suppliers.bulkPut([
      shop('k-gulf', 'Crescent Korean Parts', '01', { reliability: 5, makes: ['Kia', 'Hyundai'] }),
      shop('k-seoul', 'Hanbit Spare Parts', '02', { reliability: 4, makes: ['Kia'] }),
      shop('k-tariq', 'Blue Dune Auto Parts', '03', { reliability: 3, makes: ['Kia', 'Nissan'] }),
      shop('k-bahr', 'Pearl Coast Auto Parts', '04', { reliability: 5, makes: ['Kia', 'Hyundai'] }),
      shop('k-hanil', 'Morning Star Korean Parts', '05', { reliability: 4, makes: ['Kia'] }),
      shop('k-rose', 'Sand Rose Spare Parts', '06', { reliability: 3, makes: ['Kia', 'Toyota'] }),
      shop('k-nour', 'Silver Anchor Parts', '07', { makes: ['Hyundai', 'Kia'] }),
    ]);
    // (how they answered before: the sheet says «отвечает за ~8 мин»)
    const fact = (n, min, no = 0) => ({ id: `9715077700${n}@c.us`, phone: `9715077700${n}`, turns: [1, 2, 3, 4].map((k) => ({ t: Date.now() - k * 9 * 86400e3, r: min * 60, ...(k > no ? { p: 1 } : { na: 1 }), mk: ['Kia'] })), studiedAt: ago(1), updatedAt: ago(1) });
    await db.chatFacts.bulkPut([fact('01', 8), fact('02', 15, 2), fact('04', 6), fact('05', 12), fact('06', 25)]);
    const kia = { make: 'Kia', model: 'Sportage', year: 2019 };
    // (bought before for the same model: why it is a good one)
    const was = await at(24 * 40, () => checkIn({ plate: { emirate: 'DXB', code: 'R', number: '20417' }, ...kia, name: 'Omar Siddiq', phone: '050 700 5511', docLanguage: 'en', complaint: '', arrivedNow: true }));
    const old = await at(24 * 40, () => addItem(was.id, { kind: 'part', block: 'A', titleEn: 'SHOCK ABSORBER', unitPriceFils: 42000 }));
    await updateItem(old.id, { supplierId: 'k-bahr', costPriceFils: 31000, procurementStatus: 'received', orderedAt: ago(24 * 39) });
    const o = await at(30, () => checkIn({ plate: { emirate: 'DXB', code: 'N', number: '58213' }, ...kia, name: 'Nadia Farouk', phone: '050 700 3344', docLanguage: 'en', complaint: 'Knocking from the front', arrivedNow: true }));
    const id = o.id;
    const priced = stage !== 'ask';
    const ids = {};
    const line = async (key, titleEn, kind, sell, qty = 1, more) => {
      const i = await addItem(id, { kind, block: 'A', titleEn, qty, unitPriceFils: sell * 100 });
      if (more) await updateItem(i.id, more);
      ids[key] = i.id;
    };
    const of = (who, aed, kind) => ({ id: uid(), supplierId: who, costFils: aed * 100, kind });
    await at(29, async () => {
      await line('arm', 'FRONT LOWER ARM', 'part', priced ? 320 : 0, 1, { offers: [of('k-gulf', 240, 'oem')], ...(priced ? { supplierId: 'k-gulf', costPriceFils: 24000 } : {}) });
      await line('link', 'STABILIZER LINK', 'part', priced ? 60 : 0, 2, { offers: [of('k-gulf', 35, 'aftermarket')], ...(priced ? { supplierId: 'k-gulf', costPriceFils: 3500 } : {}) });
      await line('mount', 'ENGINE MOUNTING', 'part', priced ? 260 : 0, 1, { offers: priced ? [of('k-bahr', 180, 'oem'), of('k-gulf', 210, 'oem')] : [{ id: uid(), supplierId: 'k-seoul', kind: 'aftermarket', na: true }], ...(priced ? { supplierId: 'k-bahr', costPriceFils: 18000 } : {}) });
      await line('labour', 'LABOUR CHARGE', 'labor', 400);
    });
    const three = [ids.arm, ids.link, ids.mount];
    const ask = (who, n, h, said) => ({ id: uid(), supplierId: who, phone: `9715077700${n}`, at: ago(h), items: three, text: '', via: 'chat', ...(said ? { replies: [{ id: uid(), at: ago(h - 0.2), text: said, lines: 1 }] } : {}) });
    // (priced — a fourth one asked later, for the part the first three had no better price of)
    await db.orders.update(id, { asks: [ask('k-gulf', '01', 26, `arm 240 genuine, link 35${priced ? ', mounting 210 genuine' : ''}`), ask('k-seoul', '02', 25.9, 'mounting not available'), ask('k-tariq', '03', 25.8), ...(priced ? [{ ...ask('k-bahr', '04', 25, 'mounting 180 genuine'), items: [ids.mount] }] : [])] });
    if (stage === 'buy') await at(4, () => sendVersion(id, { via: 'whatsapp' }));
    return id;
  }, stage);
}

/** The garage's WhatsApp, as he has it linked — played: nothing leaves the page. */
async function playWa(page) {
  await page.evaluate(async () => {
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    setWaTransport(async (p) => {
      if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0, turns: true };
      if (p === 'chats') return { chats: [], total: 0, unread: 0 };
      if (p === 'messages') return { messages: [], more: false };
      if (p === 'number') return { ok: true, chat: 'x@c.us' };
      if (p === 'outbox') return { items: [] };
      return {};
    });
    await refreshWa();
  });
}

async function open(page) {
  await page.locator('.screen[data-role="top"] .job-lines').first().waitFor();
  await playWa(page);
  await page.waitForTimeout(500);
  await page.locator('.screen[data-role="top"] .add-extras [aria-label="Поставщики"]').evaluate((b) => b.click());
  await page.locator('.ask-sheet [data-ask-asked]').waitFor();
}


/** What every option is made of (put into the page once): the app's own cards, chips and footer, the shops' faces, icons, sums, the time. */
async function kit() {
  const scr = document.querySelector('.screen[data-role="top"]');
  const box = scr.querySelector('.screen-scroll');
  const S = (d, w = 20, sw = 1.9) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const icon = {
    ok: S('<path d="m5 12 5 5L20 7"/>', 18, 2.2), go: S('<path d="m9 6 6 6-6 6"/>', 17, 2.1), down: S('<path d="m6 9 6 6 6-6"/>', 16, 2.1), x: S('<path d="M18 6 6 18M6 6l12 12"/>', 18, 2), plus: S('<path d="M12 5v14M5 12h14"/>', 20, 2),
    send: S('<path d="M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.5a.55.55 0 0 1 0-1L21 3"/>', 18), clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 20), cam: S('<path d="M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/>', 20),
    truck: S('<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3V6a1 1 0 0 1 1-1h9v12m-4 0h6m4 0h2v-6h-8m0-5h5l3 5"/>', 20), cart: S('<circle cx="6" cy="19" r="2"/><circle cx="17" cy="19" r="2"/><path d="M17 17H6V3H4M6 5l14 1-1 7H6"/>', 20), off: S('<circle cx="12" cy="12" r="9"/><path d="m9 15 6-6"/><path d="M9.5 9.5v.01M14.5 14.5v.01" stroke-width="2.6"/>', 20),
    owner: S('<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4M15 19l2 2 4-4"/>', 20), user: S('<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/>', 20), wrench: S('<path d="M7 10h3V7L6.5 3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z"/>', 20), card: S('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h.01M11 15h2"/>', 20), search: S('<circle cx="10" cy="10" r="7"/><path d="m21 21-6-6"/>', 18),
    ticks: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 12 5 5L22 7M2 12l5 5M12 12l5-5"/></svg>',
  };
  const m = (n, c) => { const [a, b] = Math.abs(n).toFixed(2).split('.'); return `<span class="v-n"${c ? ` style="${c}"` : ''}>${n < 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}<i>.${b}</i></span>`; };
  const make = (html) => { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstElementChild; };
  const who = { ck: ['CK', '#ffdbe3', '#b01f3c', 'Crescent Korean'], hs: ['HS', '#dedcfa', '#4341a3', 'Hanbit'], bd: ['BD', '#ffe9cc', '#8a4b00', 'Blue Dune'], pc: ['PC', '#d6ebf7', '#175f85', 'Pearl Coast'], ms: ['MS', '#dcf3e2', '#1b6b33', 'Morning Star'], aq: ['AQ', '#f0e2f8', '#77358f', 'Al Quoz'], sr: ['SR', '#e5e5ea', '#48484a', 'Sand Rose'] };
  const face = (k, w = 40, ring = '') => `<span class="v-face" style="width:${w}px;height:${w}px;font-size:${Math.round(w * 0.36)}px;background:${who[k][1]};color:${who[k][2]};${ring ? `box-shadow:0 0 0 2px var(--app-card),0 0 0 4px ${ring};` : ''}">${who[k][0]}</span>`;
  const tick = (on) => (on ? `<span class="v-tick v-on">${icon.ok.replace(/18/g, '14')}</span>` : '<span class="v-tick"></span>');
  const at = (min) => new Date(Date.now() + 4 * 3600e3 + min * 60e3).toISOString().slice(11, 16);
  const chip = (word, on, more = '') => `<button type="button" class="chip" ${on ? 'data-active="true"' : ''} style="${more}">${word}</button>`;
  /** The sheet keeps its frame, its handle and ×; what is in it — the option's own. */
  const sheet = (title, html, foot = '') => {
    const c = document.querySelector('.mantine-Modal-content');
    const body = c.querySelector('.mantine-Modal-body');
    for (const x of body.children) if (!x.classList.contains('v')) x.style.display = 'none';
    body.querySelector(':scope > .v')?.remove();
    if (title) c.querySelector('.mantine-Modal-title').innerHTML = title;
    body.append(make(`<div class="v">${html}${foot ? `<div class="sheet-footer v-foot">${foot}</div>` : ''}</div>`));
    c.scrollTop = 0; body.scrollTop = 0;
    return body.lastElementChild;
  };
  /** No sheet: the job itself. */
  const bare = () => {
    for (const l of scr.querySelectorAll('.job-lines')) l.replaceWith(l.cloneNode(true));
    document.querySelector('.ask-sheet, .buy-sheet')?.closest('.mantine-Modal-root').style.setProperty('display', 'none'); scr.querySelector('.screen-dim')?.style.setProperty('display', 'none'); };
  const row = (t) => [...scr.querySelectorAll('.job-lines .list-row')].find((r) => r.querySelector('[data-line]')?.textContent.startsWith(t) || r.textContent.includes(t));
  const wrap = (el, list) => { let x = el; while (x.parentElement && x.parentElement !== list) x = x.parentElement; return x; };
  window.V = { scr, box, icon, m, make, who, face, tick, at, chip, sheet, bare, row, wrap, S };
  const css = document.createElement('style');
  css.textContent = `.v,.v *{box-sizing:border-box} .v{font-size:16px;line-height:1.3;color:var(--mantine-color-text)} .v i{font-style:normal;font-size:.76em;color:var(--app-label-2)} .v-n{font-variant-numeric:tabular-nums;white-space:nowrap}
    :where(.v button:not(.chip)){font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0} .v .chip{font-size:15px;white-space:nowrap;flex-shrink:0}
    .v-card{background:var(--app-card);border-radius:var(--radius-group,22px);overflow:hidden} .v-card+.v-card{margin-top:10px}
    .v-r{position:relative;display:flex;align-items:center;gap:12px;min-height:58px;padding:8px 16px;width:100%;text-align:left} .v-r+.v-r::before{content:'';position:absolute;left:var(--v-in,64px);right:0;top:0;height:.5px;background:var(--app-hairline)}
    .v-b{flex:1;min-width:0} .v-t{font-weight:600;font-size:16px;overflow:hidden;text-overflow:ellipsis} .v-s{font-size:13px;color:var(--app-label-2);margin-top:1px;line-height:1.35}
    .v-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-size:15px;font-weight:600;margin:16px 4px 8px} .v-h:first-child{margin-top:0} .v-h span{font-weight:400;font-size:13px;color:var(--app-label-2)}
    .v-face{border-radius:50%;display:inline-grid;place-items:center;font-weight:700;flex-shrink:0;letter-spacing:-.01em} .v-tick{width:22px;height:22px;border-radius:11px;border:1.6px solid var(--app-label-3);display:grid;place-items:center;flex-shrink:0} .v-on{background:#1c1c1e;border-color:#1c1c1e;color:#fff}
    .v .v-main{height:52px;border-radius:26px;background:#1c1c1e;color:#fff;font-weight:600;font-size:17px;flex:1;display:flex;align-items:center;justify-content:center;gap:9px;white-space:nowrap;width:100%} .v .v-two{height:52px;border-radius:26px;background:#e5e5ea;font-weight:600;font-size:17px;padding:0 20px;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap;flex-shrink:0}
    .v .v-round{width:52px;height:52px;border-radius:26px;background:#e5e5ea;display:grid;place-items:center;flex-shrink:0} .v .v-pill{height:44px;padding:0 16px;border-radius:22px;background:var(--app-fill);font-weight:600;font-size:15px;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;gap:7px;justify-content:center} .v .v-ink{background:#1c1c1e;color:#fff}
    .v-o{color:#b25e00} .v-g{color:#1e7b3a} .v-d{color:var(--app-label-2)} .v-line{height:.5px;background:var(--app-hairline)} .v-f{display:flex;align-items:center;gap:8px} .v-foot{margin-top:16px!important} .v-i{width:36px;height:36px;border-radius:10px;background:var(--app-fill);display:grid;place-items:center;flex-shrink:0;color:var(--app-label-2)}
    .v-row0{display:flex;gap:8px;overflow:hidden;margin-inline:-20px;padding-inline:20px}`;
  document.head.append(css);
}

const Q = (f) => async (page) => { await page.evaluate(f); };

module.exports = {
  n: 32,
  title: 'Лист «Поставщики»',
  page: 'Заказ · запрос цены магазинам',
  get route() { return `/orders/${job || 'new'}`; },
  el: '.ask-sheet',
  seed: async (page) => { job = await madeJob(page, 'ask'); },
  open,
  tools: kit,
  madeJob,
  playWa,
  kit,
  now: 'Открывается на тех, кого уже спросили. Кнопка серая, новые магазины ниже экрана.',
  // (with three pages at once the sheet may still be rising after the usual wait)
  wait: 3200,
  cut: { y: 8, h: 828 },
  study: {
    taps: {
      since: 'Счёт с 31/12/2026, два дня — для выводов мало. Считали весь экран заказа, нажатия внутри листа отдельно не видны.',
      items: [
        { what: 'Строка детали', n: 6 },
        { what: '«Цена · N» внизу', n: 3 },
        { what: 'Открыли «Поставщики»', n: 2 },
        { what: '«Спросить ещё»', n: 0 },
      ],
    },
    logic: [
      { bad: 'Трёх уже спросили — лист открывается на них, «Отправить · 0» серая. Новые магазины ниже экрана.', fix: 'Сначала те, кого ещё можно спросить, и сразу живая кнопка.' },
      { bad: 'Магазин дал цену 240.00, а в листе только «ответил». У сказавшего «нет» — такое же зелёное «ответил».', fix: 'Показать сам ответ: цена, «нет» или молчит.' },
      { bad: 'На две детали цена уже есть, но отмечены все три: новым магазинам уйдёт и лишнее.', fix: 'Отмечать только то, на что цены нет.' },
      { bad: '«Лучшие · 3» ставит галочки там, где их не видно. Имена появляются мелким списком внизу.', fix: 'Лица и имена выбранных — сразу перед глазами.' },
    ],
    less: ['Робота рядом с «Отправить» — в «…» заказа: он копирует текст для ИИ, не магазинам.', 'Строки «Главный · На этом заказе · Kia»: хватит звёзд и скорости ответа.', '«Ни одной» у деталей: одно касание снимает строку.', '«Спрошено у 3» у каждой детали: одно и то же три раза.'],
  },
  variants: [
    {
      name: 'Сначала новые', kind: 'look', fixes: [1, 2, 3, 4],
      what: 'Тот же лист, другой порядок. Сверху новые магазины, трое лучших уже отмечены. Уже спрошенные свёрнуты в одну строку с итогом.',
      plus: 'деталь, на которую цена есть, снимается сама, и рядом стоит её лучшая цена.',
      dom: () => {
        const { sheet, face, tick, icon, m } = V;
        const part = (on, name, right) => `<button class="v-r" style="--v-in:50px;min-height:50px">${tick(on)}<span class="v-b v-t" style="${on ? '' : 'font-weight:500;color:var(--app-label-2)'}">${name}</span>${right}</button>`;
        const shop = (k, name, sub, star, on) => `<button class="v-r" style="--v-in:102px;min-height:60px">${tick(on)}${face(k, 40)}<span class="v-b"><span class="v-t" style="display:block;white-space:nowrap">${name}</span><span class="v-s" style="display:block">${sub}</span></span>${star ? `<span class="stars-pill">★ ${star}</span>` : ''}</button>`;
        sheet('', `<div class="v-card">${part(1, 'ENGINE MOUNTING', '<span class="v-s v-o">нет цены</span>')}${part(0, 'FRONT LOWER ARM', m(240))}${part(0, 'STABILIZER LINK × 2', m(35))}</div>
          <div class="v-h">Кому</div><div class="v-card">${shop('pc', 'Pearl Coast', 'отвечает за ~6 мин', 5, 1)}${shop('ms', 'Morning Star Korean', 'отвечает за ~12 мин', 4, 1)}${shop('aq', 'Al Quoz', 'брали у них раньше', 0, 1)}${shop('sr', 'Sand Rose', 'отвечает за ~25 мин', 3, 0)}</div>
          <button class="v-r" style="padding-inline:4px;min-height:52px"><span class="v-b"><span class="v-t" style="display:block">Уже спросили 3</span><span class="v-s" style="display:block"><span class="v-g">цена 1</span> · нет 1 · молчит 1</span></span><span class="v-d">${icon.down}</span></button>`,
          `<div class="v-f"><button class="v-main">${icon.send} По очереди · 3</button><button class="v-round">${icon.clock}</button></div>`);
      },
    },
    {
      name: 'Одна кнопка', kind: 'place', pick: true, fixes: [1, 3, 4], against: '«окно со списками» (v0.82). Список — за словом «Другие».',
      what: 'Низкий лист под большим пальцем. Приложение уже выбрало деталь без цены и троих лучших. Вам — одно касание, дальше само по очереди.',
      plus: 'говорит, к какому часу ждать первый ответ: считает по тому, как быстро магазины отвечали раньше.',
      dom: () => {
        const { sheet, face, icon, at } = V;
        const one = (k, name, t) => `<span style="flex:1;text-align:center;min-width:0">${face(k, 60)}<b style="display:block;font-size:15px;font-weight:600;margin-top:8px;line-height:1.2">${name}</b><span class="v-s">${t}</span></span>`;
        sheet('Спросить цену', `<div class="v-card" style="padding:16px"><div class="v-t" style="font-size:19px;font-weight:700">ENGINE MOUNTING</div><div class="v-s" style="font-size:15px">на остальные две цена уже есть</div>
          <div class="v-line" style="margin:14px 0 16px"></div><div style="display:flex;gap:6px">${one('pc', 'Pearl Coast', '~6 мин')}${one('ms', 'Morning Star', '~12 мин')}${one('aq', 'Al Quoz', 'брали раньше')}</div></div>
          <div class="v-s" style="text-align:center;font-size:15px;margin-top:14px">Первый ответ — около ${at(6)}<br>молчит 20 мин — спросим следующего</div>`,
          `<div class="v-f"><button class="v-main">${icon.send} По очереди · 3</button><button class="v-two">Другие</button></div>`);
      },
    },
    {
      name: 'Таблица цен', kind: 'look', fixes: [2, 3],
      what: 'Детали — строками, магазины — столбцами. Видно, кто что ответил и где пусто. Лучшая цена в строке чёрная, остальное бледнее.',
      plus: 'касание пустой клетки спрашивает именно этот магазин именно об этой детали.',
      dom: () => {
        const { sheet, face, icon, m } = V;
        const W = 'width:58px;flex-shrink:0;text-align:center';
        const head = (k, sub) => `<span style="${W}">${face(k, 40)}<span class="v-s" style="display:block;margin-top:5px;font-size:12px">${sub}</span></span>`;
        const c = { ask: `<span style="${W}"><button style="width:44px;height:44px;border-radius:14px;border:1.4px dashed var(--app-label-3)!important;color:var(--app-label-2);display:inline-grid;place-items:center">${icon.plus}</button></span>`, no: `<span class="v-s v-o" style="${W};font-size:14px">нет</span>`, wait: `<span class="v-d" style="${W};opacity:.6">${icon.clock}</span>` };
        const sum = (n) => `<b style="${W};font-weight:700;font-size:17px">${n}</b>`;
        const line = (name, sub, cells) => `<div style="position:relative;display:flex;align-items:center;min-height:70px;padding-left:16px;border-top:.5px solid var(--app-hairline)"><span class="v-b"><span class="v-t" style="display:block;font-size:15px;line-height:1.2">${name}</span>${sub ? `<span class="v-s">${sub}</span>` : ''}</span>${cells}</div>`;
        sheet('', `<div class="v-card"><div style="display:flex;align-items:flex-end;padding:16px 0 10px 16px"><span class="v-b v-s" style="font-size:13px">за шт.<br>без VAT</span>${head('ck', 'цена')}${head('hs', 'нет')}${head('bd', 'молчит')}${head('pc', 'новый')}</div>
          ${line('FRONT<br>LOWER ARM', '', sum(240) + c.wait + c.wait + c.ask)}${line('STABILIZER<br>LINK', '× 2', sum(35) + c.wait + c.wait + c.ask)}${line('ENGINE<br>MOUNTING', '', c.wait + c.no + c.wait + `<span style="${W}"><span style="width:44px;height:44px;border-radius:14px;background:#1c1c1e;color:#fff;display:inline-grid;place-items:center">${icon.ok}</span></span>`)}</div>
          <div class="v-card" style="margin-top:12px"><div class="v-r" style="--v-in:16px"><span class="v-b"><span class="v-t" style="display:block">Две детали из трёх</span><span class="v-s">Crescent Korean, без VAT</span></span><b style="font-size:20px">${m(310)}</b></div><div class="v-r" style="--v-in:16px"><span class="v-b"><span class="v-t" style="display:block">Осталось</span><span class="v-s">ENGINE MOUNTING</span></span><span class="v-o" style="font-size:15px;font-weight:600">нет цены</span></div></div>`,
          `<div class="v-f"><button class="v-main">${icon.send} Спросить Pearl Coast</button><button class="v-round">${icon.plus}</button></div>`);
      },
    },
    {
      name: 'Деталь и её магазины', kind: 'look', fixes: [2, 3, 4],
      what: 'Лист собран по деталям. Под каждой — лучшая цена и лица тех, кого спросим именно о ней.',
      plus: 'одним касанием разным магазинам уходят разные детали. Сейчас всем уходит один и тот же список.',
      dom: () => {
        const { sheet, face, icon, m, who } = V;
        const p = (k) => `<span class="v-pill" style="padding:0 14px 0 6px">${face(k, 32)}${who[k][3]}</span>`;
        const add = `<button class="v-pill" style="width:44px;padding:0">${icon.plus}</button>`;
        const card = (name, right, sub, shops) => `<div class="v-card" style="padding:14px 16px 16px"><div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline"><span class="v-t">${name}</span>${right}</div><div class="v-s" style="margin-bottom:12px">${sub}</div><div style="display:flex;flex-wrap:wrap;gap:8px">${shops}${add}</div></div>`;
        sheet('', card('ENGINE MOUNTING', '<span class="v-o" style="font-weight:600;font-size:15px">нет цены</span>', 'Hanbit: нет · двое молчат', p('pc') + p('ms') + p('aq')) + card('FRONT LOWER ARM', `<b>${m(240)}</b>`, 'Crescent Korean · сравнить ещё у', p('ms')) + card('STABILIZER LINK × 2', `<b>${m(35)}</b>`, 'Crescent Korean · хватит', ''),
          `<div class="v-s" style="text-align:center;margin-bottom:10px;font-size:14px">Pearl Coast 1 · Morning Star 2 · Al Quoz 1</div><div class="v-f"><button class="v-main">${icon.send} По очереди · 3</button><button class="v-round">${icon.clock}</button></div>`);
      },
    },
    {
      name: 'Прямо под деталью', kind: 'place', fixes: [1, 3, 4], against: '«чтобы открылось окно со списками» (v0.82). Окно останется за словом «Все».',
      what: 'Листа нет. «Спросить» у детали раскрывает её строку прямо в заказе: трое лучших и кнопка. Остальной заказ на месте.',
      plus: 'выбор запоминается на машину: у следующей детали те же магазины уже отмечены.',
      cut: { y: 196, h: 648 },
      dom: () => {
        const { bare, row, make, face, icon, scr } = V;
        bare();
        const r = row('ENGINE');
        const shop = (k, name, sub) => `<button style="flex:1;min-width:0;text-align:center;position:relative;padding:4px 0">${face(k, 52, '#1c1c1e')}<b style="display:block;font-size:14px;font-weight:600;margin-top:9px;white-space:nowrap">${name}</b><span class="v-s">${sub}</span></button>`;
        r.after(make(`<div class="v" style="padding:10px 14px 16px;background:var(--app-card)"><div style="display:flex;gap:4px">${shop('pc', 'Pearl Coast', '~6 мин')}${shop('ms', 'Morning Star', '~12 мин')}${shop('aq', 'Al Quoz', 'брали')}</div><div class="v-f" style="margin-top:14px"><button class="v-pill v-ink" style="flex:1;height:48px;border-radius:24px;font-size:16px">${icon.send} По очереди · 3</button><button class="v-pill" style="height:48px;border-radius:24px">Все</button></div></div>`));
        const pill = [...r.querySelectorAll('button,span')].find((x) => x.textContent.trim() === 'Спросить' && x.children.length === 0);
        if (pill) pill.textContent = 'Кого?';
        for (const b of scr.querySelectorAll('.sticky-bar button')) if (/Цена/.test(b.textContent)) { b.style.transition = 'none'; b.style.background = '#e5e5ea'; b.style.color = '#1c1c1e'; }
      },
    },
    {
      name: 'Как в WhatsApp', kind: 'look', fixes: [1, 2, 4],
      what: 'Магазины — как чаты: лицо, последние слова, время. Ответ виден сам, открывать переписку не нужно.',
      plus: 'видно, кто прочитал заявку и молчит, а кто её ещё не открывал.',
      dom: () => {
        const { sheet, face, icon } = V;
        const chat = (k, name, words, right) => `<button class="v-r" style="--v-in:76px;min-height:72px">${face(k, 48)}<span class="v-b"><span class="v-t" style="display:block;white-space:nowrap">${name}</span><span class="v-s" style="display:flex;gap:4px;align-items:center;font-size:15px;white-space:nowrap;overflow:hidden">${words}</span></span><span style="text-align:right;flex-shrink:0">${right}</span></button>`;
        const t = (w, b) => `<span class="v-s" style="display:block;margin-bottom:3px">${w}</span>${b}`;
        const blue = `<span style="color:#1f8fd0;display:inline-flex">${icon.ticks}</span>`;
        const ask = `<span class="v-pill" style="height:44px">Спросить</span>`;
        sheet('', `<div class="v-h">Ответы</div><div class="v-card">${chat('ck', 'Crescent Korean', 'arm 240 genuine, link 35', t('вчера', '<b class="v-g" style="font-size:15px">2 цены</b>'))}${chat('hs', 'Hanbit', 'mounting not available', t('вчера', '<span class="v-o" style="font-size:15px;font-weight:600">нет</span>'))}${chat('bd', 'Blue Dune', `${blue} прочитал в 09:20`, t('вчера', '<span class="v-d" style="font-size:15px">молчит</span>'))}</div>
          <div class="v-h">Ещё не спрашивали <span>ENGINE MOUNTING</span></div><div class="v-card">${chat('pc', 'Pearl Coast', 'ответ ~6 мин', ask)}${chat('ms', 'Morning Star', 'ответ ~12 мин', ask)}${chat('aq', 'Al Quoz', 'брали раньше', ask)}</div>`,
          `<button class="v-main">${icon.send} По очереди · 3</button>`);
      },
    },
    {
      name: 'Торг', kind: 'act', cut: { y: 356, h: 488 }, fixes: [2, 3], against: 'магазину уходят новые слова. Сейчас запрос просит только цену и наличие (v1.113).',
      what: 'Цена есть — лист предлагает поторговаться, а не спрашивать заново. Кому и какими словами, видно до отправки.',
      plus: 'другим магазинам уходит вопрос «дадите дешевле?» с вашей лучшей ценой. У кого она, не говорится.',
      dom: () => {
        const { sheet, icon, m, face } = V;
        const part = (name, sub, right) => `<div class="v-r" style="--v-in:16px;min-height:70px"><span class="v-b"><span class="v-t" style="display:block">${name}</span><span class="v-s">${sub}</span></span>${right}</div>`;
        sheet('', `<div class="v-card">${part('FRONT LOWER ARM', `<b style="color:var(--mantine-color-text);font-size:15px">${m(240)}</b> · Crescent Korean`, '<button class="v-pill" id="v-deal">Дешевле?</button>')}${part('STABILIZER LINK × 2', `<b style="color:var(--mantine-color-text);font-size:15px">${m(35)}</b> · Crescent Korean`, '<button class="v-pill">Дешевле?</button>')}${part('ENGINE MOUNTING', '<span class="v-o">нет цены</span>', V.tick(1))}</div>
          <div class="v-h">Кому</div><div class="v-row0">${['pc', 'aq'].map((k) => `<span class="v-pill" style="padding:0 14px 0 6px;background:#e5e5ea">${face(k, 32)}${V.who[k][3]}</span>`).join('')}<button class="v-pill" style="width:44px;padding:0;background:#e5e5ea">${icon.plus}</button></div>`,
          `<button class="v-main">${icon.send} Спросить ENGINE MOUNTING</button>`);
      },
      steps: [{ say: 'Коснулись «Дешевле?» у первой детали', do: Q(() => {
        const { sheet, icon, face } = V;
        sheet('Дешевле 240.00?', `<div class="v-h">Кому</div><div class="v-row0">${['pc', 'aq'].map((k) => `<span class="v-pill" style="padding:0 14px 0 6px;background:#e5e5ea">${face(k, 32)}${V.who[k][3]}</span>`).join('')}<button class="v-pill" style="width:44px;padding:0;background:#e5e5ea">${icon.plus}</button></div>
          <div class="v-h">Что уйдёт</div><div style="background:#d9fdd3;border-radius:18px 18px 4px 18px;padding:12px 14px;margin-left:34px;font-size:16px;line-height:1.4"><b>KIA SPORTAGE 2019</b><br>FRONT LOWER ARM, genuine<br>We have 240 for it. Can you do 200?</div>
          <div class="v-h" style="margin-top:20px">Ваша цель</div><div class="v-f">${V.chip('220', 0)}${V.chip('200', 1)}${V.chip('не писать', 0)}</div>`,
          `<button class="v-main">${icon.send} По очереди · 2</button>`);
      }) }],
    },
    {
      name: 'По одному', kind: 'act', cut: { y: 270, h: 574 }, fixes: [1, 4],
      what: 'Самый смелый. Один магазин на весь лист: вправо — спросить, влево — пропустить. Список не читаете, решаете.',
      plus: 'дважды пропустили магазин для Kia — он сам уходит вниз для этой марки, в карточку лезть не надо.',
      dom: () => {
        window.V8 = (k, name, star, facts, n, got) => {
          const { sheet, face, icon } = V;
          const f = (a, b) => `<div style="display:flex;justify-content:space-between;gap:10px;min-height:40px;align-items:center;border-top:.5px solid var(--app-hairline);font-size:15px"><span class="v-d">${a}</span><b style="font-weight:600;text-align:right">${b}</b></div>`;
          sheet('ENGINE MOUNTING', `<div style="position:relative;padding-top:14px"><div style="position:absolute;left:22px;right:22px;top:0;height:60px;border-radius:24px;background:#fff;opacity:.45"></div><div style="position:absolute;left:11px;right:11px;top:7px;height:60px;border-radius:24px;background:#fff;opacity:.7"></div>
            <div class="v-card" style="position:relative;padding:20px 20px 6px;text-align:center;box-shadow:0 1px 6px rgba(0,0,0,.06)">${face(k, 84)}<div style="font-size:23px;font-weight:700;margin-top:14px;line-height:1.2">${name}</div><div class="v-s" style="font-size:15px;margin:3px 0 12px">${star}</div>${facts.map((x) => f(...x)).join('')}</div></div>
            <div style="display:flex;justify-content:center;gap:44px;margin:18px 0 0"><span style="text-align:center"><button class="v-round" style="width:64px;height:64px;border-radius:32px;background:#fff">${icon.x.replace(/18"/g, '28"')}</button><span class="v-s" style="display:block;margin-top:6px">Пропустить</span></span><span style="text-align:center"><button class="v-round" style="width:64px;height:64px;border-radius:32px;background:#1c1c1e;color:#fff">${icon.ok.replace(/18"/g, '30"')}</button><span class="v-s" style="display:block;margin-top:6px">Спросить</span></span></div>`,
            `<div class="v-f"><span class="v-b v-f" style="gap:10px;min-height:52px">${got.length ? `<span style="display:flex">${got.map((x, i) => `<span style="margin-left:${i ? -10 : 0}px">${face(x, 40)}</span>`).join('')}</span>` : ''}<span class="v-s" style="font-size:15px">${n}</span></span>${got.length ? `<button class="v-two v-ink" style="background:#1c1c1e;color:#fff">${icon.send} По очереди · ${got.length}</button>` : ''}</div>`);
        };
        V8('pc', 'Pearl Coast', '★ 5', [['Отвечает', 'за ~6 мин'], ['Для Sportage', 'брали амортизатор'], ['Kia', 'цену давал 4 раза из 4']], '1 из 7', []);
      },
      steps: [{ say: 'Двое — вправо, третий на экране', do: Q(() => V8('aq', 'Al Quoz', 'без оценки', [['Отвечает', 'пока не знаем'], ['Брали', 'масло 5W-30'], ['Kia', 'цену давал 1 раз']], '3 из 7', ['pc', 'ms'])) }],
    },
    {
      name: 'Мои наборы', kind: 'act', cut: { y: 236, h: 608 }, fixes: [1, 4],
      what: 'Вместо списка — готовые наборы магазинов. Коснулись набора, и все его магазины выбраны.',
      plus: 'наборы собираются сами: кто давал цены на Kia, кто на подвеску. Свой набор можно назвать и оставить.',
      dom: () => {
        window.V9 = (on) => {
          const { sheet, face, tick, icon } = V;
          const set = (name, sub, ks, i) => `<button class="v-r" style="--v-in:50px;min-height:${on < 0 ? 76 : 64}px">${tick(on === i)}<span class="v-b"><span class="v-t" style="display:block">${name}</span><span class="v-s">${sub}</span></span><span style="display:flex;flex-shrink:0">${ks.map((k, j) => `<span style="margin-left:${j ? -5 : 0}px;border-radius:50%;box-shadow:0 0 0 2px var(--app-card)">${face(k, 38)}</span>`).join('')}</span></button>`;
          const names = [['Pearl Coast', 'сейчас'], ['Morning Star', 'через 20 мин'], ['Al Quoz', 'потом']];
          sheet('', `<div class="v-h" style="font-size:16px">ENGINE MOUNTING <span class="v-o">нет цены</span></div><div class="v-card">${set('Kia', 'давали цену чаще всех', ['pc', 'ms', 'aq'], 0)}${set('Подвеска', 'любая марка', ['pc', 'sr'], 1)}${set('Самые быстрые', 'ответ до 12 мин', ['pc', 'ms'], 2)}${on < 0 ? `<button class="v-r" style="--v-in:50px"><span class="v-d" style="width:22px;display:grid;place-items:center">${icon.plus}</span><span class="v-t v-d" style="font-weight:500">Свой набор</span></button>` : ''}</div>
            ${on === 0 ? `<div class="v-h">По очереди</div><div class="v-card">${names.map(([a, b], i) => `<div class="v-r" style="--v-in:54px;min-height:50px"><span class="v-tick ${i ? '' : 'v-on'}" style="width:26px;height:26px;border-radius:13px;font-weight:700;font-size:13px;${i ? 'border:0;background:var(--app-fill)' : ''}">${i + 1}</span><span class="v-b v-t">${a}</span><span class="v-s">${b}</span></div>`).join('')}</div>` : ''}`,
            on === 0 ? `<div class="v-f"><button class="v-main">${icon.send} Начать с Pearl Coast</button><button class="v-round">${icon.clock}</button></div>` : `<button class="v-two" style="width:100%">${icon.search} Найти магазин</button>`);
        };
        V9(-1);
      },
      steps: [{ say: 'Коснулись «Kia» — порядок и кнопка готовы', do: Q(() => V9(0)) }],
    },
    {
      name: 'Пишу сообщение', kind: 'look', fixes: [3, 4],
      what: 'Лист выглядит как само сообщение: сверху — кому, в середине — что уйдёт, снизу — отправить. Ничего не спрятано в «Текст заявки».',
      plus: '«Оригинал», «Копия», «Нужно сегодня» — касанием: слова сами встают в сообщение на английском.',
      dom: () => {
        const { sheet, icon, face, who, chip } = V;
        const to = (k) => `<span class="v-pill" style="padding:0 6px;gap:6px;background:#e5e5ea">${face(k, 32)}${who[k][3]}<span class="v-d" style="display:grid;place-items:center;width:24px">${icon.x.replace(/18"/g, '15"')}</span></span>`;
        sheet('Новая заявка', `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">${to('pc')}${to('aq')}${to('ms')}<button class="v-pill" style="width:44px;padding:0;background:#e5e5ea">${icon.plus}</button></div>
          <div style="background:#efe9e1;border-radius:22px;padding:22px 14px 18px;margin-top:16px"><div style="background:#d9fdd3;border-radius:18px 18px 4px 18px;padding:13px 15px 9px;margin-left:26px;font-size:16px;line-height:1.45"><b>KIA SPORTAGE 2019</b><br><br>1. ENGINE MOUNTING — <span style="background:#bff0b6;border-radius:5px;padding:1px 5px">genuine only</span><br><br>Price and availability please.<br><span style="background:#bff0b6;border-radius:5px;padding:1px 5px">Needed today.</span><br><span style="color:#667781;font-size:13px">подпись мастерской</span><span style="display:flex;justify-content:flex-end;color:#667781;font-size:13px;margin-top:5px">${V.at(0)}</span></div></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">${chip('Оригинал', 1)}${chip('Копия', 0)}${chip('Нужно сегодня', 1)}${chip('＋ Фото', 0)}</div>`,
          `<div class="v-f"><button class="v-main">${icon.send} По очереди · 3</button><button class="v-round">${icon.clock}</button></div>`);
      },
    },
  ],
};
