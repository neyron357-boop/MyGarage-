/* What fix-pc-owner.cjs changes in the areas' scripts, and its own new boards. */
exports.need = `() => { const m = [...document.querySelectorAll('.mantine-Modal-content')].pop(); if (!m) return 0; let need = 0; for (const e of [m, ...m.querySelectorAll('*')]) { const y = getComputedStyle(e).overflowY; if ((y === 'auto' || y === 'scroll') && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 160) need = Math.max(need, e.scrollHeight - e.clientHeight); } const r = m.getBoundingClientRect(); return need ? Math.min(2400, Math.ceil((r.height + need) / 0.88) + 40) : r.height > innerHeight * 0.96 ? Math.ceil(r.height + 80) : 0; }`;
exports.title = {
  'pc-board-hover': 'Карточка под мышью', 'pc-job-delete': 'Удалить заказ с документами', 'pc-money-statement': 'Выписка из долгов',
  'owner-paste': 'Вставлена не та ссылка', 'owner-history-when': 'Когда', 'owner-history-what': 'На что', 'owner-link-off': 'Ссылка владельца выключена', 'owner-lost': 'Первый вход: нет связи',
  'pc-settings-reset': 'Удалить все данные',
};
/** The right column of an order from its top. */
const ASIDE = `await ev(() => { for (const e of [document.querySelector('.job-desk-aside'), ...document.querySelectorAll('.job-desk-aside *')]) if (e?.scrollTop) e.scrollTop = 0; }); await p.wait(400);`;
exports.patch = {
  'cap-extra-docs.cjs': [
    ["const OUT = path.join(__dirname, 'docs');", "const OUT = path.join(__dirname, 'tmp-fix3/docs');"],
    ["path.join(__dirname, 'tmp-extra', 'docs.json')", "path.join(__dirname, 'tmp-fix3', 'docs.json')"],
    ["color: 'Black', name: 'Nadia Karim'", "color: 'Blue', name: 'Nadia Karim'"],
    ["{ color: 'Black' }", "{ color: 'Blue' }"],
    ["i.amountFils === 120000)", `i.amountFils === ${+process.env.PAID || 105000})`],
    ["const p = await open(b, 'phone');", "const p = await open(require('./fix-pc-owner.cjs').evening(b), 'phone');"],
  ],
  'cap-money-seed.cjs': process.argv[3] === 'docs' ? [["g.fillStyle = '#b9b3a7';", "g.fillStyle = '#fbfaf6';"]] : [],
  'cap-extra-client.cjs': [
    ["const b = await launch();", "const b = require('./fix-pc-owner.cjs').evening(await launch());"],
    ["await p.onLink('now');\n    await p.snap('client-wide', 'На компьютере', { group: 'На компьютере', links: LINKS, fit: true, max: 7000 });",
      "await p.page.evaluate(() => { const nav = document.querySelector('.cp-nav'); const put = () => { for (const a of nav.querySelectorAll('[data-to]')) if (a.hasAttribute('data-on') !== (a.dataset.to === 'now')) a.toggleAttribute('data-on', a.dataset.to === 'now'); }; put(); new MutationObserver(put).observe(nav, { subtree: true, attributes: true, attributeFilter: ['data-on'] }); });\n    await p.snap('client-wide', 'На компьютере', { group: 'На компьютере', links: LINKS, fit: true, max: 7000 });"],
  ],
  'cap-extra-owner.cjs': [
    ["const b = await launch();", "const b = require('./fix-pc-owner.cjs').evening(await launch());"],
    ["await p.snap(name, title, { group: 'История', code: 'history.tsx parts.tsx', links: [['.sheet .items .cell', chip", "await p.snap(name, title, { group: 'История', code: 'history.tsx parts.tsx', ...(chip === 'who' ? { h: +process.env.WHO_H || 1240 } : {}), links: [['.sheet .items .cell', chip"],
  ],
  'cap-pc1.cjs': [
    ["['statement', 'pc-job-statement']", "['statement', 'pc-money-statement']"],
    ["['[data-hand-over]', 'pc-job-closed']", "['[data-hand-over]', 'pc-handed-over']"],
    ["await s('pc-job-notes', 'Вкладка «История»', G, { code: ['HistoryFeed.tsx', 'Notes.tsx'], links:", "await s('pc-job-notes', 'Вкладка «История»', G, { code: ['HistoryFeed.tsx', 'Notes.tsx'], fit: true, max: 2400, links:"],
    ["() => job(j.work, 'notes', 2000));", "async () => { await job(j.work, 'notes', 2000); await page.waitForFunction(() => [...document.querySelectorAll('.hf-media img')].length > 5 && [...document.querySelectorAll('.hf-media button')].every((b) => b.querySelector('img')?.naturalWidth || !b.querySelector('img,.media-ph,div')), null, { timeout: 12000 }).catch(() => console.log('note: a tile is empty')); await p.wait(1500); });", true],
    ["await s('pc-job-pick', 'Выбор позиций', G, { links:", "await s('pc-job-pick', 'Выбор позиций', G, { h: 1080, links:"],
    ["for (const n of [0, 1, 2]) await page.locator('.job-lines .list-row').nth(n).click(AT); await p.wait(500); });", `for (const n of [0, 1, 2]) await page.locator('.job-lines .list-row').nth(n).click(AT); ${ASIDE} });`],
    ["{ code: 'JobActions.tsx', links: JL('pc-line-agreed') }", "{ code: 'JobActions.tsx', h: 1100, links: JL('pc-line-agreed') }"],
    ["e.scrollTop = 9999; }); await p.wait(500); });\n  await s('pc-job-status'", "e.scrollTop = 0; }); await p.wait(500); });\n  await s('pc-job-status'"],
    ["{ code: 'VinCatalogs.tsx', links: X('pc-line') }", "{ code: 'VinCatalogs.tsx', sheet: true, links: X('pc-line') }"],
    ["e.scrollTop = 9999; }); await p.wait(600); });\n  await s('pc-line-supplier'", "e.scrollTop = 0; }); await p.wait(600); });\n  await s('pc-line-supplier'"],
    ["{ code: 'GallerySheet.tsx', links: [['.mantine-Modal-close', 'pc-job-notes']", "{ code: 'GallerySheet.tsx', sheet: true, links: [['.mantine-Modal-close', 'pc-job-notes']"],
    ["{ code: ['ClientLink.tsx', 'src/services/clientPage.ts'], links: X('pc-job') }", "{ code: ['ClientLink.tsx', 'src/services/clientPage.ts'], sheet: true, links: X('pc-job') }"],
    ["await s('pc-twin', 'Доска и заказ рядом', G, { code, links: L }", "await s('pc-twin', 'Доска и заказ рядом', G, { code, h: 1160, links: L }"],
    ["await s('pc-twin-orders', 'Два заказа рядом', G, { code, links: L }", "await s('pc-twin-orders', 'Два заказа рядом', G, { code, h: 1330, links: L }"],
    ["await s('pc-twin-new', 'Новый заказ рядом с открытым', G, { code, links: L }", "await s('pc-twin-new', 'Новый заказ рядом с открытым', G, { code, h: 1420, links: L }"],
    ["await put(ids.belt, sup.oasis, 'Oasis Spare Parts', '15:30');\n    }", "await put(ids.belt, sup.oasis, 'Oasis Spare Parts', '15:30');\n      await (await import('/src/services/flow.ts')).agreeLines(lc, [ids.lcLabour], 'messenger');\n    }"],
    ["await ev(async ({ ids, sup }) => {\n      const { db } = await import('/src/db/db.ts');\n      const day", "await ev(async ({ ids, sup, lc }) => {\n      const { db } = await import('/src/db/db.ts');\n      const day"],
    ["}, { ids: j.ids, sup: j.sup });\n    await job(j.lc, '', 1700); await page.locator('[data-coming]')", "}, { ids: j.ids, sup: j.sup, lc: j.lc });\n    await job(j.lc, '', 1700); await page.locator('[data-coming]')"],
    ["await page.locator('.desk-appearance').waitFor(); await p.wait(700); });", "await page.locator('.desk-appearance').waitFor(); await p.wait(500); await page.locator('.desk-appearance label').filter({ hasText: /^Авто$/ }).click(); await p.wait(700); });"],
  ],
  'cap-pc2-pbase.cjs': [
    ["await page.locator('[data-mode=\"all\"]').click();", "if (!(await page.locator('[data-mode=\"all\"]').count())) await go('#/service', 1900); await page.locator('[data-mode=\"all\"]').click();"],
    ["await s('pc-service-all', 'Сервис: все машины', G, { code: S, fit: true, max: 1700,", "await s('pc-service-all', 'Сервис: все машины', G, { code: S, fit: true, max: 2600,"],
    ["{ code: src, fit: true, max: 1800, links: [...SIDE, ...N,", "{ code: src, fit: true, max: 9000, links: [...SIDE, ...N,"],
    ["await s('pc-settings-reset', 'Сброс раскрыт', G, { code, fit: true, max: 2000, links: [...SIDE, ...N] }, async () => { await tab(2000); await page.locator('.reset-list .list-row').first().click(); await p.wait(700); await ev(() => scrollTo(0, 0)); await ev(() => window.__hold()); });",
      "await s('pc-settings-reset', 'Удалить все данные', G, { code, links: X('pc-settings-data') }, async () => { await tab(2000); await page.locator('.reset-list .list-row').first().click(); await p.wait(700); await page.locator('.reset-list .list-row, .reset-list button').filter({ hasText: 'Удалить все данные' }).last().click(); await shown(900); await ev(() => window.__hold()); });"],
  ],
  'cap-pc2-pmoney.cjs': [
    ["await s('pc-money-expenses', 'Расходы', G, { fit: true, max: 1700,", "await s('pc-money-expenses', 'Расходы', G, { fit: true, max: 3000,"],
    ["G, { fit: true, max: 1700, links: K, code: tab === 'invoices'", "G, { fit: true, max: 5600, links: K, code: tab === 'invoices'"],
  ],
  'cap-pc2-pwa.cjs': [
    ["parts.wawrite = { seed: 'wa',", "Object.defineProperty(parts, 'wa', { value: wa, enumerable: false });\nparts.wawrite = { seed: 'wa',"],
    ["parts.zam = { seed: 'wa', async run(c) {", "parts.zam = { seed: 'wa', browser: require('./fix-pc-owner.pc2.cjs').served, async run(c) {"],
    ["G = 'Уведомления'; const N = ['src/features/notify/NotifyPage.tsx'];", "G = 'Уведомления'; const N = ['src/features/notify/NotifyPage.tsx']; await require('./fix-pc-owner.pc2.cjs').connect(c);"],
    ["const open = async (chat, ms = 1500, mode = null) => { await side(mode); await go('#/whatsapp', 500); await go('#/whatsapp/chat/' + encodeURIComponent(chat), ms);",
      "const open = async (chat, ms = 1500, mode = null) => { await side(mode); await go('#/whatsapp', 900); await page.locator(`[data-wa-tab=\"${chat === p.S ? 'suppliers' : chat === p.G ? 'work' : 'customers'}\"]`).first().click(); await p.wait(500); await p.go('#/whatsapp/chat/' + encodeURIComponent(chat), ms); await c.away();"],
  ],
};

/* ---------------------------------------------------------------- «ПК: доска и заказ» */
exports.pc1 = ({ X, J, B, SIDE, BAR, CARDS, ROWS, BOARD, HEADPC, ADDS, MAINB, LINES, JL, NAMES, AT }) => ({
  /* what the app itself says on an order */
  says: { async run({ p, page, j, ev, job, s }) {
    const G = 'Приложение подсказывает';
    await s('pc-job-from-chat', 'Заказ из WhatsApp — спросить цены', G, { links: JL('pc-line'), code: ['JobPage.tsx', 'Autopilot.tsx'], fit: true }, async () => {
      await ev(async (o) => { const { db } = await import('/src/db/db.ts'); await db.orders.update(o, { fromChat: { chat: window.__wa.G, msg: 'false_x@g.us_R1' } }); }, j.miss);
      await job(j.miss, '', 1900);
    });
    await s('pc-job-turns', 'Поставщики по очереди', G, { links: JL('pc-line'), code: ['JobPage.tsx', 'AskTurns.tsx'], fit: true }, async () => {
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
      await job(j.miss, '', 1900);
    });
    await s('pc-job-answer', 'Клиент ответил в WhatsApp', G, { links: [...JL('pc-line-agreed'), ['.sticky-bar button:last-of-type', 'pc-job'], ['.sticky-bar button:first-of-type', 'pc-job-refuse']], code: ['JobPage.tsx', 'CustomerAnswer.tsx'], fit: true }, async () => {
      await ev(async () => { const w = window.__wa; const { chatOfPhone } = await import('/src/services/whatsapp.ts'); const id = chatOfPhone('971501234567')?.id ?? w.C; (w.messages[id] ??= []).push({ id: 'false_' + id + '_ANS1', chat: id, t: Date.now() - 6 * 60e3, me: false, type: 'chat', text: 'Ok go ahead please', ack: 0 }); });
      await job(j.wait, '', 1400);
      await page.locator('[data-customer-answer]').first().waitFor();
      await p.wait(700);
    });
    await s('pc-job-pay-shot', 'Клиент прислал чек оплаты', G, { links: [...JL(), ['.sticky-bar button:last-of-type', 'pc-payment'], ['.sticky-bar button:first-of-type', 'pc-payment-debt']], code: ['JobPage.tsx', 'PaymentShot.tsx'], fit: true }, async () => {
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
        const phone = String(cust.whatsapp || cust.phone).replace(/\D/g, '');
        const w = window.__wa; const chat = w.chats.find((x) => x.phone === phone);
        const id = 'false_' + chat.id + '_PAY1'; w.files[id] = src;
        (w.messages[chat.id] ??= []).push({ id, chat: chat.id, t: Date.now() - 5 * 60e3, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', size: 90000, w: 600, h: 900 } });
      }, j.ready);
      await job(j.ready, '', 1700);
      await page.locator('[data-pay-shot]').first().waitFor();
      await p.wait(900);
    });
  } },
  checks: { async run({ p, page, j, ev, job, s }) {
    const G = 'Приложение подсказывает';
    await s('pc-job-stock', 'Деталь есть на складе', G, { links: JL('pc-line'), code: ['JobPage.tsx', 'src/services/stock.ts'], fit: true }, async () => {
      await ev(async () => { const { addStockPart } = await import('/src/services/stock.ts'); await addStockPart({ name: 'A/C COMPRESSOR', make: 'Nissan', model: 'Altima', kind: 'used', qty: 1, costFils: 30000, place: 'Shelf C' }); });
      await job(j.miss, '', 1800);
      await page.locator('[data-stock-offer]').first().waitFor();
    });
    await s('pc-job-not-gone', 'Сообщение не ушло — «Повторить»', G, { links: JL('pc-line'), code: ['JobPage.tsx', 'src/features/whatsapp/NotGone.tsx', 'src/services/waSentMarks.ts'], fit: true }, async () => {
      await job(j.price, '', 1400);
      await ev(async (o) => {
        const { holdMarks, settleMarks } = await import('/src/services/waSentMarks.ts');
        const key = 'quote:' + o;
        await holdMarks([{ key, title: 'Смета — Rahul Mehta', chat: '', parts: [], note: { orderId: o, kind: 'quote', lines: [] } }], []);
        await settleMarks([{ key, state: 'failed', error: 'номера нет в WhatsApp' }]);
      }, j.price);
      await page.locator('[data-wa-not-gone]').first().waitFor();
      await p.wait(700);
    });
    await s('pc-job-line-check', 'Проверка позиций перед отправкой', 'Смета клиенту', { sheet: true, code: ['LineCheck.tsx', 'QtyCheck.tsx'], links: [...X('pc-job-price'), ['[data-lines-check-go]', 'pc-quote-send']] }, async () => {
      await ev(async (o) => { const est = await import('/src/services/estimate.ts'); await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', detail: 'AFTERMARKET', unitPriceFils: 28000, qty: 1 }); const items = await (await import('/src/db/db.ts')).db.items.where('orderId').equals(o).toArray(); await est.updateItem(items.find((i) => i.titleEn === 'WATER PUMP' && !i.detail).id, { detail: 'GENUINE' }); await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNTING LEFT AND RIGHT', unitPriceFils: 31000, qty: 1 }); }, j.lc);
      await job(j.lc, '', 1900);
      await page.locator('[data-to-client]').first().click();
      await page.locator('[data-lines-check-sheet]').waitFor();
      await p.wait(1200);
    });
  } },
  prices: { async run({ p, page, j, ev, job, s }) {
    await s('pc-job-check-prices', 'Цены поставило приложение — проверить', 'Приложение подсказывает', { links: JL('pc-line'), fit: true }, async () => {
      await ev(async ({ o, l }) => { const est = await import('/src/services/estimate.ts'); await est.removeItem(l); await est.ensureLabourLine(o).catch((e) => console.log('labour', e.message)); }, { o: j.lc, l: j.ids.lcLabour });
      await job(j.lc, '', 1800);
    });
  } },
  opts: { async run({ p, page, j, ev, job, line, sh, s, away }) {
    await ev(async ({ pads }) => {
      const { addDiagram } = await import('/src/services/diagramSheet.ts');
      const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1200, 900); g.strokeStyle = '#1d2a38'; g.lineWidth = 4; g.fillStyle = '#fff';
      const ring = (x, y, rx, ry, w = 4) => { g.lineWidth = w; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); g.stroke(); };
      ring(860, 450, 150, 300); ring(842, 450, 150, 300); ring(842, 450, 84, 168); ring(842, 450, 40, 80); for (let k = 0; k < 5; k++) { const a = k * 1.2566; ring(842 + 62 * Math.cos(a), 450 + 124 * Math.sin(a), 9, 16, 3); }
      const pad = (x) => { g.lineWidth = 4; for (const d of [16, 0]) { g.beginPath(); g.moveTo(x + d - 40, 330); g.quadraticCurveTo(x + d - 86, 450, x + d - 40, 570); g.lineTo(x + d + 20, 560); g.quadraticCurveTo(x + d - 20, 450, x + d + 20, 340); g.closePath(); g.fill(); g.stroke(); } };
      pad(600); pad(500);
      g.beginPath(); g.moveTo(150, 260); g.lineTo(330, 230); g.lineTo(390, 290); g.lineTo(390, 620); g.lineTo(330, 680); g.lineTo(150, 640); g.quadraticCurveTo(210, 450, 150, 260); g.closePath(); g.fill(); g.stroke(); ring(300, 380, 44, 60); ring(300, 530, 44, 60); ring(300, 380, 26, 36, 3); ring(300, 530, 26, 36, 3);
      g.beginPath(); g.setLineDash([14, 12]); g.lineWidth = 2; g.moveTo(400, 450); g.lineTo(700, 450); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#1d2a38'; g.font = '600 34px Arial'; g.lineWidth = 2; for (const [n, x, y, tx, ty] of [['45018', 270, 235, 170, 130], ['45022', 560, 335, 500, 180], ['45251', 880, 160, 960, 80], ['90113', 842, 540, 960, 800]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(tx + 40, ty + 12); g.stroke(); g.fillText(n, tx, ty); }
      g.font = '28px Arial'; g.fillText('FRONT BRAKE', 60, 860);
      await addDiagram(pads, await new Promise((r) => c.toBlob(r, 'image/png')));
    }, { pads: j.ids.pads });
    await s('pc-diagram-mark', 'Обвести деталь на схеме', 'Позиция — поставщик и предложения', { code: ['MarkEditor.tsx', 'PartPictures.tsx'], links: [['[data-mg="done"]', 'pc-line']] }, async () => {
      await job(j.price, '', 1500);
      await line(j.ids.pads).click(AT);
      await sh('[data-line-media] .line-media-tile[data-kind="diagram"]').waitFor();
      await p.wait(900);
      await sh('[data-line-media] .line-media-tile[data-kind="diagram"]').click();
      await page.locator('.viewer [data-mark-open]').waitFor();
      await p.wait(1000);
      await page.locator('.viewer [data-mark-open]').click();
      const pic = page.locator('[data-mark-layer] [data-mark-pic]');
      await pic.locator('img').waitFor();
      await p.wait(700);
      const b = await pic.boundingBox();
      const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
      await page.mouse.move(...at(0.36, 0.34)); await page.mouse.down(); await page.mouse.move(...at(0.45, 0.5), { steps: 5 }); await page.mouse.move(...at(0.55, 0.67), { steps: 5 }); await page.mouse.up();
      await page.locator('[data-mark-layer] .mark-oval').first().waitFor();
      await ev(() => { for (const e of document.querySelectorAll('[data-mark-layer] button')) if (/Готово|Отмена/.test(e.textContent)) e.dataset.mg = 'done'; });
      await p.wait(600);
    });
    await page.locator('[data-mark-layer]').getByRole('button', { name: 'Готово' }).click().catch(() => 0);
    await p.wait(700);
    await page.keyboard.press('Escape'); await p.wait(500);
    await s('pc-invoice-discount', 'Скидка в готовом инвойсе', 'Инвойс', { sheet: true, code: 'src/features/money/DiscountSheet.tsx', links: X('pc-job-pay') }, async () => {
      await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
      await job(j.ready, '', 1600);
      await page.locator('.add-extra[aria-label^="Скидка"]').first().click();
      await p.wait(900);
      await sh('label').filter({ hasText: /^%$/ }).first().click().catch(() => page.locator('.mantine-Modal-content').last().getByText('%', { exact: true }).first().click());
      await p.wait(400);
      await sh('.chip').filter({ hasText: /^10 %$/ }).first().click();
      await p.wait(600);
    });
    await s('pc-quote-options', 'Варианты сметы', 'Смета клиенту', { sheet: true, code: 'QuoteOptions.tsx', links: [...X('pc-job-price'), ['[data-qo-send]', 'pc-quote-send']] }, async () => {
      await ev(async ({ o, ids }) => {
        const est = await import('/src/services/estimate.ts');
        const q = await import('/src/services/quoteOptions.ts');
        const copy = await est.addItem(o, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', detail: 'AFTERMARKET · BREMBO', unitPriceFils: 13000, costPriceFils: 8500 });
        await q.addQuoteOption(o); await q.addQuoteOption(o);
        const { db } = await import('/src/db/db.ts');
        const now = (await db.orders.get(o)).quoteOptions;
        await db.orders.update(o, { quoteOptions: now.map((x, i) => ({ ...x, name: i ? 'Aftermarket' : 'Genuine', itemIds: i ? [copy.id, ids.padsWork, ids.skim] : [ids.pads, ids.padsWork, ids.skim] })) });
      }, { o: j.price, ids: j.ids });
      await job(j.price, '', 1700);
      await page.getByRole('button', { name: /Варианты клиенту/ }).last().click();
      await page.locator('.mantine-Modal-content').last().waitFor();
      await p.wait(1300);
    });
  } },
  choice: { async run({ p, page, j, ev, job, s }) {
    await s('pc-job-choice', 'Группы — варианты на выбор', 'Несколько позиций и группы', { links: JL('pc-line'), code: ['JobPage.tsx', 'LineGroups.tsx'], fit: true }, async () => {
      await ev(async (o) => {
        const { addLineGroup, renameLineGroup, setGroupsAre } = await import('/src/services/lineGroups.ts');
        const est = await import('/src/services/estimate.ts');
        const add = (g, kind, titleEn, f, x = {}) => est.addItem(o, { kind, block: 'A', titleEn, unitPriceFils: f, group: g, ...x });
        const second = await addLineGroup(o, 'parts');
        await renameLineGroup(o, second.id, 'Front brakes');
        await add(second.id, 'part', 'FRONT BRAKE PADS', 24000, { detail: 'GENUINE' });
        await add(second.id, 'part', 'FRONT BRAKE DISCS', 68000);
        await add(second.id, 'labor', 'BRAKE SERVICE', 15000);
        await setGroupsAre(o, 'choice');
      }, j.lc);
      await job(j.lc, '', 1700);
      await page.locator('.lg-tabs [role="tab"], .lg-tabs button').nth(1).click();
      await p.wait(900);
    });
  } },
  /* what comes over the board by itself */
  notices: { seed: 'day', async run({ p, page, j, ev, s }) {
    const G = 'Сообщения на доске';
    await ev(NAMES);
    await s('pc-update-bar', 'Вышла новая версия', G, { links: BOARD, code: ['src/ui/pwa.tsx'] }, async () => {
      await p.go('#/', 1800);
      await ev(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
      await page.locator('.update-bar').waitFor();
      await p.wait(900);
    });
    await ev(() => document.querySelector('.update-bar')?.remove());
    await s('pc-ai-notice', 'ИИ завёл заказ из чата', G, { toasts: true, links: [['[data-ai-notice]', 'pc-job-look'], ...BOARD], code: ['src/features/ai/AiNotices.tsx'] }, async () => {
      await ev(() => { const s = document.createElement('style'); s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
      await p.go('#/', 1500);
      await ev(async (id) => {
        const { db } = await import('/src/db/db.ts');
        const o = await db.orders.get(id); const v = await db.vehicles.get(o.vehicleId);
        (await import('/src/services/ai.ts')).notifyAi({ kind: 'request', orderId: o.id, number: o.number, car: v.make + ' ' + v.model, undo: async () => {} });
      }, j.tucson);
      await page.locator('[data-ai-notice]').first().waitFor();
      await p.wait(1000);
      // the ring of the time that runs out: caught at one place
      await ev(() => { for (const a of document.getAnimations()) if (a.effect?.target?.closest?.('[data-ai-notice], .mantine-Notifications-root')) { try { a.pause(); } catch { /* done */ } } });
    });
  } },
  /* the words of the screen in Russian; the plate; the VIN read */
  car: { seed: 'day', async run({ p, page, j, ev, job, s, sh }) {
    await ev(NAMES);
    await page.route(/nhtsa|vpic/, (r) => r.abort());
    await ev(async () => { (await import('/src/services/ai.ts')).setAiTransport(async (path) => (path === 'status' ? { ok: true, on: true } : path === 'translate' || path === 'ask' ? { ok: true, text: 'Стук спереди слева на кочках', from: 'en' } : path === 'vin-photo' ? { reads: [{ vin: 'KNAPM81A8L7004162', unsure: [8], year: 2020, model: 'a' }] } : Promise.reject(new Error('no')))); });
    await s('pc-select-translate', 'Перевод выделенного текста', 'Вкладки и действия заказа', { links: HEADPC, code: ['src/ui/SelectionTranslate.tsx'] }, async () => {
      await job(j.tucson, '', 1800);
      const h = page.locator('.job-complaint').first();
      await h.waitFor();
      const box = await h.evaluate((el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while (w.nextNode()) if (w.currentNode.data.trim().length > 8) n = w.currentNode; const r = document.createRange(); r.selectNodeContents(n); const x = getSelection(); x.removeAllRanges(); x.addRange(r); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
      await page.mouse.click(box.x + 60, box.y + box.h / 2, { button: 'right' });
      await page.getByRole('menuitem', { name: 'Перевести на русский' }).click();
      await page.locator('[data-sel-translate="done"]').waitFor({ timeout: 10000 });
      await ev(() => getSelection()?.removeAllRanges());
      await p.wait(500);
    });
    await page.keyboard.press('Escape');
    const id = await ev(async (car) => {
      const { checkIn } = await import('/src/services/orders.ts'); const { setCover } = await import('/src/services/cover.ts'); const { db } = await import('/src/db/db.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: '', number: '' }, make: 'Toyota', model: 'Fortuner', year: 2021, name: 'Saif Al Mazrouei', phone: '050 555 7319', docLanguage: 'en', complaint: 'Noise from the rear axle', arrivedNow: true });
      const n = await db.orders.get(o.id);
      await setCover(n.vehicleId, await fetch(car).then((r) => r.blob()), o.id).catch((e) => console.log(e.message));
      return o.id;
    }, 'data:image/jpeg;base64,' + require('fs').readFileSync(__dirname + '/pics/fortuner.jpg', 'base64'));
    const G = 'Клиент, машина, механик';
    await s('pc-plate', 'Указать номер машины', G, { sheet: true, links: X('pc-job-look'), code: ['PlateRead.tsx'] }, async () => {
      await job(id, '', 2600);
      if (!(await page.locator('[data-plate-sheet]').count())) await page.locator('[data-add-plate]').first().click();
      await page.locator('[data-plate-sheet]').waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-plate-sheet] .car-shot[data-state="reading"]'), null, { timeout: 60000 }).catch(() => 0);
      await p.wait(1200);
    });
    await s('pc-vin-read', 'Проверка VIN', G, { sheet: true, links: X('pc-job'), code: ['VinRead.tsx'] }, async () => {
      const v = await ev(async (id) => {
        const { db } = await import('/src/db/db.ts'); const { setVinPhoto } = await import('/src/services/cover.ts');
        const vin = document.createElement('canvas'); vin.width = 1200; vin.height = 800; const v = vin.getContext('2d');
        const bg = v.createLinearGradient(0, 0, 1200, 800); bg.addColorStop(0, '#41474e'); bg.addColorStop(1, '#262a2f'); v.fillStyle = bg; v.fillRect(0, 0, 1200, 800);
        v.fillStyle = '#c9ced4'; v.beginPath(); v.roundRect(90, 170, 1020, 460, 18); v.fill();
        v.fillStyle = '#1c2026'; v.font = 'bold 46px Arial'; v.fillText('KIA MOTORS CORPORATION', 140, 255); v.font = '30px Arial'; v.fillText('GVWR  2050 KG     03 / 2020', 140, 315); v.font = 'bold 68px Consolas'; v.fillText('KNAPM81ABL7004162', 140, 430); v.font = '30px Arial'; v.fillText('VEHICLE IDENTIFICATION NO.', 140, 490); v.fillText('COLOR  UD     TRIM  WK', 140, 555);
        const o = await db.orders.get(id); await db.vehicles.update(o.vehicleId, { vin: undefined });
        await setVinPhoto(o.vehicleId, new File([await new Promise((r) => vin.toBlob(r, 'image/jpeg', 0.9))], 'vin.jpg', { type: 'image/jpeg' }));
        return o.vehicleId;
      }, j.sportage);
      await job(j.sportage, '', 2000);
      await ev(async (v) => { const m = await import('/src/features/job/VinRead.tsx'); m.readVin(v, (k) => k); }, v);
      for (let i = 0; i < 45; i++) { await p.wait(1000); await ev(async (v) => (await import('/src/features/job/VinRead.tsx')).openVinCheck(v), v); if (await page.locator('.mantine-Modal-content').count()) break; }
      await page.locator('.mantine-Modal-content').last().waitFor();
      await p.wait(1300);
    });
  } },
});

/* ---------------------------------------------------------------- «ПК: деньги, WhatsApp, база» */
exports.pc2 = (k) => require('./fix-pc-owner.pc2.cjs').parts(k);
