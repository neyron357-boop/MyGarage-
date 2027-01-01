/* «Заказ: отправка, закупка, выдача» — what leaves the order and what comes back.  node cap-jobout.cjs <part>…   (ONLY=name,name — only these) */
const fs = require('fs');
const { open, req, RAW } = require('./lib.cjs');
const { seed } = require('./cap-jobout-seed.cjs');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const J = 'src/features/job/';
const TABS = [['.job-tabs [data-tab="main"]', 'phone-job'], ['.job-tabs [data-tab="car"]', 'phone-job-car'], ['.job-tabs [data-tab="notes"]', 'phone-job-notes'], ['.job-tabs [data-tab="expenses"]', 'phone-job-expenses']];
const HEAD = [...TABS, ['.nav-back', 'phone-board'], ['[data-job-status]', 'phone-job-status'], ['.nav-right button[aria-label="Ещё"]', 'phone-job-actions'], ['.job-head-who', 'phone-job-car'], ['.tab-plus', 'phone-add-line']];
const MAIN = [...HEAD, ['.lg-tabs [data-active="true"]', 'phone-group'], ['[data-line-act="discount"]', 'phone-job-discount'], ['[data-line-act="suppliers"]', 'phone-suppliers-ask'], ['[data-line-act="buy"]', 'phone-buy'], ['[data-line-act="owner"]', 'phone-job-owner'], ['[data-to-client]', 'phone-quote-send']];
const X = (to) => [['.mantine-Modal-close', to]];

/** Chrome in Russian (24 h in the time fields, ДД.ММ.ГГГГ), with a drawn 3D (the car of the Job card). */
const launchRu = async () => {
  const { chromium } = req('playwright');
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--lang=ru-RU', '--enable-unsafe-swiftshader'];
  for (const channel of [undefined, 'chrome', 'msedge']) try { return await chromium.launch({ ...(channel ? { channel } : {}), args }); } catch { /* next */ }
  throw new Error('no browser');
};

(async () => {
  const parts = process.argv.slice(2);
  const b = await launchRu();
  for (const part of parts) {
    const p = await open(b, 'phone');
    const j = await seed(p.page);
    const { page } = p;
    page.setDefaultTimeout(7000);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    // the garage's WhatsApp as it is on the server: queues, «Позже», real answers of the outbox
    await ev(async () => {
      const w = window.__wa;
      const { setWaTransport, refreshWa, loadChats } = await import('/src/services/whatsapp.ts');
      w.sent = [];
      Object.assign(w.state, { turns: true, later: true });
      const chatOf = (phone) => w.chats.find((c) => c.phone === String(phone).replace(/\D/g, ''))?.id;
      const inner = async (p, init) => {
        await new Promise((r) => setTimeout(r, 30));
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, ...w.state };
        if (p === 'chats') return { chats: w.chats, total: w.chats.length, unread: 4 };
        if (p === 'messages') return { messages: [...(w.messages[init?.query?.chat] ?? [])], more: false };
        if (p === 'number') { const ph = init?.query?.phone ?? init?.body?.phone ?? ''; return { ok: true, chat: chatOf(ph) ?? String(ph).replace(/\D/g, '') + '@c.us' }; }
        if (p === 'outbox') { const items = init?.body?.items ?? []; w.sent.push(...items); return { ok: true, items: items.map((x) => ({ key: x.key, state: w.queue ? 'queued' : 'sent', at: Date.now() })), queued: 0, failed: 0, sent: items.length }; }
        if (p === 'send' || p === 'file') { const id = (p === 'send' ? init.body.chat : init.query.chat); const m = { id: 'true_' + id + '_' + Math.random().toString(36).slice(2, 10), chat: id, t: Date.now(), me: true, type: p === 'send' ? 'chat' : /^image/.test(init.file.type) ? 'image' : 'document', text: p === 'send' ? init.body.text : (init.query.caption ?? ''), ack: 1, ...(p === 'file' ? { file: { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } } : {}) }; (w.messages[id] ??= []).push(m); return { ok: true, msg: m }; }
        if (p === 'presence') return { online: false, typing: null };
        if (p === 'participants') return { people: [{ id: '971559990000@c.us', name: 'Rashid' }, { id: '971551112233@c.us', name: 'Imran' }] };
        return { ok: true };
      };
      setWaTransport(inner, (kind, id) => (kind === 'media' ? (w.files[id] ?? '') : ''));
      const { setAiTransport } = await import('/src/services/ai.ts');
      setAiTransport(async (q) => (q === 'status' ? { ok: true, on: true } : { ok: false }));
      await refreshWa();
      await loadChats(true);
    });
    const job = async (id, tab, ms = 1300) => { if ((await page.evaluate(() => location.hash)).startsWith('#/orders/' + id)) await p.go('#/', 700); await p.go('#/orders/' + id + (tab ? '?tab=' + tab : ''), ms); };
    const line = (id) => p.sel(`[data-line="${id}"]`).first();
    const more = async () => { await p.sel('.nav-right button[aria-label="Ещё"]').click(); await page.locator('[data-job-acts]').waitFor(); await p.wait(550); };
    const tile = async (key) => { await more(); await page.locator(`[data-job-acts] [data-tile="${key}"]`).click(); await p.wait(900); };
    const extra = async (label) => { await p.sel(`[data-line-act="${{ 'Скидка на всё': 'discount', Поставщики: 'suppliers', Заказать: 'buy', Владельцу: 'owner' }[label] ?? label}"]`).first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(900); };
    const sh = (q) => page.locator('.mantine-Modal-content').last().locator(q);
    /** Closes what is open; «Закрыть без сохранения?» — yes. */
    const shut = async () => {
      for (let i = 0; i < 8; i++) {
        const n = await page.locator('.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, .viewer, .jc-full, .circle-layer, [data-mark-layer]').count();
        if (!n) return;
        const yes = page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Закрыть', exact: true }).locator('visible=true');
        if (await page.getByText('Закрыть без сохранения?').count()) await yes.first().click().catch(() => 0);
        else await page.keyboard.press('Escape');
        await p.wait(450);
      }
    };
    const s = async (name, title, group, o, prep) => {
      if (ONLY.length && !ONLY.includes(name) && !(o.also || []).some((x) => ONLY.includes(x))) return;
      try {
        if (!o.keep) await shut();
        await prep?.();
        if (ONLY.length && !ONLY.includes(name)) return;
        await page.evaluate(() => { const a = document.activeElement; if (a && !a.matches('[data-keep-focus]')) a.blur?.(); });
        await p.wait(250);
        const nested = await page.evaluate((links) => { const all = new Set(links.flatMap(([q]) => [...document.querySelectorAll(q)])); return [...all].filter((e) => { for (let x = e.parentElement; x; x = x.parentElement) if (all.has(x)) return true; return false; }).map((e) => e.className.toString().slice(0, 40)); }, o.links || []);
        if (nested.length) console.log(`WARN ${name}: a link in a link: ${nested.slice(0, 3)}`);
        const { also, keep, fix, ...rest } = o;
        void also; void keep;
        await p.snap(name, { title, group, ...rest, code: [].concat(o.code || 'JobPage.tsx').map((f) => (f.includes('/') ? f : J + f)).join(', ') });
        // what the serializer leaves out (told in issues), put into this board's own file
        if (fix) { const f = `${RAW}/${name}.json`; const raw = JSON.parse(fs.readFileSync(f, 'utf8')); for (const [a, z] of fix) { if (!raw.html.match(a)) console.log(`WARN ${name}: fix not found ${a}`); raw.html = raw.html.replace(a, z); } fs.writeFileSync(f, JSON.stringify(raw)); }
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        await page.screenshot({ path: `${__dirname}/probe-jobout/fail-${name}.png` }).catch(() => 0);
        await shut().catch(() => 0);
      }
    };
    const ctx = { shut, p, page, j, job, line, more, tile, ev, s, extra, sh, open: open.bind(null, b) };
    if (!PARTS[part]) { console.log('no part', part); continue; }
    await PARTS[part](ctx);
    await p.ctx.close().catch(() => 0);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

const PARTS = {
  /* ---- the request to the suppliers */
  async ask({ p, page, j, job, ev, s, extra, sh }) {
    const G = 'Спросить поставщиков';
    const code = ['SupplierAsk.tsx', 'src/services/waAsk.ts'];
    await s('phone-suppliers-ask', 'Спросить поставщиков', G, { code, links: [...X('phone-job-price-missing'), ['[data-ask-later]', 'phone-send-later'], ['[data-ask-send]', 'phone-job-turns']] }, async () => {
      await job(j.miss, '', 1500);
      await extra('Поставщики');
      await p.wait(900);
    });
    await s('phone-suppliers-ask-all', 'Все сразу', G, { code, keep: true, links: [...X('phone-job-price-missing'), ['[data-ask-later]', 'phone-send-later']] }, async () => {
      await sh('[data-ask-turns-off]').first().click();
      await p.wait(500);
    });
    await s('phone-suppliers-ask-text', 'Текст заявки', G, { code, keep: true, h: 1100, fix: [[/<details class="ask-text"/, '<details open class="ask-text"']], links: [...X('phone-job-price-missing'), ['[data-ask-later]', 'phone-send-later']] }, async () => {
      await sh('[data-ask-turns-on]').first().click().catch(() => 0);
      const d = sh('[data-ask-text]').first();
      await d.locator('summary').click().catch(() => d.click());
      await p.wait(500);
    });
    await s('phone-send-later', 'Отправить позже', G, { code: 'SendLater.tsx', links: X('phone-suppliers-ask') }, async () => {
      await job(j.miss, '', 1300);
      await extra('Поставщики');
      await sh('[data-ask-later]').click();
      await page.locator('[data-later-choices]').waitFor();
      await p.wait(600);
    });
    await s('phone-suppliers-asked', 'Кого уже спрашивали', G, { code, links: X('phone-job-price') }, async () => {
      await job(j.price, '', 1500);
      await extra('Поставщики');
      await p.wait(900);
    });
  },

  /* ---- the parts bought: the customer, the owner, the shop */
  async buy({ p, page, j, job, line, ev, s, extra, sh, shut }) {
    const G = 'Закупка';
    const code = ['BuySheet.tsx', 'BuyOk.tsx', 'src/services/buyOk.ts'];
    const L = X('phone-job-price');
    await ev(async () => {
      const { db } = await import('/src/db/db.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const w = window.__wa;
      const id = '971501230000@c.us';
      w.chats.push({ id, name: 'Omar', group: false, phone: '971501230000', unread: 0, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null });
      w.messages[id] = [];
      await db.settings.update('main', { cashStartFils: 300000 });
      await saveWaAuto('boss', { to: { chat: id, name: 'Omar' }, on: false });
      const m = await import('/src/services/whatsapp.ts');
      await m.loadChats(true);
    });
    await s('phone-buy', 'Заказать — сначала клиент', G, { code, h: 920, links: [...L, ['[data-buy-set="shops"] .buy-set-line', 'phone-buy-price'], ['[data-buy-next="client"]', 'phone-buy-owner']], also: ['phone-buy-price', 'phone-buy-owner', 'phone-wa-confirm', 'phone-buy-asked', 'phone-job-buying', 'phone-buy-ok'] }, async () => {
      await job(j.lc, '', 1400);
      await extra('Заказать');
      await p.wait(500);
    });
    await s('phone-buy-price', 'Чья цена у детали', G, { code: ['BuySheet.tsx'], links: X('phone-job-price') }, async () => {
      await job(j.price, '', 1400);
      await extra('Заказать');
      await sh('[data-buy-set="shops"] .buy-set-line').click(); await p.wait(500); await sh('[data-buy-price]').first().click();
      await p.wait(700);
    });
    await s('phone-buy-owner', 'Клиент согласен — ход владельца', G, { code, h: 920, links: [...X('phone-job'), ['[data-buy-ask-owner]', 'phone-wa-confirm'], ['[data-buy-step="owner"] [data-buy-spoken]', 'phone-buy-ok'], ['[data-buy-set="shops"] .buy-set-line', 'phone-buy-price']], also: ['phone-wa-confirm', 'phone-buy-asked', 'phone-job-buying'] }, async () => {
      await job(j.lc, '', 1400);
      await extra('Заказать');
      await sh('[data-buy-next="client"]').click();
      await sh('[data-buy-step="client"][data-state="ok"]').waitFor();
      await p.wait(1200);
    });
    await s('phone-wa-confirm', 'Проверить и отправить', G, { code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/waAuto.ts'], keep: true, links: X('phone-buy-owner'), also: ['phone-buy-asked'] }, async () => {
      await sh('[data-buy-ask-owner]').click();
      await page.locator('[data-wa-confirm]').waitFor();
      await p.wait(900);
    });
    await s('phone-buy-asked', 'Владелец спрошен', G, { code: ['JobPage.tsx', 'BuyOk.tsx'], keep: true, fit: true, links: [...MAIN, ['[data-buy-state-row]', 'phone-buy-ok']] }, async () => {
      await page.locator('[data-wa-ask]').getByRole('button', { name: /^Отправить/ }).first().click();
      await p.wait(1500);
      await shut();
      await job(j.lc, '', 1600);
      await p.sel('[data-buy-state-row]').first().waitFor();
    });
    await s('phone-buy-ok', 'Оба согласны — заказать', G, { code, h: 920, links: [...X('phone-job'), ['[data-buy-go]', 'phone-job-buying'], ['[data-buy-set="shops"] .buy-set-line', 'phone-buy-price']], also: ['phone-job-buying'] }, async () => {
      await job(j.lc, '', 1400);
      await extra('Заказать');
      if (!(await sh('[data-buy-step="client"][data-state="ok"]').count())) { await sh('[data-buy-next="client"]').click(); await p.wait(1200); }
      await sh('[data-buy-step="owner"] [data-buy-spoken]').click();
      await sh('[data-buy-step="owner"][data-state="ok"]').waitFor();
      await p.wait(1500);
    });
    await s('phone-buy-confirm', 'Заказ магазину — проверить', G, { code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/supplierOrder.ts'], keep: true, h: 1100, links: X('phone-buy-ok'), also: ['phone-job-buying'] }, async () => {
      await sh('[data-buy-go]').click();
      await p.wait(1500);
      if (!(await page.locator('[data-wa-confirm]').count())) throw new Error('no confirm: ' + (await page.locator('.mantine-Modal-content').count()));
    });
    await s('phone-job-buying', 'Детали едут', G, { code: ['JobPage.tsx', 'BuyOk.tsx'], keep: true, fit: true, links: MAIN }, async () => {
      const all = page.locator('[data-wa-send-fresh]');
      if (await all.count()) await all.click(); else await page.locator('[data-wa-ask]').getByRole('button', { name: /^Отправить/ }).first().click();
      await p.wait(1800);
      await shut();
      await ev(async ({ ids, sup }) => {
        const { db } = await import('/src/db/db.ts');
        const day = new Date(Date.now() + 864e5 + 4 * 36e5).toISOString().slice(0, 10);
        const said = new Date(Date.now() - 4 * 60e3).toISOString();
        const put = (id, by, who, time) => db.items.update(id, { procurementStatus: 'ordered', orderedAt: said, expectedAt: new Date(day + 'T' + time + ':00+04:00').toISOString(), shopSaid: { by, when: { at: said, who } } });
        await put(ids.cover, sup.falcon, 'Blue Falcon Auto Parts', '11:00'); await put(ids.pump, sup.falcon, 'Blue Falcon Auto Parts', '11:00'); await put(ids.belt, sup.oasis, 'Oasis Spare Parts', '15:30');
      }, { ids: j.ids, sup: j.sup });
      await job(j.lc, '', 1600);
      await p.sel('[data-coming]').first().waitFor();
    });
  },

  /* ---- a shop's old price, an order by hand, the garage's own stock */
  async buy2({ p, page, j, job, line, ev, s, extra, sh, shut }) {
    const G = 'Закупка';
    const code = ['BuySheet.tsx', 'BuyOk.tsx', 'src/services/buyOk.ts'];
    await ev(async ({ o, ids, sup }) => {
      const { db } = await import('/src/db/db.ts');
      await db.settings.update('main', { cashStartFils: 300000 });
      const { agreeByClient, confirmByOwner } = await import('/src/services/buyOk.ts');
      const said = new Date(Date.now() - 9 * 864e5 - 36e5).toISOString();
      const now = await db.orders.get(o);
      await db.orders.update(o, { asks: now.asks.map((a) => ({ ...a, at: said, replies: a.replies.map((r) => ({ ...r, at: said })) })) });
      const picks = [{ itemId: ids.pads, costFils: 13500, supplierId: sup.falcon, offerId: 'of1' }];
      await agreeByClient(o, [ids.pads], { by: 'spoken' });
      await confirmByOwner(o, { by: 'spoken' }, picks, 'cash');
    }, { o: j.price, ids: j.ids, sup: j.sup });
    await s('phone-buy-old-price', 'Цена магазина устарела', G, { code, links: [...X('phone-job-price'), ['[data-buy-set="shops"] .buy-set-line', 'phone-buy-price']] }, async () => {
      await job(j.price, '', 1400);
      await extra('Заказать');
      await p.wait(700);
    });
    await s('phone-buy-cash-only', 'Магазин в долг не даёт', G, { code, links: [...X('phone-job-price'), ['[data-buy-set="shops"] .buy-set-line', 'phone-buy-price']] }, async () => {
      await ev(async (id) => (await import('/src/db/db.ts')).db.suppliers.update(id, { cashOnly: '2026-12-01' }), j.sup.falcon);
      await job(j.price, '', 1400);
      await extra('Заказать');
      await sh('[data-buy-set="pay"] .buy-set-line').click(); await p.wait(500);
      await sh('[data-buy-pay="credit"]').click();
      await sh('[data-buy-cash-only]').waitFor();
      await p.wait(700);
    });
    await s('phone-job-not-gone', 'Сообщение не ушло — «Повторить»', G, { h: 1000, code: ['src/features/whatsapp/NotGone.tsx', 'src/services/waSentMarks.ts'], links: MAIN }, async () => {
      await job(j.price, '', 1300);
      await ev(async (o) => {
        const { holdMarks, settleMarks } = await import('/src/services/waSentMarks.ts');
        const key = 'quote:' + o;
        await holdMarks([{ key, title: 'Смета — Rahul Mehta', chat: '', parts: [], note: { orderId: o, kind: 'quote', lines: [] } }], []);
        await settleMarks([{ key, state: 'failed', error: 'номера нет в WhatsApp' }]);
      }, j.price);
      await page.locator('[data-wa-not-gone]').first().waitFor();
      await p.wait(700);
    });
    await s('phone-buy-by-hand', 'Без WhatsApp — открыть чат', G, { code, links: X('phone-job') }, async () => {
      await ev(async ({ o, ids, sup }) => {
        const { db } = await import('/src/db/db.ts');
        const { agreeByClient, confirmByOwner } = await import('/src/services/buyOk.ts');
        const picks = [[ids.cover, 17500, sup.falcon], [ids.pump, 39000, sup.falcon], [ids.belt, 11500, sup.oasis], [ids.cool, 4000, sup.alq]].map(([itemId, costFils, supplierId]) => ({ itemId, costFils, supplierId }));
        await agreeByClient(o, picks.map((x) => x.itemId), { by: 'spoken' });
        await confirmByOwner(o, { by: 'spoken' }, picks, 'cash');
        void db;
        Object.assign(window.__wa.state, { phase: 'off', linked: false });
        const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
        window.__off = true;
        setWaTransport(undefined);
        await refreshWa().catch(() => 0);
      }, { o: j.lc, ids: j.ids, sup: j.sup });
      await job(j.lc, '', 1500);
      await extra('Заказать');
      await sh('[data-buy-go]').click();
      await sh('[data-buy-by-hand]').waitFor();
      await p.wait(900);
    });
  },

  /* ---- what comes off the garage's own shelf, a part from its stock */
  async own({ p, page, j, job, line, ev, s, extra, sh, shut }) {
    const G = 'Своё: склад и полка';
    await ev(async ({ o, miss, ids }) => {
      const { addShelfProduct, countShelf } = await import('/src/services/shelf.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll } = await import('/src/services/flow.ts');
      const { addStockPart } = await import('/src/services/stock.ts');
      const oil = await addShelfProduct({ name: 'CASTROL EDGE 5W-30 4L', role: 'engineOil', brand: 'CASTROL', place: 'Shelf A' });
      const oil2 = await addShelfProduct({ name: 'TOTAL QUARTZ 5W-30 5L', role: 'engineOil', brand: 'TOTAL', place: 'Shelf A' });
      const filter = await addShelfProduct({ name: 'OIL FILTER 90915-YZZE1', role: 'oilFilter', brand: 'TOYOTA', partNumber: '90915-YZZE1', make: 'Toyota', model: 'Corolla', place: 'Shelf B' });
      await countShelf(oil.id, 20); await countShelf(oil2.id, 10); await countShelf(filter.id, 6);
      await addItem(o, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', qty: 1, unitPriceFils: 32000 });
      await addItem(o, { kind: 'part', block: 'A', titleEn: 'CABIN FILTER', qty: 1, unitPriceFils: 4500, costPriceFils: 2500 });
      await approveAll(o);
      await addStockPart({ name: 'A/C COMPRESSOR', make: 'Nissan', model: 'Altima', kind: 'used', qty: 1, costFils: 30000, place: 'Shelf C' });
      void miss; void ids;
    }, { o: j.look, miss: j.miss, ids: j.ids });
    await s('phone-job-shelf', 'С полки — масло и фильтр', G, { code: ['JobPage.tsx', 'ShelfUse.tsx'], fit: true, links: [...MAIN, ['[data-shelf-use="engineOil"]', 'phone-shelf-use']] }, async () => {
      await job(j.look, '', 1800);
      await p.sel('[data-shelf-use]').first().waitFor();
    });
    await s('phone-shelf-use', 'Что взять с полки', G, { code: 'ShelfUse.tsx', links: X('phone-job-shelf') }, async () => {
      await job(j.look, '', 1400);
      await p.sel('[data-shelf-use="engineOil"]').first().click();
      await page.locator('[data-shelf-sheet]').waitFor();
      await sh('.shelf-pick').first().click();
      await sh('[data-shelf-litres] .chip').filter({ hasText: /^4\.5$/ }).click();
      await p.wait(500);
    });
    await s('phone-job-stock', 'Деталь есть на складе', G, { code: ['JobPage.tsx', 'src/services/stock.ts'], fit: true, links: MAIN }, async () => {
      await job(j.miss, '', 1600);
      await p.sel('[data-stock-offer]').first().waitFor();
    });
    await s('phone-line-own-stock', 'Деталь со своего склада', G, { code: ['LineSheet.tsx', 'OwnStock.tsx'], h: 960, links: X('phone-job-price') }, async () => {
      await job(j.price, '', 1400);
      await line(j.ids.pads).click();
      await p.wait(1000);
      // (v1.160: «Со склада» — the first behind the lupa of the shops' row)
      await page.locator('.line-sheet [data-shop-find]').click();
      const chip = page.locator('[data-own-stock]').last();
      await chip.waitFor();
      await chip.click();
      await p.wait(900);
    });
  },

  /* ---- the quote to the customer: the message, its PDF, the page of the car */
  async send({ p, page, j, job, line, ev, s, tile, extra, sh, shut }) {
    const G = 'Отправить клиенту';
    const code = ['src/ui/SendDialog.tsx', 'src/ui/DocWay.tsx', 'sendVersion.ts'];
    await ev(async () => {
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const cp = await import('/src/services/clientPage.ts');
      cp.setPagesTransport({ info: async () => ({ g: 'TESTSECRETabcdefghijkl', c: 'Gr4ge7' }), page: async () => {}, off: async () => undefined });
      const { db } = await import('/src/db/db.ts');
      for (const c of await db.customers.toArray()) if (/Петров/.test(c.name)) await db.customers.update(c.id, { preferredChannel: 'whatsapp' });
    });
    const quote = async () => {
      await job(j.price, '', 1500);
      await p.sel('[data-to-client], .tab-bar ~ * [data-to-client]').first().click().catch(async () => page.locator('[data-to-client]').last().click());
      await p.wait(1200);
      const go = page.locator('[data-lines-check-go]');
      if (await go.count()) { await go.first().click(); await p.wait(1000); }
      await page.locator('[data-send-bubble]').waitFor();
      await p.wait(700);
    };
    await s('phone-quote-send', 'Смета клиенту', G, { code, h: 920, links: [...X('phone-job-price'), ['[data-send-file]', 'phone-pdf'], ['[data-send-direct]', 'phone-job-wait']] }, quote);
    await s('phone-quote-send-text', 'Только текст — все способы', G, { code, keep: true, h: 1000, links: X('phone-job-price') }, async () => {
      await sh('[data-send-more]').click();
      await sh('.chip').filter({ hasText: /^Текст$/ }).first().click().catch((e) => console.log('text chip', e.message.split('\n')[0]));
      await p.wait(600);
    });
    await s('phone-pdf', 'PDF сметы', G, { code: ['src/ui/PdfViewer.tsx', 'src/pdf/QuotationPdf.tsx'], links: [['[data-pdf-close]', 'phone-quote-send']] }, async () => {
      await quote();
      await sh('[data-send-file]').click();
      await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 20000 });
      await p.wait(1500);
    });
    await s('phone-remind-send', 'Напомнить о смете', G, { code, links: X('phone-job-wait') }, async () => {
      await job(j.wait, '', 1500);
      await p.sel('button').filter({ hasText: /^Напомнить$/ }).first().click();
      await page.locator('[data-send-bubble]').waitFor();
      await p.wait(800);
    });
    await s('phone-client-link', 'Страница авто для клиента', G, { code: ['ClientLink.tsx', 'src/services/clientPage.ts'], h: 960, links: [...X('phone-job'), ['[data-cp-send]', 'phone-link-send']] }, async () => {
      await job(j.work, '', 1300);
      await tile('carPage');
      await p.wait(2500);
    });
    await s('phone-link-send', 'Ссылка на страницу авто', G, { code: ['ClientLink.tsx', 'src/ui/SendDialog.tsx'], keep: true, links: X('phone-client-link') }, async () => {
      await sh('[data-cp-send]').click();
      await page.locator('[data-send-bubble]').waitFor();
      await p.wait(700);
      const w = page.locator('textarea[data-send-words], [data-send-words] textarea').last();
      await w.fill((await w.inputValue()).replace('http://localhost:5231/', 'https://neyron357-boop.github.io/'));
      await p.wait(400);
    });
  },

  /* ---- what the customer answered (each in a garage of its own: the row reads the chat once a minute) */
  answer: (c) => answer(c, 'partly'),
  refuse: (c) => answer(c, 'refused'),
  which: (c) => answer(c, 'which'),


  /* ---- the invoice: its PDF, to the customer, a discount in it, a credit note */
  async invoice({ p, page, j, job, line, ev, s, extra, sh, shut }) {
    const G = 'Инвойс';
    const made = () => ev(async (o) => { const { db } = await import('/src/db/db.ts'); const { quickInvoice } = await import('/src/services/money.ts'); if (!(await db.invoices.where('orderId').equals(o).count())) await quickInvoice(o); }, j.ready);
    await ev(async (o) => {
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const { db } = await import('/src/db/db.ts');
      const x = await db.orders.get(o);
      await db.customers.update(x.customerId, { preferredChannel: 'whatsapp' });
    }, j.ready);
    await made();
    await s('phone-invoice', 'Инвойс — PDF', G, { code: ['src/ui/PdfViewer.tsx', 'src/pdf/InvoicePdf.tsx', 'src/services/documents.ts'], links: [['[data-pdf-close]', 'phone-job-pay']] }, async () => {
      await job(j.ready, '', 1500);
      await p.sel('button[aria-label="PDF"]').first().click();
      await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 20000 });
      await p.wait(1500);
    });
    await s('phone-invoice-send', 'Инвойс клиенту', G, { code: ['src/ui/SendDialog.tsx', 'JobPage.tsx'], h: 1000, links: [...X('phone-job-pay'), ['[data-send-file]', 'phone-invoice'], ['[data-send-direct]', 'phone-invoice-told']] }, async () => {
      await job(j.ready, '', 1500);
      await p.sel('button').filter({ hasText: /^Отправить$/ }).first().click();
      await page.locator('[data-send-bubble]').waitFor();
      await p.wait(900);
    });
    await s('phone-invoice-told', 'Клиенту сказано — готово', G, { fit: true, keep: true, links: [...MAIN, ['button[aria-label="PDF"]', 'phone-invoice']] }, async () => {
      if (!(await page.locator('[data-send-direct]').count())) { await shut(); await job(j.ready, '', 1500); await p.sel('button').filter({ hasText: /^Отправить$/ }).first().click(); await page.locator('[data-send-bubble]').waitFor(); await p.wait(700); }
      await page.locator('[data-send-direct]').last().click();
      await p.wait(1800);
      await shut();
      const go = page.locator('[data-wa-ask]').getByRole('button', { name: /^Отправить/ });
      if (await go.count()) { await go.first().click(); await p.wait(1200); await shut(); }
      await job(j.ready, '', 1500);
      await p.sel('[data-ready-state="told"]').first().waitFor();
    });
    await s('phone-invoice-discount', 'Скидка в готовом инвойсе', G, { code: 'src/features/money/DiscountSheet.tsx', links: X('phone-job-pay') }, async () => {
      await job(j.ready, '', 1500);
      await p.sel('[data-line-act="discount"]').first().click();
      await p.wait(900);
      await page.locator('.mantine-Modal-content').last().getByText('%', { exact: true }).first().click();
      await p.wait(400);
      await sh('.chip').filter({ hasText: /^10 %$/ }).first().click();
      await sh('[data-discount-profit]').click().catch(() => 0);
      await p.wait(500);
    });
    await s('phone-invoice-discount-confirm', 'Изменить инвойс или кредит-нота', G, { code: 'src/features/money/DiscountSheet.tsx', keep: true, links: X('phone-invoice-discount') }, async () => {
      await sh('button').filter({ hasText: /скидк|Применить|инвойс/i }).last().click();
      await p.wait(900);
    });
    await s('phone-invoice-credited', 'Новый инвойс со скидкой', G, { code: ['JobPage.tsx', 'src/services/money.ts'], fit: true, links: [...MAIN, ['button[aria-label="PDF"]', 'phone-invoice']] }, async () => {
      await ev(async (o) => { const { discountIssuedInvoice } = await import('/src/services/money.ts').then((m) => (m.discountIssuedInvoice ? m : import('/src/services/discount.ts'))); await discountIssuedInvoice(o, { pctBp: 1000 }); }, j.ready);
      await job(j.ready, '', 1600);
    });
    await s('phone-credit-note', 'Кредит-нота — PDF', G, { code: ['src/pdf/invoicePage.tsx', 'src/ui/PdfViewer.tsx'], links: [['[data-pdf-close]', 'phone-invoice-credited']] }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const c = (await db.invoices.where('orderId').equals(o).toArray()).find((x) => x.type === 'credit_note'); const { invoicePdf } = await import('/src/services/documents.ts').then((m) => (m.invoicePdf ? m : import('/src/pdf/documents.tsx'))); const { showPdf } = await import('/src/ui/PdfViewer.tsx'); showPdf(await invoicePdf(c.id)); }, j.ready);
      await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 20000 });
      await p.wait(1500);
    });
  },

  /* ---- the payment and the car handed over */
  async pay({ p, page, j, job, line, ev, s, tile, extra, sh, shut }) {
    const G = 'Оплата';
    const code = ['src/features/money/PaymentSheets.tsx', 'src/services/money.ts'];
    await s('phone-payment-prepay', 'Предоплата за детали', G, { code, links: X('phone-job') }, async () => {
      await job(j.lc, '', 1400);
      await tile('prepay');
    });
    await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
    const pay = async (id) => {
      await job(id, '', 1500);
      const b = page.locator('button').filter({ hasText: /^Оплата/ }).last();
      await b.click();
      await page.locator('[data-pay-save]').waitFor();
      await p.wait(900);
    };
    const way = async (re) => { await sh('button').filter({ hasText: re }).first().click(); await p.wait(600); };
    const L = X('phone-job-pay');
    await s('phone-payment', 'Оплата', G, { code, links: L }, () => pay(j.ready));
    await s('phone-payment-change', 'Наличные — сдача', G, { code, links: L }, async () => {
      await pay(j.ready);
      const i = sh('input').first();
      await i.fill('500');
      await p.wait(500);
    });
    await s('phone-payment-transfer', 'Перевод — номер', G, { code, links: L }, async () => {
      await pay(j.ready);
      await way(/^Перевод$/);
      await sh('[data-pay-reference] input, input[data-pay-reference]').first().fill('FT26359QK2');
      await p.wait(400);
    });
    await s('phone-payment-debt', 'В долг — подпись клиента', G, { code: [...code, 'src/ui/SignaturePad.tsx'], h: 1100, links: X('phone-job-pay') }, async () => {
      await pay(j.ready);
      await way(/^В долг$/);
      await sh('.mantine-Modal-body input:not([readonly])').first().fill('200').catch(() => 0);
      await p.wait(500);
      const c = sh('canvas').first();
      await c.scrollIntoViewIfNeeded();
      await p.wait(400);
      const x = await c.boundingBox();
      const pt = (a, b) => [x.x + x.width * a, x.y + x.height * b];
      await page.mouse.move(...pt(0.2, 0.62));
      await page.mouse.down();
      for (let k = 0; k <= 60; k++) { const q = k / 60; await page.mouse.move(...pt(0.2 + q * 0.52, 0.55 - 0.28 * Math.sin(q * 19) * (1 - q * 0.55) + 0.05 * Math.cos(q * 40))); }
      await page.mouse.up();
      await page.mouse.move(...pt(0.24, 0.8)); await page.mouse.down(); for (let k = 0; k <= 12; k++) await page.mouse.move(...pt(0.24 + k * 0.045, 0.8 - k * 0.012)); await page.mouse.up();
      await page.locator('.mantine-Modal-content').last().evaluate((m) => { for (const e of [m, ...m.querySelectorAll('*')]) if (e.scrollTop) e.scrollTop = 0; });
      await p.wait(500);
    });
    await s('phone-payment-company', 'Оплата компании — чек', G, { code, links: X('phone-job-debt') }, async () => {
      await pay(j.debt);
      await way(/^Чек$/);
      await sh('[data-pay-reference] input, input[data-pay-reference]').first().fill('000418');
      await p.wait(400);
    });
    await s('phone-payment-refund', 'Возврат денег', G, { code, links: X('phone-job-closed') }, async () => {
      await job(j.closed, '', 1400);
      await tile('refund');
      await sh('input').first().fill('84');
      await p.wait(400);
    });

    const H = 'Выдача';
    await s('phone-handover', 'Проверка перед выдачей', H, { code: ['HandoverChecks.tsx', 'JobPage.tsx'], fit: true, links: [...MAIN, ['[data-hand-over]', 'phone-handed-over']] }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const { addPayment } = await import('/src/services/money.ts'); const inv = await db.invoices.where('orderId').equals(o).first(); await addPayment(o, { kind: 'payment', method: 'card', amountFils: inv.totalFils }); }, j.ready);
      await job(j.ready, '', 1600);
      const chips = p.sel('.handover-checks .chip');
      await chips.first().waitFor();
      const n = await chips.count();
      for (let i = 0; i < n; i++) if ((await chips.nth(i).getAttribute('aria-pressed')) !== 'true') { await chips.nth(i).click(); await p.wait(350); }
      await p.wait(400);
    });
    await s('phone-handed-over', 'Выдана — «Отменить»', H, { code: ['JobPage.tsx', 'src/ui/components.tsx'], toasts: true, links: [['.board-card', 'phone-job']] }, async () => {
      await job(j.ready, '', 1500);
      await ev(() => { const s = document.createElement('style'); s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
      await page.locator('[data-hand-over]').last().click();
      await page.locator('.mantine-Notification-root').first().waitFor();
      await p.wait(900);
    });
  },

  /* ---- the battery's warranty card */
  async warranty({ p, page, j, job, line, ev, s, sh }) {
    const G = 'Выдача';
    const code = ['src/features/warranty/WarrantySheet.tsx', 'src/services/warranties.ts'];
    const o = await ev(async () => {
      const orders = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll, lineDone } = await import('/src/services/flow.ts');
      const { setAiTransport } = await import('/src/services/ai.ts');
      setAiTransport(async (q) => (q === 'status' ? { ok: true, on: true } : q === 'warranty' ? { isCard: true, code: 'WX-4471-209', serial: '', brand: 'SAMPLECELL', size: 'D75L', months: 18, date: new Date().toLocaleDateString('en-GB'), plate: 'K 61218', confidence: 0.93 } : { ok: false }));
      const x = await orders.checkIn({ plate: { emirate: 'DXB', code: 'K', number: '61218' }, make: 'Kia', model: 'Sportage', year: 2020, name: 'Mariam Saeed', phone: '050 612 1800', docLanguage: 'en', complaint: 'Does not start in the morning', arrivedNow: true });
      const bat = await addItem(x.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 75AH', qty: 1, unitPriceFils: 38000 });
      await addItem(x.id, { kind: 'labor', block: 'A', titleEn: 'ALTERNATOR CHECK', qty: 1, unitPriceFils: 5000 });
      await approveAll(x.id);
      await lineDone(bat.id, true);
      return x.id;
    });
    await s('phone-job-warranty', 'Аккумулятор — «Гарантия?»', G, { code: ['JobPage.tsx', 'src/features/warranty/WarrantySheet.tsx'], links: [...MAIN, ['[data-line-warranty]', 'phone-warranty']] }, async () => {
      await job(o, '', 1500);
      await p.sel('[data-line-warranty]').first().waitFor();
    });
    await s('phone-warranty-empty', 'Гарантия — снять карточку', G, { code, links: X('phone-job-warranty') }, async () => {
      await job(o, '', 1400);
      await p.sel('[data-line-warranty]').first().click();
      await page.locator('[data-warranty-sheet]').waitFor();
      await p.wait(800);
    });
    await s('phone-warranty', 'Гарантия — прочитана с фото', G, { code, keep: true, h: 960, links: X('phone-job-warranty') }, async () => {
      if (!(await page.locator('[data-warranty-sheet]').count())) { await job(o, '', 1400); await p.sel('[data-line-warranty]').first().click(); await page.locator('[data-warranty-sheet]').waitFor(); }
      await sh('[data-camera-input]').first().setInputFiles(__dirname + '/../../../server/ai-eval/media/warranty-1.jpg');
      await page.waitForFunction(() => [...document.querySelectorAll('input[data-warranty-code]')].some((i) => i.value === 'WX-4471-209'), null, { timeout: 12000 });
      await p.wait(1200);
    });
  },

  /* ---- the Job card: the car in 3D, its damage */
  async card({ p, page, j, job, line, ev, s, sh }) {
    const G = 'Job card';
    const code = ['JobCard.tsx', 'src/ui/Car3D.tsx', 'src/ui/car3d/scene.ts'];
    j.bmw = await ev(async () => {
      // the drawing stays in its canvas (the picture of it is taken after the frame)
      const was = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, opts) { return was.call(this, kind, /webgl/.test(kind) ? { ...opts, preserveDrawingBuffer: true } : opts); };
      const orders = await import('/src/services/orders.ts');
      const { db } = await import('/src/db/db.ts');
      const o = await orders.checkIn({ plate: { emirate: 'DXB', code: 'K', number: '7741' }, make: 'BMW', model: 'X5', year: 2021, vin: '5UXCR6C07M9F41820', name: 'Daniel Moreau', phone: '050 774 1200', docLanguage: 'en', complaint: 'Service A, front brake noise', arrivedNow: true });
      await db.vehicles.update(o.vehicleId, { color: 'Blue' });
      return o.id;
    });
    const openCard = async () => {
      await job(j.bmw, 'car', 1500);
      await p.sel('button.vin-chip[aria-label="Job card"]').first().click();
      await page.locator('.jc-full').waitFor();
      await page.waitForFunction(() => { const h = document.querySelector('.car3d'); const c = h?.querySelector('canvas.car3d-canvas'); return h && !h.hasAttribute('data-loading') && c && c.width > 0; }, null, { timeout: 60000 });
      await p.wait(1800);
    };
    const L = [['.jc-close', 'phone-job-car'], ['.jc-pdf', 'phone-jobcard-pdf'], ['.jc-color-pill', 'phone-jobcard-color'], ['.jc-body-pill:not(.jc-color-pill)', 'phone-jobcard-color']];
    await s('phone-jobcard-empty', 'Job card — отметок нет', G, { code, links: L }, openCard);
    await ev(async (o) => {
      const { getOrCreateInspection, addDamageMark, addMarkPhoto } = await import('/src/services/inspections.ts');
      const i = await getOrCreateInspection(o, 'intake');
      const im = await fetch('/cars/bmw-x5.jpg').then((r) => r.blob()).then(createImageBitmap);
      const pic = async (z, dx, dy) => { const c = new OffscreenCanvas(1200, 900); const s = Math.max(1200 / im.width, 900 / im.height) * z; c.getContext('2d').drawImage(im, (1200 - im.width * s) * dx, (900 - im.height * s) * dy, im.width * s, im.height * s); return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }); };
      const { db } = await import('/src/db/db.ts');
      const at = (n) => new Date(Date.now() - (40 - n) * 60e3).toISOString();
      const a = await addDamageMark(i.id, { view: 'left', x: 0.36, y: 0.55, type: 'scratch', part: 'doorFront.l', at: at(1) });
      const b = await addDamageMark(i.id, { view: 'front', x: 0.3, y: 0.62, type: 'dent', part: 'bumperFront', at: at(2) });
      await addDamageMark(i.id, { view: 'top', x: 0.5, y: 0.2, type: 'chip', part: 'bonnet', at: at(3) }).catch((e) => console.log(e.message));
      await addMarkPhoto(a.id, await pic(2.4, 0.62, 0.62)); await addMarkPhoto(a.id, await pic(3.2, 0.7, 0.7)); await addMarkPhoto(b.id, await pic(2.6, 0.12, 0.72));
      void db;
      window.__marks = [a.id, b.id];
    }, j.bmw);
    await s('phone-jobcard', 'Job card — повреждения машины', G, { code, links: [...L, ['.jc-row', 'phone-jobcard-point']] }, openCard);
    await s('phone-jobcard-point', 'Точка повреждения', G, { code, links: L }, async () => {
      await openCard();
      await page.locator('.jc-row').first().click();
      await p.wait(1800);
    });
    await s('phone-jobcard-parts', 'Другая деталь', G, { code, keep: true, links: L }, async () => {
      await page.locator('.jc-row[data-active] .jc-part').first().click();
      await p.wait(900);
    });
    await s('phone-jobcard-color', 'Цвет и кузов', G, { code, links: L }, async () => {
      await openCard();
      await page.locator('.jc-color-pill').click();
      await p.wait(900);
    });
    await s('phone-jobcard-pdf', 'Job card — PDF', G, { code: ['src/pdf/JobCardPdf.tsx', 'src/ui/PdfViewer.tsx'], links: [['[data-pdf-close]', 'phone-jobcard']] }, async () => {
      await openCard();
      await page.locator('.jc-pdf').click();
      await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 45000 });
      await p.wait(1800);
    });
  },

  /* ---- a diagram outlined, a round video, the scanner's report */
  async film({ p, page, j, job, line, ev, s, sh }) {
    const G = 'Съёмка, схема, сканер';
    await ev(async ({ o, pads }) => {
      const { addDiagram } = await import('/src/services/diagramSheet.ts');
      const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1200, 900); g.strokeStyle = '#1d2a38'; g.lineWidth = 4; g.fillStyle = '#fff';
      const ring = (x, y, rx, ry, w = 4) => { g.lineWidth = w; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); g.stroke(); };
      // the disc
      ring(860, 450, 150, 300); ring(842, 450, 150, 300); ring(842, 450, 84, 168); ring(842, 450, 40, 80); for (let k = 0; k < 5; k++) { const a = k * 1.2566; ring(842 + 62 * Math.cos(a), 450 + 124 * Math.sin(a), 9, 16, 3); }
      // the pads
      const pad = (x) => { g.lineWidth = 4; for (const d of [16, 0]) { g.beginPath(); g.moveTo(x + d - 40, 330); g.quadraticCurveTo(x + d - 86, 450, x + d - 40, 570); g.lineTo(x + d + 20, 560); g.quadraticCurveTo(x + d - 20, 450, x + d + 20, 340); g.closePath(); g.fill(); g.stroke(); } };
      pad(600); pad(500);
      // the caliper
      g.beginPath(); g.moveTo(150, 260); g.lineTo(330, 230); g.lineTo(390, 290); g.lineTo(390, 620); g.lineTo(330, 680); g.lineTo(150, 640); g.quadraticCurveTo(210, 450, 150, 260); g.closePath(); g.fill(); g.stroke(); ring(300, 380, 44, 60); ring(300, 530, 44, 60); ring(300, 380, 26, 36, 3); ring(300, 530, 26, 36, 3);
      g.beginPath(); g.setLineDash([14, 12]); g.lineWidth = 2; g.moveTo(400, 450); g.lineTo(700, 450); g.stroke(); g.setLineDash([]);
      // the numbers
      g.fillStyle = '#1d2a38'; g.font = '600 34px Arial'; g.lineWidth = 2; for (const [n, x, y, tx, ty] of [['45018', 270, 235, 170, 130], ['45022', 560, 335, 500, 180], ['45251', 880, 160, 960, 80], ['90113', 842, 540, 960, 800]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(tx + 40, ty + 12); g.stroke(); g.fillText(n, tx, ty); }
      g.font = '28px Arial'; g.fillText('FRONT BRAKE', 60, 860);
      await addDiagram(pads, await new Promise((r) => c.toBlob(r, 'image/png')));
      void o;
    }, { o: j.price, pads: j.ids.pads });
    const viewer = async () => {
      await job(j.price, '', 1400);
      await line(j.ids.pads).click();
      await sh('[data-line-media] .line-media-tile[data-kind="diagram"]').waitFor();
      await p.wait(900);
      await sh('[data-line-media] .line-media-tile[data-kind="diagram"]').click();
      await page.locator('.viewer [data-mark-open]').waitFor();
      await p.wait(1000);
    };
    await s('phone-diagram', 'Схема детали', G, { code: ['src/ui/PhotoViewer.tsx', 'PartPictures.tsx'], links: [['.viewer [data-mark-open]', 'phone-diagram-mark']] }, viewer);
    await s('phone-diagram-mark', 'Обвести деталь на схеме', G, { code: 'MarkEditor.tsx', keep: true }, async () => {
      if (!(await page.locator('.viewer [data-mark-open]').count())) await viewer();
      await page.locator('.viewer [data-mark-open]').click();
      const pic = page.locator('[data-mark-layer] [data-mark-pic]');
      await pic.locator('img').waitFor();
      await p.wait(700);
      const b = await pic.boundingBox();
      const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
      await page.mouse.move(...at(0.35, 0.33));
      await page.mouse.down();
      await page.mouse.move(...at(0.45, 0.5), { steps: 5 });
      await page.mouse.move(...at(0.55, 0.67), { steps: 5 });
      await page.mouse.up();
      await page.locator('[data-mark-layer] .mark-oval').first().waitFor();
      await p.wait(600);
    });
    await ev(() => { const l = document.querySelector('[data-mark-layer]'); void l; });
    await page.locator('[data-mark-layer]').getByRole('button', { name: 'Готово' }).click().catch(() => 0);
    await p.wait(700);
    await s('phone-circle', 'Кружочек — запись', G, { code: 'CircleNote.tsx' }, async () => {
      await ev(async () => {
        const im = await fetch('/cars/nissan-patrol.jpg').then((r) => r.blob()).then(createImageBitmap);
        const c = document.createElement('canvas'); c.width = 960; c.height = 960; const g = c.getContext('2d');
        const k = (960 / im.height) * 2.5;
        const draw = () => { g.drawImage(im, (960 - im.width * k) * 0.55, (960 - im.height * k) * 0.72, im.width * k, im.height * k); };
        draw(); setInterval(draw, 60);
        navigator.mediaDevices.getUserMedia = async (o) => { const s = c.captureStream(30); if (o.audio) { const a = new AudioContext(); const osc = a.createOscillator(); const d = a.createMediaStreamDestination(); osc.connect(d); osc.start(); for (const x of d.stream.getAudioTracks()) s.addTrack(x); } return s; };
      });
      await job(j.work, 'notes', 1500);
      const b = await page.locator('[data-note-circle]').last().boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 12000 });
      await p.wait(7000);
    });
    await page.locator('.circle-layer button').first().click().catch(() => 0);
    await p.wait(900);
    await ev(async (o) => {
      const { db, uid } = await import('/src/db/db.ts');
      const when = new Date(Date.now() - 70 * 60e3).toISOString();
      await db.orders.update(o, { obdScans: [{ id: uid(), importedAt: when, testedAt: when, tool: 'LAUNCH X-431', vin: '1N4AL3AP8JC120846', odometer: { value: 87420, unit: 'km' }, codes: [
        { code: 'P0420', full: 'P0420-00', description: 'Catalyst System Efficiency Below Threshold Bank 1', state: 'Current', system: 'Engine Control Module (ECM)' },
        { code: 'P0171', full: 'P0171-00', description: 'System Too Lean Bank 1', state: 'Pending', system: 'Engine Control Module (ECM)' },
        { code: 'B1428', full: 'B1428-11', description: 'A/C Refrigerant Pressure Sensor Circuit Low', state: 'Current', system: 'HVAC' },
        { code: 'U1000', full: 'U1000-00', description: 'CAN Communication Circuit', state: 'History', system: 'Body Control Module (BCM)' }] }] });
    }, j.miss);
    await s('phone-obd', 'Отчёт сканера', G, { code: 'ObdScan.tsx', links: X('phone-job-car') }, async () => {
      await job(j.miss, 'car', 1600);
      await p.sel('.job-obd').first().click();
      await p.wait(1000);
    });
  },
};

async function answer({ p, page, j, job, line, ev, s, extra, sh, shut }, kind) {
  const G = 'Клиент ответил';
  const code = ['CustomerAnswer.tsx', 'src/services/customerReply.ts'];
  const C = 'c-khalid@lid';
  await ev(async ({ o, C }) => {
    const w = window.__wa;
    const { runAt } = await import('/src/domain/dates.ts');
    const { sendVersion } = await import('/src/services/estimate.ts');
    const { syncStage } = await import('/src/services/flow.ts');
    w.chats.push({ id: C, name: 'Khalid Mansour', group: false, phone: '971508045080', unread: 1, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null });
    w.messages[C] = [];
    await runAt(new Date(Date.now() - 185 * 60e3).toISOString(), async () => { await sendVersion(o, { via: 'whatsapp' }); await syncStage(o); });
    const m = await import('/src/services/whatsapp.ts');
    await m.loadChats(true);
  }, { o: j.lc, C });
  let n = 0;
  const says = (text, min = 12 - 3 * n) => ev(({ C, text, id, min }) => { const t = Date.now() - min * 60e3; window.__wa.messages[C] = [{ id, chat: C, t, me: false, type: 'chat', text, ack: 0 }]; Object.assign(window.__wa.chats.find((x) => x.id === C), { t, last: { id, t, me: false, type: 'chat', text, ack: 0 } }); return import('/src/services/whatsapp.ts').then((m) => m.loadChats(true)); }, { C, text, id: 'false_' + C + '_A' + ++n, min });
  const ans = (name, title, text, more = {}) => s(name, title, G, { code, fit: true, links: MAIN, ...more }, async () => {
    await says(text);
    await job(j.lc, '', 1600);
    await p.sel('[data-customer-answer]').first().waitFor({ timeout: 12000 });
    await p.wait(700);
  });
  if (kind === 'partly') await ans('phone-answer-partly', 'Согласен на часть', 'Ok only the water pump and the drive belt');
  if (kind === 'refused') await ans('phone-answer-refused', 'Отказался', 'No, not now');
  if (kind === 'which') await ev(async () => {
    const { db } = await import('/src/db/db.ts');
    const { runAt } = await import('/src/domain/dates.ts');
    const { sendVersion, addItem } = await import('/src/services/estimate.ts');
    const { syncStage } = await import('/src/services/flow.ts');
    const orders = await import('/src/services/orders.ts');
    const c = (await db.customers.toArray()).find((x) => x.name === 'Khalid Mansour');
    const o = await runAt(new Date(Date.now() - 100 * 60e3).toISOString(), () => orders.checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'R', number: '51160' }, make: 'Lexus', model: 'RX', year: 2020, name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true }));
    await runAt(new Date(Date.now() - 45 * 60e3).toISOString(), async () => { await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'REAR BRAKE PADS', qty: 1, unitPriceFils: 28000 }); await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 12000 }); await sendVersion(o.id, { via: 'whatsapp' }); await syncStage(o.id); });
  });
  if (kind === 'which') await ans('phone-answer-which', 'За какую машину', 'Ok, do it');
}
