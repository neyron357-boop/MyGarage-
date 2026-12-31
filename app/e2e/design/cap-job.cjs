/* «Заказ» — the order of the phone: its path, tabs, lines, groups, sheets, history.  node cap-job.cjs <part>…   (ONLY=name,name — only these) */
const { open, launch } = require('./lib.cjs');
const { seed } = require('./cap-job-seed.cjs');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const J = 'src/features/job/';
const TABS = [['.job-tabs [data-tab="main"]', 'phone-job'], ['.job-tabs [data-tab="car"]', 'phone-job-car'], ['.job-tabs [data-tab="notes"]', 'phone-job-notes'], ['.job-tabs [data-tab="expenses"]', 'phone-job-expenses']];
const HEAD = [...TABS, ['.nav-back', 'phone-board'], ['[data-job-status]', 'phone-job-status'], ['.nav-right button[aria-label="Ещё"]', 'phone-job-actions'], ['.job-head-who', 'phone-job-car'], ['.screen .tab-plus', 'phone-add-line'], ['.tab-plus', 'phone-add-line']];
const MAIN = [...HEAD, ['.lg-tabs [data-active="true"]', 'phone-group'], ['.add-extra[aria-label="Скидка на всё"]', 'phone-job-discount'], ['.add-extra[aria-label="Поставщики"]', 'phone-suppliers-ask'], ['.add-extra[aria-label="Заказать"]', 'phone-buy'], ['.add-extra[aria-label="Владельцу"]', 'phone-job-owner']];
const DRAFT = [...MAIN, ['.job-lines .price-tap-row', 'phone-price'], ['.job-lines .list-row .body', 'phone-line'], ['[data-to-client]', 'phone-quote-send'], ['[data-price-missing]', 'phone-price']];
const SOLD = [...MAIN, ['.job-lines .list-row .body', 'phone-line-agreed'], ['[data-done]', 'phone-job-done']];
const SHEET_LINKS = (to) => [['.mantine-Modal-close', to]];

(async () => {
  const parts = process.argv.slice(2);
  const b = await launch();
  for (const part of parts) {
    const p = await open(b, 'phone');
    const j = await seed(p.page);
    const { page } = p;
    page.setDefaultTimeout(6000);
    const job = async (id, tab, ms = 1300) => { if ((await page.evaluate(() => location.hash)).startsWith('#/orders/' + id)) await p.go('#/', 700); await p.go('#/orders/' + id + (tab ? '?tab=' + tab : ''), ms); };
    const line = (id) => p.sel(`[data-line="${id}"]`).first();
    const more = async () => { await p.sel('.nav-right button[aria-label="Ещё"]').click(); await page.locator('[data-job-acts]').waitFor(); await p.wait(550); };
    const tile = async (key) => { await more(); await page.locator(`[data-job-acts] [data-tile="${key}"]`).click(); await p.wait(900); };
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const hold = async (loc, ms = 650) => {
      const x = await loc.boundingBox();
      const at = { x: x.x + Math.min(x.width / 2, 150), y: x.y + x.height / 2 };
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await p.wait(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await p.wait(400);
    };
    /** Closes what is open; «Закрыть без сохранения?» — yes. */
    const shut = async () => {
      for (let i = 0; i < 6; i++) {
        const x = p.sel('[data-pick-cancel]');
        if (await x.count()) { await x.first().click().catch(() => 0); await p.wait(350); }
        const n = await page.locator('.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, .viewer').count();
        if (!n) return;
        const yes = page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Закрыть', exact: true }).locator('visible=true');
        if (await page.getByText('Закрыть без сохранения?').count()) await yes.first().click().catch(() => 0);
        else await page.keyboard.press('Escape');
        await p.wait(450);
      }
    };
    const s = async (name, title, group, o, prep) => {
      if (ONLY.length && !ONLY.includes(name)) return;
      try {
        await shut();
        await prep?.();
        await page.evaluate(() => { const a = document.activeElement; if (a && !a.matches('[data-keep-focus]')) a.blur?.(); });
        await p.wait(200);
        const nested = await page.evaluate((links) => { const all = new Set(links.flatMap(([q]) => [...document.querySelectorAll(q)])); return [...all].filter((e) => { for (let x = e.parentElement; x; x = x.parentElement) if (all.has(x)) return true; return false; }).map((e) => e.className.toString().slice(0, 40)); }, o.links || []);
        if (nested.length) console.log(`WARN ${name}: a link in a link: ${nested.slice(0, 3)}`);
        // an icon whose padding is outside its size (box-sizing: content-box): the serializer drops box-sizing — the same box said the other way
        await page.evaluate(() => { for (const e of document.querySelectorAll('svg')) { const c = getComputedStyle(e); const px = parseFloat(c.paddingLeft) + parseFloat(c.paddingRight); const py = parseFloat(c.paddingTop) + parseFloat(c.paddingBottom); if (c.boxSizing === 'content-box' && px + py > 0) { const w = parseFloat(c.width) + px; const h = parseFloat(c.height) + py; e.style.boxSizing = 'border-box'; e.setAttribute('width', w); e.setAttribute('height', h); e.style.width = w + 'px'; e.style.height = h + 'px'; } } });
        await p.snap(name, { title, group, ...o, code: [].concat(o.code || 'JobPage.tsx').map((f) => (f.includes('/') ? f : J + f)).join(', ') });
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
        await page.screenshot({ path: `${__dirname}/probe-job/fail-${name}.png` }).catch(() => 0);
        await shut().catch(() => 0);
      }
    };
    const ctx = { shut, p, page, j, job, line, more, tile, ev, hold, s, open: open.bind(null, b) };
    if (process.env.PROBE) { await require(process.env.PROBE)(ctx); await p.ctx.close(); continue; }
    if (!PARTS[part]) { console.log('no part', part); continue; }
    await PARTS[part](ctx);
    await p.ctx.close().catch(() => 0);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

const PARTS = {
  /* ---- the path of an order */
  async path({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Путь заказа';
    await s('phone-job-booked', 'Запись — ждём машину', G, { links: MAIN }, () => job(j.booked));
    await s('phone-job-look', 'Осмотр — позиций нет', G, { links: MAIN }, () => job(j.look));
    await s('phone-job-price-missing', 'Нет цен на детали', G, { links: DRAFT, fit: true }, () => job(j.miss));
    await s('phone-job-price', 'Смета готова — сказать цену', G, { links: DRAFT, fit: true }, () => job(j.price));
    await s('phone-job-wait', 'Ждём ответа клиента', G, { links: [...MAIN, ['.job-lines .list-row .body', 'phone-line-wait']], fit: true }, async () => {
      await job(j.wait);
    });
    await s('phone-job', 'Заказ в работе', G, { links: SOLD, fit: true }, () => job(j.work));
    await s('phone-job-new-line', 'В работе — новая позиция', G, { links: DRAFT, fit: true }, async () => {
      j.ids.extra = await ev(async (o) => (await import('/src/services/estimate.ts')).addItem(o, { kind: 'part', block: 'A', titleEn: 'FRONT STABILIZER LINK', qty: 2, unitPriceFils: 9000, costPriceFils: 5500 }).then((x) => x.id), j.work);
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); for (const n of await db.notes.where('orderId').equals(o).toArray()) if (n.ai?.from === 'work') await db.notes.update(n.id, { ai: { ...n.ai, seen: true } }); }, j.work).catch(() => 0);
      await job(j.work);
    });
    await s('phone-job-pay', 'Инвойс готов — к оплате', G, { links: [...MAIN, ['.tab-bar + * button', 'phone-payment']], fit: true }, async () => {
      await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
      await job(j.ready);
    });
    await s('phone-job-out', 'Оплачено — выдать машину', G, { links: MAIN, fit: true }, async () => {
      await ev(async (o) => (await import('/src/services/money.ts')).addPayment(o, { kind: 'payment', method: 'card', amountFils: 39900 }), j.ready);
      await job(j.ready);
    });
    await s('phone-job-debt', 'Уехала — должен', G, { links: MAIN, fit: true }, () => job(j.debt));
    await s('phone-job-closed', 'Закрыт — оплачен', G, { links: MAIN, fit: true }, () => job(j.closed));
  },

  /* ---- «Машина», «Расходы», «Действия», what the head and the bar open */
  async tabs({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Вкладки заказа';
    await s('phone-job-car', 'Вкладка «Машина»', G, { code: ['CarTab.tsx', 'Mulkiya'].slice(0, 1), links: [...HEAD, ['[data-car-row="history"]', 'phone-vehicle'], ['[data-car-row="page"]', 'phone-customer'], ['[data-car-row="driver"]', 'phone-job-driver'], ['[data-car-row="docs"]', 'phone-job-customer-docs'], ['[data-car-row="day"]', 'phone-job-day'], ['[data-car-row="due"]', 'phone-job-due'], ['[data-car-row="complaint"]', 'phone-job-complaint'], ['.odo-chip', 'phone-odometer'], ['.mechanic-chip', 'phone-job-mechanic']], fit: true }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const { shiftDay, dubaiDate } = await import('/src/domain/dates.ts'); await db.orders.update(o, { promisedReadyAt: shiftDay(dubaiDate(), 1) + 'T18:00:00+04:00' }); }, j.work);
      await job(j.work, 'car', 1600);
    });
    await s('phone-job-expenses', 'Вкладка «Расходы»', G, { code: 'JobMoney.tsx', links: HEAD, fit: true }, () => job(j.work, 'expenses', 1600));
    await s('phone-job-expenses-empty', 'Расходов ещё нет', G, { code: 'JobMoney.tsx', links: HEAD }, () => job(j.price, 'expenses', 1400));
    await s('phone-job-actions', 'Лист «Действия»', G, { code: 'JobActions.tsx', links: [['.mantine-Modal-close', 'phone-job'], ['[data-tile="copy"]', 'phone-job-duplicate'], ['[data-tile="remove"]', 'phone-job-delete'], ['[data-tile="refuse"]', 'phone-job-refuse'], ['[data-tile="show"]', 'phone-job-show'], ['[data-tile="remind"]', 'phone-job-remind'], ['[data-tile="select"]', 'phone-job-pick'], ['[data-tile="bin"]', 'phone-job-bin'], ['[data-tile="statement"]', 'phone-job-statement']] }, async () => {
      await job(j.work);
      await more();
    });
    await s('phone-job-actions-closed', '«Действия» закрытого заказа', G, { code: 'JobActions.tsx', links: [['.mantine-Modal-close', 'phone-job-closed'], ['[data-tile="claim"]', 'phone-claim']] }, async () => {
      await job(j.closed);
      await more();
    });
    await s('phone-job-status', 'Чей ход — «Стоит» и причина', G, { code: 'src/features/board/PlaceSheet.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => {
      await job(j.work);
      await p.sel('[data-job-status]').click();
      await p.wait(900);
    });
    await s('phone-job-hold', 'Заказ стоит — ждём деталь', G, { links: MAIN }, async () => {
      await ev(async (o) => (await import('/src/services/flow.ts')).setHold(o, 'part'), j.work);
      await job(j.work);
    });
    await ev(async (o) => (await import('/src/services/flow.ts')).setHold(o, null), j.work);
    await s('phone-job-quick', '«＋» удержать — быстрые действия', G, { links: [['.quick-item', 'phone-quote-send']] }, async () => {
      await job(j.price);
      await hold(page.locator('.tab-plus').last(), 700);
      await p.wait(600);
    });
    await s('phone-job-locked', 'Заказ заблокирован', G, { links: MAIN }, async () => {
      await ev(async (o) => (await import('/src/services/orderLock.ts')).lockOrder(o), j.wait);
      await page.mouse.click(60, 480);
      await p.wait(400);
      await p.go('#/', 600);
      await job(j.wait);
    });
  },
  /* ---- one line */
  async line({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Позиция';
    const L = [['.mantine-Modal-close', 'phone-job-price'], ['[data-line-tool="offers"]', 'phone-line-offers'], ['[data-line-tool="catalogs"]', 'phone-line-catalogs'], ['[data-line-more]', 'phone-line-menu'], ['.line-media-tile[data-kind]', 'phone-photo'], ['[data-line-vat]', 'phone-line-vat'], ['[data-line-off-open]', 'phone-line-off'], ['.chip-find', 'phone-line-supplier']];
    const openLine = async (id, order = j.price) => { await job(order); await line(id).click(); await page.locator('.line-sheet, .mantine-Modal-content').last().waitFor(); await p.wait(1000); };
    await s('phone-line', 'Карточка позиции — запчасть', G, { code: ['LineSheet.tsx', 'PriceBlock.tsx', 'LineDetail.tsx', 'LineMedia.tsx'], links: L, h: 1180 }, () => openLine(j.ids.pads));
    await s('phone-line-vat', 'Как считать VAT', G, { code: 'PriceBlock.tsx', links: L, h: 1180 }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-vat]').click(); await p.wait(600); });
    await s('phone-line-off', 'Скидка на позицию', G, { code: ['LineOff.tsx', 'PriceBlock.tsx'], links: L, h: 1180 }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-off-open]').click(); await p.wait(600); });
    await s('phone-line-menu', 'Меню позиции', G, { code: 'LineSheet.tsx', links: L, h: 1180 }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-more]').click(); await p.wait(600); });
    await s('phone-line-offers', 'Предложения поставщиков', G, { code: 'Offers.tsx' }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="offers"]').click(); await p.wait(1000); });
    await s('phone-line-bought', 'Предложения — история покупок', G, { code: 'Offers.tsx' }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="offers"]').click(); await p.wait(900); await page.locator('[data-offers-tabs] label').nth(1).click(); await p.wait(900); });
    await s('phone-line-catalogs', 'Каталоги по VIN', G, { code: 'VinCatalogs.tsx', links: L, h: 1180 }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="catalogs"]').click(); await p.wait(700); await page.getByText('Ещё 6', { exact: true }).click().catch(() => 0); await p.wait(500); });
    await s('phone-line-supplier', 'Выбор поставщика', G, { code: 'PartTools.tsx' }, async () => { await openLine(j.ids.pads); await page.locator('.mantine-Modal-content .chip-find').first().click(); await p.wait(900); });
    await s('phone-line-labour', 'Карточка позиции — работа', G, { code: ['LineSheet.tsx', 'LabourHow.tsx'], links: L, h: 1000 }, () => openLine(j.ids.lcLabour, j.lc));
    await s('phone-line-service', 'Карточка позиции — услуга', G, { code: ['LineSheet.tsx', 'LineExtras.tsx'], links: L, h: 1000 }, () => openLine(j.ids.skim));
    await s('phone-line-outside', 'Работа на стороне', G, { code: 'LineSheet.tsx', links: L, h: 1100 }, async () => { await openLine(j.ids.lcLabour, j.lc); await page.locator('[data-line-tool="outside"]').click(); await p.wait(900); });
    await s('phone-line-offer-new', 'Новый вариант цены вручную', G, { code: 'LineSheet.tsx' }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="offers"]').click(); await p.wait(900); await page.locator('.line-offer-add').first().click(); await p.wait(900); });
    await s('phone-line-agreed', 'Согласованная позиция', G, { links: [['.mantine-Modal-close', 'phone-job'], ['.chip-find', 'phone-line-supplier'], ['[data-line-return]', 'phone-line-return'], ['[data-line-edit]', 'phone-line']], h: 960 }, () => openLine(j.ids.shock, j.work));
    await s('phone-line-return', 'Возврат детали поставщику', G, { code: 'SupplierReturn.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => { await openLine(j.ids.shock, j.work); await page.locator('[data-line-return]').click(); await p.wait(900); });
    await s('phone-line-wait', 'Позиция ждёт ответа клиента', G, { links: [['.mantine-Modal-close', 'phone-job-wait']] }, async () => { await job(j.wait); await p.sel('.job-lines .list-row').nth(2).click(); await p.wait(1000); });
  },

  /* ---- a new line, the price */
  async add({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Добавить и цена';
    const openAdd = async (id) => { await job(id); await page.locator('.tab-plus').last().click(); await page.locator('.qa-sheet').waitFor(); await p.wait(900); };
    const type = async (text) => { await page.locator('.qa-field input').first().fill(text); await p.wait(900); };
    const C = { code: 'QuickAdd.tsx', links: [['.mantine-Modal-close', 'phone-job']] };
    await s('phone-add-line', 'Добавить позицию', G, C, () => openAdd(j.price));
    await s('phone-add-line-typed', 'Набрано — подсказки', G, C, async () => { await openAdd(j.price); await type('brake'); });
    await s('phone-add-line-price', 'Название сразу с ценой', G, C, async () => { await openAdd(j.price); await type('front brake discs -- 220'); });
    await s('phone-add-line-batch', 'Вставлен список — сразу все', G, C, async () => {
      await openAdd(j.look);
      await page.locator('.qa-field input').first().evaluate((el) => {
        const d = new DataTransfer();
        d.setData('text/plain', 'Rear wheel bearing left 260\nWheel balancing 80\nRear brake pads 190\nLabour charge 250');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
      });
      await p.wait(900);
    });
    await s('phone-price', 'Цена позиции', G, { code: ['PriceSheet.tsx', 'PriceBlock.tsx'], links: [['.mantine-Modal-close', 'phone-job-price-missing']] }, async () => {
      await job(j.miss);
      await page.locator('[data-price-missing]').click();
      await p.wait(1500);
    });
    await s('phone-price-typed', 'Цена — наценка и прибыль', G, { code: ['PriceSheet.tsx', 'PriceBlock.tsx'], links: [['.mantine-Modal-close', 'phone-job-price-missing']] }, async () => {
      await job(j.miss);
      await page.locator('[data-price-missing]').click();
      await p.wait(1300);
      await page.locator('.price-sheet .price-hints button').first().click();
      await p.wait(700);
    });
    await s('phone-line-unsaved', 'Закрыть без сохранения?', G, { code: 'src/ui/KeepTyped.tsx', links: [['.mantine-Modal-close', 'phone-price']] }, async () => {
      await job(j.miss);
      await page.locator('[data-price-missing]').click();
      await p.wait(1200);
      await page.locator('.price-sheet .price-hints button').first().click();
      await p.wait(400);
      await page.locator('.mantine-Modal-close').last().click();
      await p.wait(800);
    });
    await ev(async ({ o, l }) => { const est = await import('/src/services/estimate.ts'); await est.removeItem(l); await est.ensureLabourLine(o).catch((e) => console.log('labour', e.message)); }, { o: j.lc, l: j.ids.lcLabour });
    await s('phone-job-check-prices', 'Цены поставило приложение — проверить', G, { links: DRAFT, fit: true }, () => job(j.lc, '', 1600));
    await s('phone-price-labour', 'Цена работы — из чего она', G, { code: ['PriceSheet.tsx', 'LabourHow.tsx'], links: [['.mantine-Modal-close', 'phone-job-price']] }, async () => {
      await job(j.lc, '', 1600);
      await p.sel('.job-lines .list-row').filter({ hasText: 'LABOUR' }).last().locator('.price-tap-row').click();
      await p.wait(1300);
    });
  },
  /* ---- several lines at once, the checks, the bin */
  async many({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Несколько позиций и проверка';
    const pick = async (id, n) => { await job(id); await hold(p.sel('.job-lines .list-row').first()); for (let i = 1; i < n; i++) { await p.sel('.job-lines .list-row').nth(i).locator('.title').click(); await p.wait(200); } await p.wait(500); };
    await s('phone-job-pick', 'Выбор позиций', G, { links: [['[data-pick-cancel]', 'phone-job-price'], ['[data-pick-group]', 'phone-group-move']] }, () => pick(j.lc, 3));
    await s('phone-job-parts-batch', 'Поставщик сразу нескольким', G, { code: 'PartsBatch.tsx', links: [['.mantine-Modal-close', 'phone-job-pick']] }, async () => { await pick(j.lc, 3); await page.locator('button[aria-label="Запчасти: поставщик"], .mantine-ActionIcon-root:has(.tabler-icon-truck-delivery)').last().click(); await p.wait(900); });
    await s('phone-job-line-check', 'Проверка позиций перед отправкой', G, { code: ['LineCheck.tsx', 'QtyCheck.tsx'], links: [['.mantine-Modal-close', 'phone-job-price'], ['[data-lines-check-go]', 'phone-quote-send']] }, async () => {
      j.ids.twin = await ev(async (o) => { const est = await import('/src/services/estimate.ts'); await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', detail: 'AFTERMARKET', unitPriceFils: 28000, qty: 1 }); const items = await (await import('/src/db/db.ts')).db.items.where('orderId').equals(o).toArray(); await est.updateItem(items.find((i) => i.titleEn === 'WATER PUMP' && !i.detail).id, { detail: 'GENUINE' }); return (await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNTING LEFT AND RIGHT', unitPriceFils: 31000, qty: 1 })).id; }, j.lc);
      await job(j.lc, '', 1800);
      await page.locator('[data-to-client]').click();
      await page.locator('[data-lines-check-sheet]').waitFor();
      await p.wait(1200);
    });
    await s('phone-job-twin', 'Одна деталь дважды — под позициями', G, { links: DRAFT, code: ['JobPage.tsx', 'LineCheck.tsx'], fit: true }, () => job(j.lc, '', 1800));
    await s('phone-job-bin', 'Корзина заказа', G, { code: 'BinSheet.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => {
      await ev(async (o) => {
        const est = await import('/src/services/estimate.ts');
        for (const [titleEn, f, q] of [['CABIN FILTER', 4500, 1], ['FRONT BRAKE PADS', 19000, 1], ['WIPER BLADES', 6000, 2]]) { const it = await est.addItem(o, { kind: 'part', block: 'A', titleEn, unitPriceFils: f, qty: q }); await (await import('/src/services/flow.ts')).removeLines([it.id]); }
      }, j.work);
      await job(j.work);
      await tile('bin');
    });
    await s('phone-job-discount', 'Скидка на весь заказ', G, { code: 'src/features/money/DiscountSheet.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => { await job(j.price); await p.sel('.add-extra[aria-label="Скидка на всё"]').click(); await p.wait(900); await page.getByRole('button', { name: /350\.00/ }).last().click(); await p.wait(500); });
    await s('phone-job-duplicate', 'Дублировать заказ', G, { code: 'Duplicate.tsx', links: [['.mantine-Modal-close', 'phone-job']] }, async () => { await job(j.work); await tile('copy'); });
  },
  /* ---- groups, the draft, the advice, the options */
  async groups({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Группы и варианты';
    const pick = async (id, n) => { await job(id); await hold(p.sel('.job-lines .list-row').first()); for (let i = 1; i < n; i++) { await p.sel('.job-lines .list-row').nth(i).locator('.title').click(); await p.wait(200); } await p.wait(500); };
    const tab = async (n) => { await p.sel('.lg-tabs [role="tab"], .lg-tabs button').nth(n).click(); await p.wait(800); };
    await s('phone-group-add', 'Добавить — в черновик', G, { code: 'QuickAdd.tsx', links: [['.mantine-Modal-close', 'phone-job-groups']] }, async () => { await job(j.lc); await page.locator('.tab-plus').last().click(); await page.locator('[data-qa-place="draft"]').click(); await p.wait(900); });
    await ev(async (o) => {
      const { addLineGroup, renameLineGroup } = await import('/src/services/lineGroups.ts');
      const est = await import('/src/services/estimate.ts');
      const flow = await import('/src/services/flow.ts');
      const add = (g, kind, titleEn, f, x = {}) => est.addItem(o, { kind, block: 'A', titleEn, unitPriceFils: f, group: g, ...x });
      const second = await addLineGroup(o, 'parts');
      await renameLineGroup(o, second.id, 'Front brakes');
      await add(second.id, 'part', 'FRONT BRAKE PADS', 24000, { detail: 'GENUINE' });
      await add(second.id, 'part', 'FRONT BRAKE DISCS', 68000);
      await add(second.id, 'labor', 'BRAKE SERVICE', 15000);
      const draft = await addLineGroup(o, 'draft');
      await add(draft.id, 'part', 'RADIATOR', 52000, { costPriceFils: 38000 });
      await add(draft.id, 'part', 'RADIATOR HOSE UPPER', 0);
      await add(draft.id, 'part', 'THERMOSTAT', 11000, { costPriceFils: 7000 });
      const advice = await addLineGroup(o, 'advice');
      await add(advice.id, 'part', 'FRONT SHOCK ABSORBERS', 0, { qty: 2 });
      await add(advice.id, 'part', 'REAR BRAKE PADS', 18000);
      const { db } = await import('/src/db/db.ts');
      const pump = (await db.items.where('orderId').equals(o).toArray()).find((i) => i.titleEn === 'DRIVE BELT');
      await flow.setUnconfirmed([pump.id], true);
    }, j.lc);
    const LG = [...DRAFT, ['.lg-tabs button:nth-of-type(3)', 'phone-job-draft'], ['.lg-tabs button:nth-of-type(4)', 'phone-job-advice']];
    await s('phone-job-groups', 'Две группы работ', G, { code: ['JobPage.tsx', 'LineGroups.tsx'], links: LG, fit: true }, async () => { await job(j.lc, '', 1500); await tab(1); });
    await s('phone-group', 'Лист группы', G, { code: 'LineGroups.tsx', links: [['.mantine-Modal-close', 'phone-job-groups']] }, async () => { await job(j.lc, '', 1500); await tab(1); await tab(1); await p.wait(500); });
    await s('phone-job-draft', 'Черновик — только для себя', G, { code: ['JobPage.tsx', 'LineGroups.tsx'], links: LG, fit: true }, async () => { await job(j.lc, '', 1500); await tab(2); });
    await s('phone-job-advice', 'Рекомендации клиенту', G, { code: ['JobPage.tsx', 'LineGroups.tsx'], links: LG, fit: true }, async () => { await job(j.lc, '', 1500); await tab(3); });
    await s('phone-job-archive', 'Архив группы открыт', G, { links: LG, fit: true }, async () => { await job(j.lc, '', 1500); await p.sel('[data-line-archive-toggle]').click(); await p.wait(900); });
    await s('phone-group-move', 'В другую группу', G, { code: 'LineGroups.tsx', links: [['.mantine-Modal-close', 'phone-job-pick']] }, async () => { await pick(j.lc, 2); await page.locator('[data-pick-group]').click(); await p.wait(900); });
    await s('phone-job-choice', 'Группы — варианты на выбор', G, { links: LG, code: ['JobPage.tsx', 'LineGroups.tsx'], fit: true }, async () => {
      await ev(async (o) => (await import('/src/services/lineGroups.ts')).setGroupsAre(o, 'choice'), j.lc);
      await job(j.lc, '', 1500);
      await tab(1);
    });
    await s('phone-quote-options', 'Варианты сметы', G, { code: 'QuoteOptions.tsx', links: [['.mantine-Modal-close', 'phone-job-price'], ['[data-qo-send]', 'phone-quote-send']], h: 980 }, async () => {
      await ev(async ({ o, ids }) => {
        const est = await import('/src/services/estimate.ts');
        const q = await import('/src/services/quoteOptions.ts');
        const copy = await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', detail: 'AFTERMARKET · BREMBO', unitPriceFils: 13000, costPriceFils: 8500 });
        const a = await q.addQuoteOption(o), b = await q.addQuoteOption(o);
        const { db } = await import('/src/db/db.ts');
        const now = (await db.orders.get(o)).quoteOptions;
        await db.orders.update(o, { quoteOptions: now.map((x, i) => ({ ...x, name: i ? 'Aftermarket' : 'Genuine', itemIds: i ? [copy.id, ids.padsWork, ids.skim] : [ids.pads, ids.padsWork, ids.skim] })) });
        void a; void b;
      }, { o: j.price, ids: j.ids });
      await job(j.price, '', 1600);
      await page.getByRole('button', { name: /Варианты клиенту/ }).last().click();
      await p.wait(1300);
    });
    await s('phone-job-options', 'Варианты у клиента — какой выбрал', G, { links: DRAFT, fit: true }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const q = await import('/src/services/quoteOptions.ts'); await q.markOptionsSent(o, (await db.orders.get(o)).quoteOptions.map((x) => x.id)); }, j.price);
      await job(j.price, '', 1600);
      const ok = p.sel('[data-issue-ok]');
      if (await ok.count()) { await ok.first().click(); await p.wait(900); }
    });
  },
  /* ---- the sheets of the order */
  async sheets({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Листы заказа';
    const back = [['.mantine-Modal-close', 'phone-job']];
    const car = async (row, id = j.work) => { await job(id, 'car'); if (row === 'car') await p.sel('[data-car-row="more"]').click(); await p.sel(`[data-car-row="${row}"]`).click(); await p.wait(1000); };
    await s('phone-job-due', 'Срок готовности', G, { code: 'Due.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, () => car('due'));
    await s('phone-job-day', 'День работы', G, { code: 'JobDay.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, () => car('day'));
    await s('phone-job-driver', 'Водитель', G, { code: 'Driver.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => { await car('driver', j.debt); const f = page.locator('.mantine-Modal-content input'); await f.nth(0).fill('052 700 1144'); await f.nth(1).fill('Bilal Aslam'); await p.wait(500); });
    await s('phone-job-complaint', 'Жалоба клиента', G, { h: 1010, code: ['JobPage.tsx', 'ComplaintAi.tsx'], links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => {
      await ev(async () => { const { setAiTransport } = await import('/src/services/ai.ts'); setAiTransport(async (q) => (q === 'status' ? { ok: true, on: true } : { ok: false })); const m = await import('/src/services/ai.ts'); await (m.refreshAi ?? m.checkAi ?? (() => 0))?.(true); });
      await car('complaint');
    });
    await s('phone-job-complaint-ru', 'Жалоба по-русски — «На английский»', G, { h: 1010, code: ['JobPage.tsx', 'ComplaintAi.tsx'], links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => {
      await job(j.look, 'car');
      await p.sel('.job-complaint').first().click();
      await p.wait(1000);
      await page.locator('.mantine-Modal-content textarea').first().fill('Стучит спереди справа на кочках, руль уводит влево при торможении');
      await p.wait(500);
    });
    await s('phone-job-mechanic', 'Задание механику', G, { h: 980, code: 'MechanicSheet.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => { await job(j.work, 'car'); await p.sel('.mechanic-chip').first().scrollIntoViewIfNeeded(); await hold(p.sel('.mechanic-chip').last()); await p.wait(1000); });
    await s('phone-job-vin', 'Снять VIN', G, { code: 'CarCover.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => { await job(j.look, 'car'); await p.sel('.vin-chip').first().click(); await page.locator('.car-stage input[data-camera-input]').first().evaluate((el) => el.dispatchEvent(new Event('cancel'))); await p.wait(1000); });
    await s('phone-job-vehicle', 'Правка машины', G, { code: 'src/features/customers/', links: [['.mantine-Modal-close', 'phone-job-car']], h: 1000 }, () => car('car'));
    await s('phone-job-remind', 'Напомнить себе', G, { code: 'src/features/notify/ReminderSheet.tsx', links: back }, async () => { await job(j.work); await tile('remind'); await page.locator('.mantine-Modal-content textarea, .mantine-Modal-content input[type="text"], .mantine-Modal-content input:not([type])').first().fill('Call the customer: car is ready').catch(() => 0); await p.wait(500); });
    await s('phone-job-customer-docs', 'Документы клиента', G, { code: 'src/features/docs/ClientDocs.tsx', links: [['.mantine-Modal-close', 'phone-job-car']] }, async () => {
      await ev(async (o) => {
        const { db } = await import('/src/db/db.ts');
        const { keepDoc } = await import('/src/services/clientDocs.ts');
        const order = await db.orders.get(o);
        const page1 = async (head, rows, tone) => {
          const c = new OffscreenCanvas(900, 1200); const g = c.getContext('2d');
          g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 900, 1200); g.fillStyle = tone; g.fillRect(0, 0, 900, 190); g.fillStyle = '#fff'; g.font = 'bold 56px Arial'; g.fillText(head, 60, 120);
          rows.forEach(([a, b], i) => { g.fillStyle = '#7a8087'; g.font = '30px Arial'; g.fillText(a, 60, 290 + i * 120); g.fillStyle = '#1d2228'; g.font = 'bold 42px Arial'; g.fillText(b, 60, 340 + i * 120); });
          return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        };
        const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
        const of = { customerId: order.customerId, vehicleId: order.vehicleId, orderId: o, drop: [] };
        await keepDoc({ ...of, kind: 'insurance', until: day(18), add: [await page1('MOTOR INSURANCE', [['Policy', 'MTR-104522'], ['Vehicle', 'Nissan Patrol 2016'], ['Cover', 'Comprehensive']], '#205a8c')] });
        await keepDoc({ ...of, kind: 'passing', until: day(212), add: [await page1('VEHICLE TEST', [['Result', 'PASSED'], ['Vehicle', 'Nissan Patrol 2016'], ['Centre', 'Sharjah']], '#3c6e52')] });
        await keepDoc({ ...of, vehicleId: undefined, kind: 'licence', until: day(640), add: [await page1('DRIVING LICENCE', [['Name', 'Ivan Petrov'], ['Class', 'Light vehicle']], '#7a4b2c')] });
      }, j.work);
      await car('docs');
      await p.wait(700);
    });
    await s('phone-job-owner', 'Проверка владельцу', G, { code: 'OwnerCheck.tsx', links: back, h: 1000 }, async () => { await job(j.work); await p.sel('.add-extra[aria-label="Владельцу"]').click(); await page.locator('[data-owner-pdf]:not([disabled])').waitFor({ timeout: 30000 }); await p.wait(1500); });
    await s('phone-job-statement', 'Выписка клиенту', G, { code: 'src/features/money/Statement.tsx', links: [['.mantine-Modal-close', 'phone-job-debt']], h: 1000 }, async () => { await job(j.debt); await tile('statement'); await p.wait(900); });
  },
  /* ---- «Готово», the invoice changed, a refusal, «Показать клиенту», the evidence */
  async ends({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Завершение';
    const back = [['.mantine-Modal-close', 'phone-job']];
    await s('phone-job-done', '«Готово» — выписать инвойс', G, { code: ['JobPage.tsx', 'InvoiceConfirm.tsx'], links: [...back, ['.mantine-Modal-content .mantine-Button-root:last-of-type', 'phone-job-pay']], h: 960 }, async () => { await job(j.work); await page.locator('[data-done]').last().click(); await p.wait(1200); });
    await s('phone-job-refuse', 'Клиент отказался', G, { links: back }, async () => { await job(j.wait); await page.getByRole('button', { name: 'Отказ', exact: true }).last().click(); await p.wait(900); });
    await s('phone-job-delete', 'Удалить заказ', G, { code: 'src/features/orders/DeleteJob.tsx', links: back }, async () => { await job(j.work); await tile('remove'); });
    await s('phone-job-amend', 'Изменить инвойс', G, { links: [['.mantine-Modal-close', 'phone-job-debt']] }, async () => { await job(j.debt); await p.sel('.add-extra').filter({ hasText: 'Изменить' }).click(); await p.wait(900); });
    await s('phone-job-amending', 'Инвойс открыт для правок', G, { links: MAIN, fit: true }, async () => { await ev(async (o) => { await (await import('/src/services/flow.ts')).editInvoice(o); }, j.debt); await job(j.debt); });
    await s('phone-job-show', 'Показать клиенту', G, { code: 'ClientView.tsx', links: [['[data-client-view] button', 'phone-job-price']] }, async () => { await job(j.price); await tile('show'); await p.wait(700); });
  },
  /* ---- «Доказательства» of a closed order */
  async claim({ p, page, j, ev, s }) {
    const G = 'Завершение';
    await s('phone-claim', 'Разбор претензии — было и стало', G, { code: 'src/features/claims/ClaimPage.tsx', links: [['.nav-back', 'phone-job-closed']], fit: true }, async () => { await p.go('#/', 700); await p.go('#/orders/' + j.closed + '/claim', 1800); });
  },
  /* ---- «История» */
  async notes({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'История и заметки';
    const C = { code: ['HistoryFeed.tsx', 'Notes.tsx'], links: [...HEAD, ['[data-gallery-open]', 'phone-gallery'], ['.hf-media button', 'phone-photo'], ['.feed-shot', 'phone-photo']] };
    const go = () => job(j.work, 'notes', 1800);
    await s('phone-job-notes', 'Вкладка «История»', G, C, go);
    await s('phone-job-notes-long', 'История — вся лента', G, { ...C, h: 1900 }, go);
    await s('phone-job-notes-empty', 'История нового заказа', G, C, () => job(j.look, 'notes', 1400));
    await s('phone-notes-write', 'Заметка набирается', G, { code: 'Notes.tsx', links: HEAD }, async () => { await go(); await page.locator('.notes-composer textarea, .notes-composer input[type="text"]').last().fill('Old shock absorbers are in the boot, ask the customer to look before he pays'); await p.wait(500); });
    await s('phone-notes-pick', 'Заметка выбрана — что сделать', G, { code: 'HistoryFeed.tsx', links: [['[data-notes-forward]', 'phone-notes-forward']] }, async () => {
      await go();
      await hold(p.sel('[data-note-id]').first());
      await p.wait(400);
      const say = page.getByText('Выбрать', { exact: true });
      if (await say.count()) { await say.last().click(); await p.wait(400); }
    });
    await s('phone-notes-forward', 'Переслать заметки', G, { code: 'NotesForward.tsx', links: [['.mantine-Modal-close', 'phone-job-notes']] }, async () => {
      await go();
      await hold(p.sel('[data-note-id]').first());
      await p.wait(400);
      const say = page.getByText('Выбрать', { exact: true });
      if (await say.count()) { await say.last().click(); await p.wait(400); }
      await page.locator('[data-notes-forward]').click();
      await p.wait(1200);
    });
    await s('phone-notes-reply', 'Ответ на заметку', G, { code: 'Notes.tsx', links: HEAD }, async () => {
      await go();
      await hold(p.sel('[data-note-id]').nth(1));
      await p.wait(400);
      await page.locator('.notes-picking button:has(.tabler-icon-arrow-back-up), [aria-label="Ответить"]').first().click();
      await p.wait(700);
      await page.locator('.notes-composer textarea').last().fill('Put them in the boot in a bag');
      await p.wait(500);
    });
    await s('phone-notes-record', 'Запись голоса', G, { code: 'Notes.tsx', links: HEAD }, async () => {
      await ev(() => { navigator.mediaDevices.getUserMedia = async () => { const a = new AudioContext(); const o = a.createOscillator(); const d = a.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream; }; });
      await job(j.price, 'notes', 1500);
      await page.locator('.notes-composer button').last().click();
      await p.wait(3300);
    });
    await page.locator('.notes-composer button').first().click().catch(() => 0);
    await s('phone-circle-title', 'Кружочек — к какой позиции', G, { code: 'CircleTitle.tsx', links: [['.mantine-Modal-close', 'phone-job-notes']] }, async () => {
      await ev(async (o) => {
        const im = await fetch('/cars/nissan-patrol.jpg').then((r) => r.blob()).then(createImageBitmap);
        const c = document.createElement('canvas'); c.width = 480; c.height = 480; const g = c.getContext('2d');
        const draw = (k) => { const z = 2.4 + k * 0.004; const s = (480 / im.height) * z; g.drawImage(im, (480 - im.width * s) * 0.75, (480 - im.height * s) * 0.8, im.width * s, im.height * s); };
        draw(0);
        const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' }); const bits = [];
        rec.ondataavailable = (e) => bits.push(e.data);
        const end = new Promise((r) => (rec.onstop = r));
        rec.start();
        for (let k = 0; k < 40; k++) { draw(k); await new Promise((r) => setTimeout(r, 40)); }
        rec.stop(); await end;
        const poster = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const { addNote } = await import('/src/services/notes.ts');
        await addNote(o, { video: new Blob(bits, { type: 'video/webm' }), round: true, poster, seconds: 14 });
      }, j.work);
      await go();
      await page.screenshot({ path: __dirname + '/probe-job/circle.png' });
      await p.sel('[data-circle-title]').first().click();
      await p.wait(1200);
    });
    await s('phone-gallery', 'Все фото и видео заказа', G, { code: 'GallerySheet.tsx', links: [['.mantine-Modal-close', 'phone-job-notes'], ['.gal button', 'phone-photo']] }, async () => { await go(); await p.sel('[data-gallery-open]').first().click(); await page.locator('[data-gallery]').waitFor(); await p.wait(1200); });
    await s('phone-photo', 'Просмотр фото', G, { code: 'src/ui/PhotoViewer.tsx' }, async () => { await go(); await p.sel('[data-gallery-open]').first().click(); await page.locator('[data-gallery] button').nth(2).click(); await page.locator('.viewer').waitFor(); await p.wait(1300); });
  },

  /* ---- what the app itself says on an order: a request from the chat, suppliers in turn, the customer's answer, a payment's screenshot, the visit before */
  async says({ p, page, j, job, line, more, tile, ev, hold, s }) {
    const G = 'Приложение подсказывает';
    await s('phone-job-from-chat', 'Заказ из WhatsApp — спросить цены', G, { links: DRAFT, code: ['JobPage.tsx', 'Autopilot.tsx'], fit: true }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); await db.orders.update(o, { fromChat: { chat: window.__wa.G, msg: 'false_x@g.us_R1' } }); }, j.miss);
      await job(j.miss, '', 1800);
    });
    await s('phone-job-turns', 'Поставщики по очереди', G, { links: DRAFT, code: ['JobPage.tsx', 'AskTurns.tsx'], fit: true }, async () => {
      await ev(async ({ o, ids, sup }) => {
        const { db } = await import('/src/db/db.ts');
        const at = new Date(Date.now() - 12 * 60e3).toISOString();
        const parts = [ids.comp, ids.valve];
        await db.orders.update(o, { fromChat: undefined, asks: [{ id: 'at1', supplierId: sup.falcon, phone: '971501110021', at, items: parts, text: '1. A/C COMPRESSOR\n2. EXPANSION VALVE', via: 'server', key: 'k1' }],
          askTurns: [{ id: 'q1', at, min: 20, parts, seen: [], steps: [{ supplierId: sup.falcon, ask: 'at1', key: 'k1', phone: '971501110021' }, { supplierId: sup.oasis, ask: 'at2', key: 'k2', phone: '971501110022' }, { supplierId: sup.alq, ask: 'at3', key: 'k3', phone: '97143334455' }] }] });
        const w = await import('/src/services/whatsapp.ts');
        const t = Date.now();
        w.waSaid({ t: 'outbox', item: { key: 'k1', state: 'sent', at: t - 12 * 60e3, chat: '971501110021@c.us' } });
        w.waSaid({ t: 'outbox', item: { key: 'k2', state: 'queued', after: t + 8 * 60e3 } });
        w.waSaid({ t: 'outbox', item: { key: 'k3', state: 'queued', after: t + 28 * 60e3 } });
      }, { o: j.miss, ids: j.ids, sup: j.sup });
      await job(j.miss, '', 1800);
    });
    await s('phone-job-answer', 'Клиент ответил в WhatsApp', G, { links: MAIN, code: ['JobPage.tsx', 'CustomerAnswer.tsx'], fit: true }, async () => {
      await ev(async () => { const w = window.__wa; const { chatOfPhone } = await import('/src/services/whatsapp.ts'); const id = chatOfPhone('971501234567')?.id ?? w.C; (w.messages[id] ??= []).push({ id: 'false_' + id + '_ANS1', chat: id, t: Date.now() - 6 * 60e3, me: false, type: 'chat', text: 'Ok go ahead please', ack: 0 }); });
      await job(j.wait, '', 1200);
      await p.sel('[data-customer-answer]').first().waitFor();
      await p.wait(700);
    });
    await s('phone-job-pay-shot', 'Клиент прислал чек оплаты', G, { links: MAIN, code: ['JobPage.tsx', 'PaymentShot.tsx'], fit: true }, async () => {
      await ev(async (o) => {
        const { quickInvoice } = await import('/src/services/money.ts');
        const { runAt } = await import('/src/domain/dates.ts');
        const inv = await runAt(new Date(Date.now() - 40 * 60e3).toISOString(), () => quickInvoice(o));
        const { setAiTransport } = await import('/src/services/ai.ts');
        setAiTransport(async (q) => (q === 'status' ? { ok: true, on: true } : q === 'payment' ? { isPayment: true, amount: inv.totalFils / 100, currency: 'AED', reference: 'FT26359QK2', bank: 'Emirates NBD', way: 'transfer', confidence: 0.97 } : { ok: false }));
        const c = new OffscreenCanvas(600, 900); const g = c.getContext('2d');
        g.fillStyle = '#f4f7fb'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#0a4ea2'; g.fillRect(0, 0, 600, 190); g.fillStyle = '#fff'; g.font = 'bold 40px Arial'; g.textAlign = 'center'; g.fillText('Transfer successful', 300, 115);
        g.fillStyle = '#138a4b'; g.beginPath(); g.arc(300, 320, 74, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 16; g.beginPath(); g.moveTo(262, 322); g.lineTo(292, 352); g.lineTo(342, 292); g.stroke();
        g.fillStyle = '#1c2230'; g.font = 'bold 56px Arial'; g.fillText('AED ' + (inv.totalFils / 100).toFixed(2), 300, 490); g.font = '30px Arial'; g.fillText('Ref FT26359QK2', 300, 560);
        const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        const src = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
        const { db } = await import('/src/db/db.ts');
        const order = await db.orders.get(o); const cust = await db.customers.get(order.customerId);
        const { waDigits } = await import('/src/domain/whatsapp.ts').catch(() => ({}));
        const phone = String(cust.whatsapp || cust.phone).replace(/\D/g, '');
        void waDigits;
        const w = window.__wa; const chat = w.chats.find((x) => x.phone === phone) ?? w.state.chats?.find?.((x) => x.phone === phone);
        const id = 'false_' + chat.id + '_PAY1'; w.files[id] = src;
        (w.messages[chat.id] ??= []).push({ id, chat: chat.id, t: Date.now() - 5 * 60e3, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', size: 90000, w: 600, h: 900 } });
      }, j.ready);
      await job(j.ready, '', 1500);
      await p.sel('[data-pay-shot]').first().waitFor();
      await p.wait(700);
    });
    await s('phone-job-car-new', '«Машина» — ничего ещё не снято', G, { code: ['CarTab.tsx', 'PrevVisit.tsx'], links: [...HEAD, ['.vin-chip', 'phone-job-vin'], ['.odo-chip', 'phone-odometer']], fit: true }, () => job(j.look, 'car', 1600));
    await s('phone-job-profit', 'Прибыль открыта', G, { links: SOLD, fit: true }, async () => { await job(j.work); await p.sel('.list-row').filter({ hasText: 'Прибыль' }).last().click(); await p.wait(700); });
    await s('phone-job-swipe', 'Свайп позиции — «В архив»', G, { links: DRAFT }, async () => {
      await job(j.price);
      const row = p.sel('.job-lines .list-row').nth(1);
      const x = await row.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const pt = (dx) => [{ x: x.x + 90 + dx, y: x.y + x.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0) });
      for (let k = 1; k <= 12; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(k * 8) }); await p.wait(16); }
      await p.wait(120);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await p.wait(700);
    });
  },
};
