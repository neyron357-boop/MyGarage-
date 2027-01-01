/* «ПК: доска и заказ» — the board, the search, the shell and the order on the PC.  node cap-pc1.cjs <part>…   (ONLY=name,name — only these; PROBE=file — a try) */
const fs = require('fs');
const { open, req, RAW } = require('./lib.cjs');
const { seed } = require('./cap-job-seed.cjs');
const { day } = require('./cap-pc1-seed.cjs');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const J = 'src/features/job/';
const TMP = __dirname + '/tmp-pc1';
const X = (to) => [['.mantine-Modal-close', to]];

const launchRu = async () => {
  const { chromium } = req('playwright');
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--lang=ru-RU', '--enable-unsafe-swiftshader'];
  for (const channel of [undefined, 'chrome', 'msedge']) try { return await chromium.launch({ ...(channel ? { channel } : {}), args }); } catch { /* next */ }
  throw new Error('no browser');
};

/** The garage's WhatsApp as it is on the server: queues, «Позже», real answers of the outbox; the owner's chat. */
const server = (page) => page.evaluate(async () => {
  const w = window.__wa;
  const { db } = await import('/src/db/db.ts');
  const { setWaTransport, refreshWa, loadChats } = await import('/src/services/whatsapp.ts');
  const { saveWaAuto } = await import('/src/services/waAuto.ts');
  w.sent = [];
  Object.assign(w.state, { turns: true, later: true });
  const omar = '971501230000@c.us';
  w.chats.push({ id: omar, name: 'Omar', group: false, phone: '971501230000', unread: 0, t: Date.now() - 9 * 36e5, archived: false, pinned: false, muted: false, self: false, last: null });
  w.messages[omar] = [];
  await db.settings.update('main', { cashStartFils: 300000 });
  await saveWaAuto('boss', { to: { chat: omar, name: 'Omar' }, on: false });
  const chatOf = (phone) => w.chats.find((c) => c.phone === String(phone).replace(/\D/g, ''))?.id;
  setWaTransport(async (p, init) => {
    await new Promise((r) => setTimeout(r, 30));
    if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, ...w.state };
    if (p === 'chats') return { chats: w.chats, total: w.chats.length, unread: 4 };
    if (p === 'messages') return { messages: [...(w.messages[init?.query?.chat] ?? [])], more: false };
    if (p === 'number') { const ph = init?.query?.phone ?? init?.body?.phone ?? ''; return { ok: true, chat: chatOf(ph) ?? String(ph).replace(/\D/g, '') + '@c.us' }; }
    if (p === 'outbox') { const items = init?.body?.items ?? []; w.sent.push(...items); return { ok: true, items: items.map((x) => ({ key: x.key, state: w.queue ? 'queued' : 'sent', at: Date.now() })), queued: 0, failed: 0, sent: items.length }; }
    if (p === 'send' || p === 'file') { const id = p === 'send' ? init.body.chat : init.query.chat; const m = { id: 'true_' + id + '_' + Math.random().toString(36).slice(2, 10), chat: id, t: Date.now(), me: true, type: p === 'send' ? 'chat' : /^image/.test(init.file.type) ? 'image' : 'document', text: p === 'send' ? init.body.text : (init.query.caption ?? ''), ack: 1, ...(p === 'file' ? { file: { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } } : {}) }; (w.messages[id] ??= []).push(m); return { ok: true, msg: m }; }
    if (p === 'presence') return { online: false, typing: null };
    if (p === 'participants') return { people: [{ id: '971559990000@c.us', name: 'Rashid' }, { id: '971551112233@c.us', name: 'Imran' }] };
    return { ok: true };
  }, (kind, id) => (kind === 'media' ? (w.files[id] ?? '') : ''));
  const { setAiTransport } = await import('/src/services/ai.ts');
  setAiTransport(async (q) => (q === 'status' ? { ok: true, on: true } : { ok: false }));
  await refreshWa();
  await loadChats(true);
});

(async () => {
  const parts = process.argv.slice(2);
  const b = await launchRu();
  for (const part of parts) {
    const P = PARTS[part];
    if (!P && !process.env.PROBE) { console.log('no part', part); continue; }
    const p = await open(b, 'desk');
    const { page } = p;
    page.setDefaultTimeout(7000);
    await page.setViewportSize({ width: Number(process.env.W || P?.w || 1440), height: Number(process.env.H || P?.h || 900) });
    const which = process.env.SEED || P?.seed || 'job';
    const j = which === 'job' ? await seed(page) : await day(p);
    if (which === 'job') await server(page);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    /** An invented garage on papers and in messages instead of the app's own defaults (the same one as in cap-pc2). */
    const garage = (withLogo) => ev(async (withLogo) => {
      const { db } = await import('/src/db/db.ts');
      const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d'); g.fillStyle = '#1f3a5f'; g.beginPath(); g.roundRect(0, 0, 320, 320, 64); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(70, 210); g.lineTo(70, 130); g.lineTo(160, 78); g.lineTo(250, 130); g.lineTo(250, 210); g.stroke(); g.fillStyle = '#f2a33a'; g.beginPath(); g.roundRect(108, 172, 104, 62, 16); g.fill();
      await db.settings.update('main', { logoDataUrl: withLogo ? c.toDataURL('image/png') : (await import('/src/services/settings.ts')).GARAGE_IDENTITY.logoDataUrl, name: 'MY GARAGE LLC', nameAr: 'ماي كراج ش.ذ.م.م', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', addressAr: 'القوز الصناعية 3، دبي، الإمارات العربية المتحدة', phone: '+971 4 555 0100', email: 'garage@example.com', trn: '100000000000003' });
    }, !!withLogo);
    if (which === 'job') await garage();
    const away = async () => { await page.mouse.move(700, 3); };
    const job = async (id, tab, ms = 1300) => { if ((await ev(() => location.hash)).startsWith('#/orders/' + id)) await p.go('#/', 600); await p.go('#/orders/' + id + (tab ? '?tab=' + tab : ''), ms); };
    const line = (id) => page.locator(`[data-line="${id}"]`).first();
    const tile = async (key) => {
      const x = page.locator(`.job-desk-actions [data-tile="${key}"]`).first();
      if (!(await x.count()) || !(await x.isVisible())) { await page.locator('[data-tiles-more]').click(); await p.wait(500); }
      await x.click();
      await p.wait(900);
    };
    const extra = async (label) => { await page.locator(`[data-line-act="${{ 'Скидка на всё': 'discount', Поставщики: 'suppliers', Заказать: 'buy', Владельцу: 'owner' }[label] ?? label}"]`).first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(900); };
    const sh = (q) => page.locator('.mantine-Modal-content').last().locator(q);
    const LAYERS = '.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, .viewer, .jc-full, .pdfv, [data-client-view]';
    /** Closes what is open; «Закрыть без сохранения?» — yes. */
    const shut = async () => {
      for (let i = 0; i < 8; i++) {
        if (await page.locator('[data-client-view]').count()) { await ev(async () => (await import('/src/ui/clientLock.ts')).unlockClient()); await p.wait(500); continue; }
        if (!(await page.locator(LAYERS).count())) return;
        if (await page.locator('.desk-appearance').count()) { await page.locator('.desk-side-btn[aria-haspopup="dialog"]').click(); await p.wait(400); continue; }
        const yes = page.locator('.mantine-Modal-content').last().getByRole('button', { name: 'Закрыть', exact: true }).locator('visible=true');
        if (await page.getByText('Закрыть без сохранения?').count()) await yes.first().click().catch(() => 0);
        else await page.keyboard.press('Escape');
        await p.wait(400);
      }
    };
    const s = async (name, title, group, o, prep) => {
      if (ONLY.length && !ONLY.includes(name) && !(o.also || []).some((x) => ONLY.includes(x))) return;
      try {
        if (!o.keep) await shut();
        if (which === 'job') await garage(o.paper);
        await prep?.();
        if (ONLY.length && !ONLY.includes(name)) return;
        if (!o.hover) await away();
        await ev((focus) => { const a = document.activeElement; if (!focus && a && a !== document.body) a.blur?.(); }, !!o.focus);
        await p.wait(300);
        // an icon whose padding is outside its size (box-sizing: content-box): the serializer drops box-sizing — the same box said the other way
        await ev(() => { for (const e of document.querySelectorAll('svg')) { const c = getComputedStyle(e); const px = parseFloat(c.paddingLeft) + parseFloat(c.paddingRight); const py = parseFloat(c.paddingTop) + parseFloat(c.paddingBottom); if (c.boxSizing === 'content-box' && px + py > 0) { const w = parseFloat(c.width) + px; const h = parseFloat(c.height) + py; e.style.boxSizing = 'border-box'; e.setAttribute('width', w); e.setAttribute('height', h); e.style.width = w + 'px'; e.style.height = h + 'px'; } } });
        const nested = await ev((links) => { const all = new Set(links.flatMap(([q]) => [...document.querySelectorAll(q)])); return [...all].filter((e) => { for (let x = e.parentElement; x; x = x.parentElement) if (all.has(x)) return true; return false; }).map((e) => e.className.toString().slice(0, 40)); }, o.links || []);
        if (nested.length) console.log(`WARN ${name}: a link in a link: ${nested.slice(0, 3)}`);
        const { also, keep, hover, focus, paper, ...rest } = o;
        void paper; void also; void keep; void hover; void focus;
        await p.snap(name, { title, group, ...rest, code: [].concat(o.code || 'JobPage.tsx').map((f) => (f.includes('/') || !f ? f : J + f)).join(', ') });
        // a group's row of a table: the serializer drops `colspan` (told in issues) — put back into this board's own file
        const f = `${RAW}/${name}.json`;
        const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (raw.html.includes('<tr class="dt-group"')) {
          const n = await ev(() => document.querySelector('tr.dt-group td')?.colSpan || 1);
          raw.html = raw.html.replace(/(<tr class="dt-group"[^>]*>\s*<td )(?!colspan)/g, `$1colspan="${n}" `);
          fs.writeFileSync(f, JSON.stringify(raw));
        }
      } catch (e) {
        console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        await page.screenshot({ path: `${TMP}/fail-${name}.png` }).catch(() => 0);
        await shut().catch(() => 0);
      }
    };
    const shot = (n) => page.screenshot({ path: `${TMP}/${n}.png` });
    const ctx = { p, page, j, ev, job, line, tile, extra, sh, shut, s, away, shot };
    if (process.env.PROBE) await require(process.env.PROBE)(ctx).catch((e) => console.log('probe', e.message));
    else await P.run(ctx);
    await p.ctx.close().catch(() => 0);
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

const PARTS = {};

const B = 'src/features/board/';
const ST = [['tellPrice', 'pc-job-price'], ['waitPrice', 'pc-job-price-missing'], ['needPrice', 'pc-job-price-missing'], ['waitAnswer', 'pc-job-wait'], ['waitPay', 'pc-job-pay'], ['pickUp', 'pc-job-out'], ['inspect', 'pc-job-look'], ['coming', 'pc-job-booked'], ['work', 'pc-job']];
/** The side menu's own buttons (its places are linked by the harness). */
const SIDE = [['.desk-side > .mantine-Button-root', 'pc-new-order'], ['[data-side-toggle]', 'pc-side-open'], ['[data-twin-side]', 'pc-twin'], ['.desk-side-btn[aria-haspopup="dialog"]', 'pc-appearance']];
const BAR = [['.dboard-tab[data-tab="debts"]', 'pc-board-debts'], ['.dboard-tab[data-tab="archive"]', 'pc-board-archive'], ['[data-board-queue]', 'pc-board-queue'], ['.dboard-tab[data-step="mech"]', 'pc-board-step'], ['.dboard-tab[data-mode="list"]', 'pc-board-list'], ['.dboard-tab[data-mode="cards"]', 'pc-board'], ['.dboard-tabs[data-board-steps] > .dboard-tab:first-child', 'pc-board'], ['.desk-bar-right button', 'pc-board-view']];
const CARDS = ST.map(([k, to]) => [`.dcard:has([data-status="${k}"]) .dcard-open`, to]);
const ROWS = ST.map(([k, to]) => [`.dlist tr[data-row]:has([data-status="${k}"]) .dt-who`, to]);
const BOARD = [...SIDE, ...BAR, ...CARDS, ...ROWS];

/* ---- the board */
PARTS.board = { seed: 'day', async run({ p, page, j, ev, s, away, shut }) {
  const G = 'Доска';
  const code = [B + 'DeskBoard.tsx', B + 'BoardPage.tsx'];
  const mode = (m) => ev(async (x) => (await import('/src/ui/deskBoard.ts')).setDeskBoard({ mode: x }), m);
  const tab = async (q) => { await page.locator(q).click(); await p.wait(800); };
  await p.go('#/', 1800);
  await mode('cards');
  await p.wait(900);
  await s('pc-board', 'Доска — карточки', G, { code, fit: true, links: BOARD });
  await s('pc-board-hover', 'Карточка под мышью — звезда и булавка', G, { code, fit: true, links: BOARD, hover: true }, async () => {
    await ev(async (id) => (await import('/src/ui/deskBoard.ts')).toggleImportant(id), j.xtrail);
    await p.wait(500);
    await page.locator(`.dcard[data-card="${j.merc}"]`).hover({ position: { x: 120, y: 60 } });
    await p.wait(500);
  });
  await s('pc-board-list', 'Доска — список', G, { code, fit: true, links: BOARD }, async () => { await mode('list'); await p.wait(900); });
  await s('pc-board-list-hover', 'Строка списка под мышью', G, { code, links: BOARD, hover: true }, async () => {
    await page.locator('.dlist tr[data-row]').filter({ hasText: 'Hiace' }).hover({ position: { x: 420, y: 24 } });
    await p.wait(500);
  });
  await mode('cards');
  await s('pc-board-step', 'Один ход — «Механики»', G, { code, links: BOARD }, () => tab('.dboard-tab[data-step="mech"]'));
  await s('pc-board-debts', 'Доска — «Долги»', G, { code, links: BOARD }, async () => { await tab('.dboard-tab[data-tab="debts"]'); await page.locator('.list-row, .debt-card, .surface').filter({ hasText: 'Blue Palm' }).first().click(); await p.wait(900); });
  await s('pc-board-archive', 'Доска — «Архив»', G, { code, links: [...BOARD, ['.dt tr[data-row] .dt-who', 'pc-job-closed']] }, () => tab('.dboard-tab[data-tab="archive"]'));
  await tab('.dboard-tabs[data-board-steps] > .dboard-tab:first-child');
  const M = 'Машина на доске';
  await s('pc-board-menu', 'Правая кнопка на машине', M, { code: [B + 'DeskBoard.tsx', 'src/ui/desk.tsx'], hover: true, links: [...BOARD, ['.mantine-Menu-item:nth-of-type(1)', 'pc-job'], ['.mantine-Menu-item:has(.tabler-icon-external-link)', 'pc-tabs'], ['.mantine-Menu-item:has(.tabler-icon-layout-columns)', 'pc-twin'], ['.mantine-Menu-item:has(.tabler-icon-archive)', 'pc-board-undo'], ['.mantine-Menu-item:has(.tabler-icon-trash)', 'pc-board-delete'], ['.mantine-Menu-item:has(.tabler-icon-file-type-pdf)', 'pc-pdf']] }, async () => {
    await page.locator(`.dcard[data-card="${j.rx}"]`).click({ button: 'right', position: { x: 150, y: 90 } });
    await page.locator('.mantine-Menu-dropdown').waitFor();
    await page.mouse.move(700, 3);
    await p.wait(500);
  });
  await s('pc-board-queue', 'Очередь машин', M, { code: B + 'QueueSheet.tsx', links: X('pc-board') }, async () => { await page.locator('[data-board-queue]').click(); await p.wait(900); });
  await s('pc-board-view', '«Вид» доски', M, { code: B + 'BoardViewSheet.tsx', links: X('pc-board') }, async () => { await page.locator('.desk-bar-right button').first().click(); await p.wait(900); });
  await s('pc-board-delete', 'Удалить заказ?', M, { code: 'src/features/orders/DeleteJob.tsx', links: X('pc-board') }, async () => {
    await page.locator(`.dcard[data-card="${j.xtrail}"]`).click({ button: 'right', position: { x: 150, y: 90 } });
    await page.locator('.mantine-Menu-item').last().click();
    await p.wait(900);
  });
  await s('pc-board-undo', 'В архив — «Отменить»', M, { code: [B + 'DeskBoard.tsx', 'src/ui/components.tsx'], toasts: true, links: BOARD }, async () => {
    await ev(() => { const s = document.createElement('style'); s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
    await page.locator(`.dcard[data-card="${j.tucson}"]`).click({ button: 'right', position: { x: 150, y: 90 } });
    await page.locator('.mantine-Menu-item:has(.tabler-icon-archive)').click();
    await page.locator('.mantine-Notification-root').first().waitFor();
    await away();
    await p.wait(900);
  });
} };

/* ---- the shell: the side menu, the search, the keys, the tabs, two screens */
PARTS.shell = { seed: 'day', async run({ p, page, j, ev, s, away, shut, shot }) {
  const G = 'Меню, поиск, клавиши';
  await p.go('#/', 1800);
  await s('pc-side-open', 'Меню развёрнуто', G, { code: ['src/App.tsx', 'src/ui/deskRail.ts'], links: [...SIDE.filter(([q]) => q !== '[data-side-toggle]'), ['[data-side-toggle]', 'pc-board'], ...BAR, ...CARDS] }, async () => { await ev(async () => (await import('/src/ui/deskRail.ts')).setDeskSideOpen(true)); await p.wait(900); });
  await s('pc-new-menu', '«＋» — правая кнопка', G, { code: 'src/features/quick/QuickActions.tsx', links: BOARD, hover: true }, async () => { await page.locator('.desk-side > .mantine-Button-root').click({ button: 'right' }); await page.locator('.mantine-Menu-dropdown').waitFor(); await away(); await p.wait(500); });
  await ev(async () => (await import('/src/ui/deskRail.ts')).setDeskSideOpen(false));
  await s('pc-appearance', '«Оформление»', G, { code: ['src/App.tsx', 'src/ui/Appearance.tsx'], links: BOARD }, async () => { await page.locator('.desk-side-btn[aria-haspopup="dialog"]').click(); await page.locator('.desk-appearance').waitFor(); await p.wait(700); });
  await s('pc-tip', 'Подсказка под мышью', G, { code: 'src/ui/deskTips.tsx', links: BOARD, hover: true }, async () => { await page.locator('[data-twin-side]').hover(); await p.wait(1600); });
  await s('pc-keys', 'Клавиши — «?»', G, { code: 'src/ui/desk.tsx', links: X('pc-board') }, async () => { await away(); await page.keyboard.press('Shift+Slash'); await p.wait(700); });
  await s('pc-palette', 'Поиск — Ctrl K', G, { code: 'src/features/search/DeskPalette.tsx', focus: true, links: [['.desk-pal-row:nth-of-type(1)', 'pc-new-order']] }, async () => { await away(); await page.keyboard.press('Control+KeyK'); await page.locator('.desk-pal').waitFor(); await p.wait(700); });
  await s('pc-palette-found', 'Поиск — нашлись машины', G, { code: 'src/features/search/DeskPalette.tsx', focus: true, links: [['.desk-pal-row:has(.desk-pal-job)', 'pc-job'], ['.desk-pal-group:last-child .desk-pal-row', 'pc-search']] }, async () => { await away(); await page.keyboard.press('Control+KeyK'); await page.locator('.desk-pal').waitFor(); await page.keyboard.type('Nissan'); await p.wait(1300); });
  await s('pc-search', 'Поиск везде', G, { code: 'src/features/search/SearchPage.tsx', links: SIDE, fit: true }, async () => { await p.go('#/search?q=' + encodeURIComponent('Nissan'), 1500); });
  await s('pc-tabs', 'Несколько вкладок', G, { code: ['src/App.tsx', 'src/ui/deskTabs.ts'], links: [...SIDE, ...BAR, ...CARDS] }, async () => {
    await p.go('#/', 1200);
    for (const id of [j.accord, j.patrol]) { await ev(async (o) => (await import('/src/ui/deskTabs.ts')).openTab('/orders/' + o), id); await p.wait(700); }
    await ev(async () => (await import('/src/ui/deskTabs.ts')).openTab('/money')); await p.wait(1200);
  });
  await s('pc-nav-menu', 'Правая кнопка на разделе', G, { code: 'src/App.tsx', links: [...SIDE, ...BAR, ...CARDS], hover: true, keep: true }, async () => { await page.locator('a.desk-nav-item[href="#/customers"]').click({ button: 'right' }); await page.locator('.mantine-Menu-dropdown').waitFor(); await away(); await p.wait(400); });
} };

/** The mechanics by their names (the demo has «Механик 1»). */
const NAMES = async () => { const { db } = await import('/src/db/db.ts'); const e = await db.employees.toArray(); for (const [i, n] of [[1, 'Imran'], [2, 'Rashid']]) { const m = e.find((x) => new RegExp('(Механик|Mechanic) ' + i).test(x.name)); if (m) await db.employees.update(m.id, { name: n }); } };

/* ---- the new order */
PARTS.neu = { seed: 'day', async run({ p, page, j, ev, s, away }) {
  const G = 'Новый заказ';
  const code = 'src/features/orders/NewOrderPage.tsx';
  const NL = [...SIDE, ['.desk-back', 'pc-board'], ['[data-draft]', 'pc-new-order-filled'], ['[data-open-active]', 'pc-job-wait'], ['[data-take-known]', 'pc-new-order-known'], ['[data-new-save], .sticky-bar .mantine-Button-root:last-child', 'pc-job-look']];
  const o = (x = {}) => ({ code, links: NL, fit: true, ...x });
  const fresh = async (q = '') => {
    await p.go('#/money', 600);
    await ev(() => localStorage.removeItem('mygarage.newOrderDraft'));
    await p.go('#/orders/new' + q, 1500);
    await page.locator('textarea[aria-label="Жалоба клиента"]').waitFor();
  };
  const box = (n) => page.locator(`input[aria-label="${n}"]`).first();
  const fill = async (v) => {
    if (v.number) await box('Номер').fill(v.number);
    if (v.code) await box('Код').fill(v.code);
    await p.wait(500);
    for (const [k, l] of [['make', 'Марка'], ['model', 'Модель']]) if (v[k]) {
      const c = page.locator(`.chip-row[aria-label="${l}"] .chip`).filter({ hasText: v[k] });
      if (await c.count()) await c.first().click(); else await box(l).fill(v[k]);
      await p.wait(400);
    }
    if (v.year) await box('Год').fill(v.year).catch(() => 0);
    if (v.km) await page.locator('[data-new-km]').first().fill(v.km).catch(() => 0);
    if (v.complaint) await page.locator('textarea[aria-label="Жалоба клиента"]').fill(v.complaint);
    if (v.phone) await box('Телефон').fill(v.phone);
    if (v.name) await box('Имя').fill(v.name).catch(async () => page.locator('input[placeholder="Имя клиента"]').fill(v.name));
    await p.wait(900);
  };
  await s('pc-new-order', 'Новый заказ — пустой', G, o({ focus: true }), () => fresh());
  await s('pc-new-order-filled', 'Новый заказ — заполнен', G, o(), async () => { await fresh(); await fill({ code: 'K', number: '52918', make: 'Nissan', model: 'Patrol', year: '2021', complaint: 'Engine light on, loses power uphill', phone: '050 555 7319', name: 'Saif Al Mazrouei', km: '88 400' }); });
  await s('pc-new-order-known', 'Машина уже в базе', G, o(), async () => { await fresh(); await fill({ code: 'L', number: '87340' }); await page.locator('[aria-label="Эта машина уже в базе"]').waitFor(); await p.wait(700); });
  await s('pc-new-order-inwork', 'Машина уже в работе', G, o(), async () => { await fresh(); await fill({ code: 'A', number: '12345' }); await page.locator('[data-second-job]').waitFor(); await p.wait(700); });
  await s('pc-new-order-name', 'Клиенты по имени', G, o(), async () => { await fresh(); await fill({ code: 'K', number: '52918', name: 'Ahm' }); });
  await s('pc-new-order-later', 'Запись на время', G, o(), async () => {
    await fresh();
    await fill({ code: 'K', number: '52918', make: 'Kia', model: 'Sportage', complaint: 'Service 40,000 km', phone: '050 555 7319', name: 'Saif Al Mazrouei' });
    await page.locator('.mantine-Switch-track').last().click();
    await p.wait(900);
    await page.locator('.mantine-DateTimePicker-input').click();
    await page.locator('.mantine-DateTimePicker-day').first().waitFor();
    const n = await ev(async () => { const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts'); return String(+shiftDay(dubaiDate(), 1).slice(8)); });
    await page.locator('.mantine-DateTimePicker-day:not([data-outside])').filter({ hasText: new RegExp('^' + n + '$') }).first().click();
    await page.locator('input[aria-label="time"]').fill('10:30');
    await page.locator('[aria-label="ok"]').click();
    await p.wait(900);
  });
  await s('pc-new-order-draft', 'Продолжить набранное', G, o({ focus: true }), async () => {
    await p.go('#/money', 700);
    await ev(() => localStorage.setItem('mygarage.newOrderDraft', JSON.stringify({ plate: { emirate: 'DXB', code: 'K', number: '52918' }, complaint: 'Engine light on', name: 'Saif Al Mazrouei', phone: '050 555 7319', make: 'Nissan', model: 'Patrol', km: '88 400', at: Date.now() })));
    await p.go('#/orders/new', 1500);
    await page.locator('[data-draft]').waitFor();
  });
  await ev(() => localStorage.removeItem('mygarage.newOrderDraft'));
} };

/* ---- two screens side by side */
PARTS.twin = { seed: 'day', async run({ p, page, j, ev, s, away }) {
  await ev(NAMES);
  const G = 'Экран рядом';
  const code = ['src/App.tsx', 'src/ui/deskTwin.ts'];
  const twin = (to) => ev(async (x) => { const m = await import('/src/ui/deskTwin.ts'); m.closeTwin('main'); if (x) m.openTwin('main', x); }, to);
  const L = [...SIDE.filter(([q]) => q !== '[data-twin-side]'), ['[data-twin-side]', 'pc-board'], ...CARDS];
  await s('pc-twin', 'Доска и заказ рядом', G, { code, links: L }, async () => { await p.go('#/', 1500); await twin('/orders/' + j.patrol); await p.wait(2200); });
  await s('pc-twin-orders', 'Два заказа рядом', G, { code, links: L }, async () => { await twin(null); await p.go('#/orders/' + j.camry, 1400); await twin('/orders/' + j.explorer); await p.wait(2200); });
  await s('pc-twin-new', 'Новый заказ рядом с открытым', G, { code, links: L }, async () => { await twin(null); await p.go('#/orders/' + j.camry, 1400); await twin('/orders/new'); await p.wait(2200); });
  await twin(null);
} };

/* ---- the big monitor */
PARTS.wide = { seed: 'day', w: 1920, h: 1080, async run({ p, page, j, ev, s }) {
  await ev(NAMES);
  const G = 'Большой монитор — 1920';
  await s('pc-board-wide', 'Доска на 1920', G, { code: B + 'DeskBoard.tsx', links: BOARD }, async () => { await p.go('#/', 1800); });
  await s('pc-job-wide', 'Заказ на 1920', G, { links: SIDE }, async () => { await p.go('#/orders/' + j.camry, 1700); });
  await s('pc-twin-wide', 'Доска и заказ на 1920', G, { code: ['src/App.tsx', 'src/ui/deskTwin.ts'], links: [...SIDE, ...CARDS] }, async () => { await p.go('#/', 1500); await ev(async (x) => { (await import('/src/ui/deskTwin.ts')).openTwin('main', x); }, '/orders/' + j.patrol); await p.wait(2200); });
} };

/* ---- the order */
const TILES = [['customer', 'pc-job-customer'], ['whatsapp', 'pc-wa-chat'], ['toWork', 'pc-wa-confirm'], ['driver', 'pc-job-driver'], ['docs', 'pc-job-docs'], ['due', 'pc-job-due'], ['remind', 'pc-job-remind'], ['day', 'pc-job-day'], ['invoice', 'pc-invoice'], ['quote', 'pc-pdf'], ['statement', 'pc-job-statement'], ['report', 'pc-job-report'], ['prepay', 'pc-prepay'], ['owner', 'pc-job-owner'], ['refuse', 'pc-job-refuse'], ['show', 'pc-job-show'], ['copy', 'pc-job-duplicate'], ['select', 'pc-job-pick'], ['bin', 'pc-job-bin'], ['remove', 'pc-job-delete'], ['claim', 'pc-claim'], ['carPage', 'pc-client-link']].map(([k, to]) => [`.job-desk-actions [data-tile="${k}"]`, to]);
const HEADPC = [...SIDE, ['.desk-back', 'pc-board'], ['[data-job-lock-btn]', 'pc-job-locked'], ['[data-twin-btn]', 'pc-twin-orders'], ['.job-tabs [data-tab="notes"]', 'pc-job-notes'], ['.job-tabs [data-tab="expenses"]', 'pc-job-expenses'], ['.job-tabs [data-tab="main"]', 'pc-job'], ['.job-cover', 'pc-photo'], ['[data-job-status]', 'pc-job-status'], ['.job-complaint', 'pc-job-complaint'], ['.job-car-row-name', 'pc-job-customer'], ['.vin-chip:has(.tabler-icon-car-crash), .paper-row[aria-label="Job card"]', 'pc-jobcard'], ['.vin-chip[aria-label="Добавить фото VIN"]', 'pc-job-vin'], ['.odo-chip', 'pc-job-odometer'], ['.mechanic-chip', 'pc-job-mechanic'], ['[data-tiles-more]', 'pc-job-more'], ...TILES];
const ADDS = [['[data-add-line]', 'pc-add-line'], ['[data-line-act="discount"]', 'pc-job-discount'], ['[data-line-act="suppliers"]', 'pc-suppliers-ask'], ['[data-line-act="buy"]', 'pc-buy'], ['[data-line-act="owner"]', 'pc-job-owner'], ['.lg-tabs [role="tab"]:first-child, .lg-tabs button:first-of-type', 'pc-group']];
const MAINB = [['[data-to-client]', 'pc-quote-send'], ['[data-price-missing]', 'pc-price'], ['[data-done]', 'pc-job-done']];
const LINES = (to) => [['.job-lines .list-row .body', to]];
const JL = (to) => [...HEADPC, ...ADDS, ...MAINB, ...(to ? LINES(to) : [])];

PARTS.path = { async run({ p, page, j, ev, job, s, shut }) {
  const G = 'Заказ — чей ход';
  await s('pc-job', 'Заказ в работе', G, { links: JL('pc-line-agreed'), fit: true }, () => job(j.work, '', 1700));
  await s('pc-job-booked', 'Запись — ждём машину', G, { links: [...HEADPC, ['.sticky-bar button', 'pc-job-look']], fit: true }, () => job(j.booked, '', 1500));
  await s('pc-job-look', 'Осмотр — позиций нет', G, { links: JL(), fit: true }, () => job(j.look, '', 1500));
  await s('pc-job-price-missing', 'Нет цен на детали', G, { links: JL('pc-line'), fit: true }, () => job(j.miss, '', 1500));
  await s('pc-job-price', 'Смета готова — сказать цену', G, { links: JL('pc-line'), fit: true }, () => job(j.price, '', 1500));
  await s('pc-job-wait', 'Ждём ответа клиента', G, { links: [...JL('pc-line-agreed'), ['.sticky-bar button:last-of-type', 'pc-job'], ['.sticky-bar button:first-of-type', 'pc-job-refuse']], fit: true }, () => job(j.wait, '', 1500));
  await s('pc-job-pay', 'Инвойс готов — к оплате', G, { links: [...JL(), ['.sticky-bar button:last-of-type', 'pc-payment'], ['.sticky-bar button:first-of-type', 'pc-payment-debt']], fit: true }, async () => {
    await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
    await job(j.ready, '', 1700);
  });
  await s('pc-job-out', 'Оплачено — выдать машину', G, { links: [...JL(), ['[data-hand-over]', 'pc-job-closed']], fit: true }, async () => {
    await ev(async (o) => (await import('/src/services/money.ts')).addPayment(o, { kind: 'payment', method: 'card', amountFils: 39900 }), j.ready);
    await job(j.ready, '', 1700);
  });
  await s('pc-job-debt', 'Уехала — должен', G, { links: [...JL(), ['.sticky-bar button', 'pc-payment-debt']], fit: true }, () => job(j.debt, '', 1600));
  await s('pc-job-closed', 'Закрыт — оплачен', G, { links: JL(), fit: true }, () => job(j.closed, '', 1600));
} };

PARTS.tabs = { async run({ p, page, j, ev, job, s, shut, away }) {
  const G = 'Вкладки и окна заказа';
  await s('pc-job-notes', 'Вкладка «История»', G, { code: ['HistoryFeed.tsx', 'Notes.tsx'], links: [...HEADPC, ['[data-gallery-open]', 'pc-gallery'], ['.hf-media button, .feed-shot', 'pc-photo']] }, () => job(j.work, 'notes', 2000));
  await s('pc-job-notes-long', '«История» — вся лента', G, { code: ['HistoryFeed.tsx', 'Notes.tsx'], links: [...HEADPC, ['[data-gallery-open]', 'pc-gallery'], ['.hf-media button, .feed-shot', 'pc-photo']], fit: true, max: 2400 }, () => job(j.work, 'notes', 2000));
  await s('pc-job-expenses', 'Вкладка «Расходы»', G, { code: 'JobMoney.tsx', links: HEADPC, fit: true }, () => job(j.work, 'expenses', 1700));
  await s('pc-job-more', '«Ещё» — все действия', G, { code: 'JobActions.tsx', links: JL('pc-line-agreed') }, async () => { await job(j.work, '', 1500); await page.locator('[data-tiles-more]').click(); await p.wait(700); await ev(() => { for (const e of [document.querySelector('.job-desk-aside'), ...document.querySelectorAll('.job-desk-aside *')]) if (e && e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = 9999; }); await p.wait(500); });
  await s('pc-job-status', 'Чей ход — «Стоит»', G, { code: 'src/features/board/PlaceSheet.tsx', links: X('pc-job') }, async () => { await job(j.work, '', 1500); await page.locator('[data-job-status]').first().click(); await p.wait(900); });
  await s('pc-job-locked', 'Заказ заблокирован', G, { links: JL('pc-line-agreed'), fit: true }, async () => { await ev(async (o) => (await import('/src/services/orderLock.ts')).lockOrder(o), j.wait); await p.go('#/', 600); await job(j.wait, '', 1500); });
  await ev(async (o) => { const m = await import('/src/services/orderLock.ts'); await (m.unlockOrder ?? (() => 0))(o); }, j.wait).catch(() => 0);
  await s('pc-job-show', 'Показать клиенту', G, { code: 'ClientView.tsx', links: [['[data-client-view] button', 'pc-job-price']] }, async () => { await job(j.price); await page.locator('.job-desk-actions [data-tile="show"]').click(); await p.wait(1000); });
} };

/* ---- one line on the PC */
const AT = { position: { x: 300, y: 20 } };
PARTS.line = { async run({ p, page, j, ev, job, line, s, away }) {
  const G = 'Позиция';
  const back = 'pc-job-price';
  const L = [['.mantine-Modal-close', back], ['[data-line-tool="offers"]', 'pc-line-offers'], ['[data-line-tool="catalogs"]', 'pc-line-catalogs'], ['[data-line-more]', 'pc-line-more'], ['.line-media-tile[data-kind]', 'pc-photo'], ['.chip-find', 'pc-line-supplier']];
  const code = ['LineSheet.tsx', 'PriceBlock.tsx', 'LineDetail.tsx', 'LineMedia.tsx'];
  const openLine = async (id, order = j.price) => { await job(order); await line(id).click(AT); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1200); };
  await s('pc-line', 'Карточка позиции — запчасть', G, { code, links: L }, () => openLine(j.ids.pads));
  await s('pc-line-labour', 'Карточка позиции — работа', G, { code: ['LineSheet.tsx', 'LabourHow.tsx'], links: L }, () => openLine(j.ids.lcLabour, j.lc));
  await s('pc-line-service', 'Карточка позиции — услуга', G, { code: ['LineSheet.tsx', 'LineExtras.tsx'], links: L }, () => openLine(j.ids.skim));
  await s('pc-line-agreed', 'Согласованная позиция', G, { code: 'LineSheet.tsx', links: [['.mantine-Modal-close', 'pc-job'], ['[data-line-return]', 'pc-line-return'], ['[data-line-edit]', 'pc-line'], ['.chip-find', 'pc-line-supplier']] }, () => openLine(j.ids.shock, j.work));
  await s('pc-line-offers', 'Предложения поставщиков', G, { code: 'Offers.tsx', links: X('pc-line') }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="offers"]').click(); await p.wait(1100); });
  await s('pc-line-bought', 'Предложения — история покупок', G, { code: 'Offers.tsx', links: X('pc-line') }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="offers"]').click(); await p.wait(900); await page.locator('[data-offers-tabs] label').nth(1).click(); await p.wait(900); });
  await s('pc-line-catalogs', 'Каталоги по VIN', G, { code: 'VinCatalogs.tsx', links: X('pc-line') }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-tool="catalogs"]').click(); await p.wait(900); await page.locator('.mantine-Modal-content').last().evaluate((m) => { for (const e of [m, ...m.querySelectorAll('*')]) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = 9999; }); await p.wait(600); });
  await s('pc-line-supplier', 'Выбор поставщика', G, { code: 'PartTools.tsx', links: X('pc-line') }, async () => { await openLine(j.ids.pads); await page.locator('.mantine-Modal-content .chip-find').first().click(); await p.wait(1000); });
  await s('pc-line-more', 'Меню «⋯» позиции', G, { code: 'LineSheet.tsx', links: L }, async () => { await openLine(j.ids.pads); await page.locator('[data-line-more]').click(); await p.wait(700); });
  await s('pc-line-hover', 'Строка под мышью', G, { links: JL(), hover: true }, async () => { await job(j.price); await line(j.ids.pads).hover(AT); await p.wait(500); });
  await s('pc-line-menu', 'Правая кнопка на строке', G, { code: ['JobPage.tsx', 'src/ui/desk.tsx'], hover: true, links: [...HEADPC, ['.mantine-Menu-item:has(.tabler-icon-pencil)', 'pc-line'], ['.mantine-Menu-item:has(.tabler-icon-tag)', 'pc-price-one'], ['.mantine-Menu-item:has(.tabler-icon-list-check)', 'pc-job-pick'], ['.mantine-Menu-item:has(.tabler-icon-trash)', 'pc-job-undo']] }, async () => { await job(j.price); await line(j.ids.pads).click({ button: 'right', ...AT }); await page.locator('.mantine-Menu-dropdown').waitFor(); await away(); await p.wait(500); });
  await s('pc-line-return', 'Возврат детали поставщику', G, { code: 'SupplierReturn.tsx', links: X('pc-job') }, async () => { await openLine(j.ids.shock, j.work); await page.locator('[data-line-return]').click(); await p.wait(1000); });
} };

/* ---- a new line and the price */
PARTS.add = { async run({ p, page, j, ev, job, line, s, away }) {
  const G = 'Добавить и цена';
  const C = { code: 'QuickAdd.tsx', links: X('pc-job-price'), focus: true };
  const openAdd = async (id) => { await job(id); await page.locator('[data-add-line]').click(); await page.locator('.qa-field input').first().waitFor(); await p.wait(1000); };
  const type = async (t) => { await page.locator('.qa-field input').first().fill(t); await p.wait(1000); };
  await s('pc-add-line', 'Добавить позицию — клавиша 1', G, C, () => openAdd(j.price));
  await s('pc-add-line-typed', 'Набрано — подсказки', G, C, async () => { await openAdd(j.price); await type('brake'); });
  await s('pc-add-line-price', 'Название сразу с ценой', G, C, async () => { await openAdd(j.price); await type('front brake discs -- 220'); });
  await s('pc-add-line-batch', 'Вставлен список — сразу все', G, C, async () => {
    await openAdd(j.look);
    await page.locator('.qa-field input').first().evaluate((el) => { const d = new DataTransfer(); d.setData('text/plain', 'Rear wheel bearing left 260\nWheel balancing 80\nRear brake pads 190\nLabour charge 250'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await p.wait(1000);
  });
  await s('pc-price', 'Цены подряд — «Дальше»', G, { code: ['PriceSheet.tsx', 'PriceBlock.tsx'], links: X('pc-job-price-missing') }, async () => { await job(j.miss); await page.locator('[data-price-missing]').click(); await p.wait(1600); });
  await s('pc-price-typed', 'Цена — наценка и прибыль', G, { code: ['PriceSheet.tsx', 'PriceBlock.tsx'], links: X('pc-job-price-missing') }, async () => { await job(j.miss); await page.locator('[data-price-missing]').click(); await p.wait(1400); await page.locator('.price-sheet .price-hints button').first().click(); await p.wait(800); });
  await s('pc-price-one', 'Изменить цену — одна строка', G, { code: ['PriceSheet.tsx', 'PriceBlock.tsx'], links: X('pc-job-price') }, async () => { await job(j.price); await line(j.ids.pads).click({ button: 'right', ...AT }); await page.locator('.mantine-Menu-item').nth(1).click(); await p.wait(1300); });
} };

/* ---- several lines, groups, discount, bin, undo */
PARTS.many = { async run({ p, page, j, ev, job, line, tile, extra, s, away }) {
  const G = 'Несколько позиций и группы';
  await s('pc-job-pick', 'Выбор позиций', G, { links: [...HEADPC, ['[data-pick-cancel]', 'pc-job-price'], ['[data-pick-group]', 'pc-group-move']] }, async () => { await job(j.lc); await tile('select'); for (const n of [0, 1, 2]) await page.locator('.job-lines .list-row').nth(n).click(AT); await p.wait(500); });
  await s('pc-group-add', 'Добавить — в черновик', G, { code: 'QuickAdd.tsx', links: X('pc-job-groups') }, async () => { await job(j.lc); await page.locator('[data-add-line]').first().click(); await page.locator('[data-qa-place="draft"]').click(); await p.wait(1000); });
  await ev(async (o) => {
    const { addLineGroup, renameLineGroup } = await import('/src/services/lineGroups.ts');
    const est = await import('/src/services/estimate.ts');
    const add = (g, kind, titleEn, f, x = {}) => est.addItem(o, { kind, block: 'A', titleEn, unitPriceFils: f, group: g, ...x });
    const second = await addLineGroup(o, 'parts');
    await renameLineGroup(o, second.id, 'Front brakes');
    await add(second.id, 'part', 'FRONT BRAKE PADS', 24000, { detail: 'GENUINE' });
    await add(second.id, 'part', 'FRONT BRAKE DISCS', 68000);
    await add(second.id, 'labor', 'BRAKE SERVICE', 15000);
    const draft = await addLineGroup(o, 'draft');
    await add(draft.id, 'part', 'RADIATOR', 52000, { costPriceFils: 38000 });
    await add(draft.id, 'part', 'RADIATOR HOSE UPPER', 0);
    const advice = await addLineGroup(o, 'advice');
    await add(advice.id, 'part', 'FRONT SHOCK ABSORBERS', 0, { qty: 2 });
    await add(advice.id, 'part', 'REAR BRAKE PADS', 18000);
  }, j.lc);
  const LG = [...JL('pc-line'), ['.lg-tabs button:nth-of-type(3)', 'pc-job-draft']];
  const tab = async (n) => { await page.locator('.lg-tabs [role="tab"], .lg-tabs button').nth(n).click(); await p.wait(900); };
  await s('pc-job-groups', 'Две группы работ', G, { code: ['JobPage.tsx', 'LineGroups.tsx'], links: LG, fit: true }, async () => { await job(j.lc, '', 1600); await tab(1); });
  await s('pc-group', 'Лист группы', G, { code: 'LineGroups.tsx', links: X('pc-job-groups') }, async () => { await job(j.lc, '', 1600); await tab(1); await tab(1); await p.wait(500); });
  await s('pc-job-draft', 'Черновик — только для себя', G, { code: ['JobPage.tsx', 'LineGroups.tsx'], links: LG, fit: true }, async () => { await job(j.lc, '', 1600); await tab(2); });
  await s('pc-group-move', 'В другую группу', G, { code: 'LineGroups.tsx', links: X('pc-job-pick') }, async () => { await job(j.lc); await tile('select'); for (const n of [0, 1]) await page.locator('.job-lines .list-row').nth(n).click(AT); await p.wait(300); await page.locator('[data-pick-group]').click(); await p.wait(1000); });
  await s('pc-job-discount', 'Скидка на весь заказ', G, { code: 'src/features/money/DiscountSheet.tsx', links: X('pc-job-price') }, async () => { await job(j.price); await extra('Скидка на всё'); await page.getByRole('button', { name: /350\.00/ }).last().click(); await p.wait(600); });
  await s('pc-job-bin', 'Корзина заказа', G, { code: 'BinSheet.tsx', links: X('pc-job') }, async () => {
    await ev(async (o) => { const est = await import('/src/services/estimate.ts'); for (const [titleEn, f, q] of [['CABIN FILTER', 4500, 1], ['FRONT BRAKE PADS', 19000, 1], ['WIPER BLADES', 6000, 2]]) { const it = await est.addItem(o, { kind: 'part', block: 'A', titleEn, unitPriceFils: f, qty: q }); await (await import('/src/services/flow.ts')).removeLines([it.id]); } }, j.work);
    await job(j.work, '', 1500);
    await tile('bin');
  });
  await s('pc-job-undo', 'Строка убрана — «Отменить»', G, { code: ['JobPage.tsx', 'src/ui/components.tsx'], toasts: true, links: JL('pc-line'), fit: true }, async () => {
    await ev(() => { const s = document.createElement('style'); s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
    await job(j.price); await line(j.ids.pads).click({ button: 'right', ...AT }); await page.locator('.mantine-Menu-item').last().click();
    await page.locator('.mantine-Notification-root').first().waitFor(); await away(); await p.wait(900);
  });
} };

/* ---- the windows of the order */
PARTS.sheets = { async run({ p, page, j, ev, job, line, tile, extra, s, away }) {
  const G = 'Окна заказа';
  const back = X('pc-job');
  await s('pc-job-customer', 'Клиент заказа', G, { code: 'src/features/customers/', links: back }, async () => { await job(j.work); await tile('customer'); });
  await s('pc-job-driver', 'Водитель', G, { code: 'Driver.tsx', links: X('pc-job-debt') }, async () => { await job(j.debt); await tile('driver'); const f = page.locator('.mantine-Modal-content input'); await f.nth(0).fill('052 700 1144'); await f.nth(1).fill('Bilal Aslam'); await p.wait(500); });
  await s('pc-job-due', 'Срок готовности', G, { code: 'Due.tsx', links: back }, async () => { await job(j.work); await tile('due'); });
  await s('pc-job-complaint', 'Жалоба клиента', G, { code: ['JobPage.tsx', 'ComplaintAi.tsx'], links: back }, async () => { await job(j.work); await page.locator('.job-complaint').first().click(); await p.wait(1200); });
  await s('pc-job-mechanic', 'Задание механику', G, { code: 'MechanicSheet.tsx', links: back }, async () => { await job(j.work); const m = page.locator('.mechanic-chip').last(); await m.click({ button: 'right' }); await p.wait(900); if (!(await page.locator('.mantine-Modal-content').count())) { const b = await m.boundingBox(); await page.mouse.move(b.x + 20, b.y + 15); await page.mouse.down(); await p.wait(800); await page.mouse.up(); await p.wait(1000); } await page.locator('.mantine-Modal-content').last().waitFor(); });
  await s('pc-job-remind', 'Напомнить себе', G, { code: 'src/features/notify/ReminderSheet.tsx', links: back }, async () => { await job(j.work); await tile('remind'); await page.locator('.mantine-Modal-content textarea, .mantine-Modal-content input[type="text"], .mantine-Modal-content input:not([type])').first().fill('Call the customer: car is ready').catch(() => 0); await p.wait(500); });
  await s('pc-job-day', 'День заказа', G, { code: 'JobDay.tsx', links: back }, async () => { await job(j.work); await tile('day'); });
  await s('pc-job-duplicate', 'Дублировать заказ', G, { code: 'Duplicate.tsx', links: back }, async () => { await job(j.work); await tile('copy'); });
  await s('pc-job-statement', 'Выписка клиенту', G, { code: 'src/features/money/Statement.tsx', links: X('pc-job-debt') }, async () => { await job(j.debt); await tile('statement'); await p.wait(1200); });
  await s('pc-job-report', 'Отчёт клиенту', G, { code: 'src/features/share/', links: back }, async () => { await job(j.work); await tile('report'); await p.wait(700); });
  await s('pc-job-refuse', 'Клиент отказался', G, { links: X('pc-job-wait') }, async () => { await job(j.wait); await page.getByRole('button', { name: 'Отказ', exact: true }).last().click(); await p.wait(900); });
  await s('pc-job-owner', 'Проверка владельцу', G, { code: 'OwnerCheck.tsx', links: back }, async () => { await job(j.work); await extra('Владельцу'); await page.locator('[data-owner-pdf]:not([disabled])').waitFor({ timeout: 30000 }); await p.wait(1500); });
} };

/* ---- the suppliers: the request, the order to the shop */
PARTS.buy = { async run({ p, page, j, ev, job, extra, sh, s, shut, away }) {
  const G = 'Поставщики и закупка';
  const ask = ['SupplierAsk.tsx', 'src/services/waAsk.ts'];
  const code = ['BuySheet.tsx', 'BuyOk.tsx', 'src/services/buyOk.ts'];
  await s('pc-suppliers-ask', 'Спросить поставщиков', G, { code: ask, links: [...X('pc-job-price-missing'), ['[data-ask-later]', 'pc-send-later'], ['[data-ask-send]', 'pc-wa-confirm']] }, async () => { await job(j.miss, '', 1500); await extra('Поставщики'); await p.wait(1000); });
  await s('pc-suppliers-asked', 'Кого уже спрашивали', G, { code: ask, links: X('pc-job-price') }, async () => { await job(j.price, '', 1500); await extra('Поставщики'); await p.wait(1000); });
  await s('pc-send-later', 'Отправить позже', G, { code: 'SendLater.tsx', links: X('pc-suppliers-ask') }, async () => { await job(j.miss, '', 1400); await extra('Поставщики'); await sh('[data-ask-later]').click(); await page.locator('[data-later-choices]').waitFor(); await p.wait(700); });
  await s('pc-buy-price', 'Чья цена у детали', G, { code: 'BuySheet.tsx', links: X('pc-job-price') }, async () => { await job(j.price, '', 1500); await extra('Заказать'); await sh('[data-buy-set="shops"] .buy-set-line').click(); await p.wait(500); await sh('[data-buy-price]').first().click(); await p.wait(800); });
  const REST = ['pc-buy-owner', 'pc-wa-confirm', 'pc-buy-asked', 'pc-buy-ok', 'pc-buy-confirm', 'pc-job-buying'];
  await s('pc-buy', 'Заказать — сначала клиент', G, { code, links: [...X('pc-job-price'), ['[data-buy-set="shops"] .buy-set-line', 'pc-buy-price'], ['[data-buy-next="client"]', 'pc-buy-owner']] }, async () => { await job(j.lc, '', 1500); await extra('Заказать'); await p.wait(700); });
  await s('pc-buy-owner', 'Клиент согласен — ход владельца', G, { code, links: [...X('pc-job'), ['[data-buy-ask-owner]', 'pc-wa-confirm'], ['[data-buy-step="owner"] [data-buy-spoken]', 'pc-buy-ok']], also: REST }, async () => { await job(j.lc, '', 1500); await extra('Заказать'); await sh('[data-buy-next="client"]').click(); await sh('[data-buy-step="client"][data-state="ok"]').waitFor(); await p.wait(1300); });
  await s('pc-wa-confirm', 'Проверить и отправить', G, { code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/waAuto.ts'], keep: true, links: X('pc-buy-owner'), also: REST }, async () => { await sh('[data-buy-ask-owner]').click(); await page.locator('[data-wa-confirm]').waitFor(); await p.wait(1000); });
  await s('pc-buy-ok', 'Оба согласны — заказать', G, { code, links: [...X('pc-job'), ['[data-buy-go]', 'pc-buy-confirm']], also: REST }, async () => {
    await page.locator('[data-wa-ask]').getByRole('button', { name: /^Отправить/ }).first().click().catch(() => 0); await p.wait(1400); await shut();
    await job(j.lc, '', 1500); await extra('Заказать');
    if (!(await sh('[data-buy-step="client"][data-state="ok"]').count())) { await sh('[data-buy-next="client"]').click(); await p.wait(1200); }
    await sh('[data-buy-step="owner"] [data-buy-spoken]').click(); await sh('[data-buy-step="owner"][data-state="ok"]').waitFor(); await p.wait(1500);
  });
  await s('pc-buy-confirm', 'Заказ магазину — проверить', G, { code: ['src/features/whatsapp/WaConfirm.tsx', 'src/services/supplierOrder.ts'], keep: true, links: X('pc-buy-ok'), also: REST }, async () => { await sh('[data-buy-go]').click(); await page.locator('[data-wa-confirm]').waitFor(); await p.wait(1300); });
  await s('pc-job-buying', 'Детали едут', G, { code: ['JobPage.tsx', 'BuyOk.tsx'], keep: true, fit: true, links: JL('pc-line') }, async () => {
    const all = page.locator('[data-wa-send-fresh]');
    if (await all.count()) await all.click(); else await page.locator('[data-wa-ask]').getByRole('button', { name: /^Отправить/ }).first().click();
    await p.wait(1800); await shut();
    await ev(async ({ ids, sup }) => {
      const { db } = await import('/src/db/db.ts');
      const day = new Date(Date.now() + 864e5 + 4 * 36e5).toISOString().slice(0, 10); const said = new Date(Date.now() - 4 * 60e3).toISOString();
      const put = (id, by, who, time) => db.items.update(id, { procurementStatus: 'ordered', orderedAt: said, expectedAt: new Date(day + 'T' + time + ':00+04:00').toISOString(), shopSaid: { by, when: { at: said, who } } });
      await put(ids.cover, sup.falcon, 'Blue Falcon Auto Parts', '11:00'); await put(ids.pump, sup.falcon, 'Blue Falcon Auto Parts', '11:00'); await put(ids.belt, sup.oasis, 'Oasis Spare Parts', '15:30');
    }, { ids: j.ids, sup: j.sup });
    await job(j.lc, '', 1700); await page.locator('[data-coming]').first().waitFor();
  });
} };

/* ---- the quote, the invoice, the money, the car handed over */
PARTS.send = { async run({ p, page, j, ev, job, tile, sh, s, shut, away }) {
  const G = 'Смета и инвойс';
  const code = ['src/ui/SendDialog.tsx', 'src/ui/DocWay.tsx', 'sendVersion.ts'];
  await ev(async (o) => {
    const cp = await import('/src/services/clientPage.ts');
    cp.setPagesTransport({ info: async () => ({ g: 'TESTSECRETabcdefghijkl', c: 'Gr4ge7' }), page: async () => {}, off: async () => undefined });
    const { db } = await import('/src/db/db.ts');
    for (const c of await db.customers.toArray()) if (/Петров/.test(c.name)) await db.customers.update(c.id, { preferredChannel: 'whatsapp' });
    await db.customers.update((await db.orders.get(o)).customerId, { preferredChannel: 'whatsapp' });
  }, j.ready);
  const quote = async () => {
    await job(j.price, '', 1600);
    await page.locator('[data-to-client]').first().click(); await p.wait(1300);
    const go = page.locator('[data-lines-check-go]'); if (await go.count()) { await go.first().click(); await p.wait(1000); }
    await page.locator('[data-send-bubble]').waitFor(); await p.wait(900);
  };
  const pdf = async () => { await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 25000 }); await p.wait(1700); };
  await s('pc-quote-send', 'Смета клиенту', G, { code, links: [...X('pc-job-price'), ['[data-send-file]', 'pc-pdf'], ['[data-send-direct]', 'pc-job-wait']] }, quote);
  await s('pc-quote-send-text', 'Смета — все способы', G, { code, keep: true, links: X('pc-job-price') }, async () => { await sh('[data-send-more]').click(); await p.wait(700); });
  await s('pc-pdf', 'PDF сметы — печать и скачать', G, { paper: true, code: ['src/ui/PdfViewer.tsx', 'src/pdf/QuotationPdf.tsx'], links: [['[data-pdf-close]', 'pc-quote-send']] }, async () => { await job(j.price, '', 1500); await tile('quote'); await pdf(); });
  await s('pc-client-link', 'Страница авто для клиента', G, { code: ['ClientLink.tsx', 'src/services/clientPage.ts'], links: X('pc-job') }, async () => { await job(j.work, '', 1500); await tile('carPage'); await p.wait(2600); });
  await s('pc-job-done', '«Готово» — выписать инвойс', G, { code: ['JobPage.tsx', 'InvoiceConfirm.tsx'], links: [...X('pc-job'), ['.mantine-Modal-content .mantine-Button-root:last-of-type', 'pc-job-pay']] }, async () => { await job(j.work, '', 1500); await page.locator('[data-done]').last().click(); await p.wait(1300); });
  await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
  await s('pc-invoice', 'Инвойс — PDF', G, { paper: true, code: ['src/ui/PdfViewer.tsx', 'src/pdf/InvoicePdf.tsx', 'src/services/documents.ts'], links: [['[data-pdf-close]', 'pc-job-pay']] }, async () => { await job(j.ready, '', 1600); await page.locator('.job-desk-main button[aria-label="PDF"], button[aria-label="PDF"]').first().click(); await pdf(); });
  await s('pc-invoice-send', 'Инвойс клиенту', G, { code: ['src/ui/SendDialog.tsx', 'JobPage.tsx'], links: [...X('pc-job-pay'), ['[data-send-file]', 'pc-invoice']] }, async () => { await job(j.ready, '', 1600); await page.locator('button').filter({ hasText: /^Отправить$/ }).first().click(); await page.locator('[data-send-bubble]').waitFor(); await p.wait(1000); });
  await s('pc-job-amend', 'Изменить инвойс', G, { links: X('pc-job-debt') }, async () => { await job(j.debt, '', 1500); await page.locator('.add-extra').filter({ hasText: 'Изменить' }).click(); await p.wait(1000); });
} };

PARTS.pay = { async run({ p, page, j, ev, job, tile, sh, s, shut, away }) {
  const G = 'Оплата и выдача';
  const code = ['src/features/money/PaymentSheets.tsx', 'src/services/money.ts'];
  await s('pc-prepay', 'Предоплата за детали', G, { code, links: X('pc-job') }, async () => { await job(j.work, '', 1500); await tile('prepay'); });
  await ev(async (o) => (await import('/src/services/money.ts')).quickInvoice(o), j.ready);
  const pay = async (id) => { await job(id, '', 1600); await page.locator('button').filter({ hasText: /^Оплата/ }).last().click(); await page.locator('[data-pay-save]').waitFor(); await p.wait(1000); };
  const way = async (re) => { await sh('button').filter({ hasText: re }).first().click(); await p.wait(700); };
  await s('pc-payment', 'Оплата', G, { code, links: [...X('pc-job-pay'), ['[data-pay-save]', 'pc-job-out']] }, () => pay(j.ready));
  await s('pc-payment-change', 'Наличные — сдача', G, { code, links: X('pc-job-pay') }, async () => { await pay(j.ready); await sh('input').first().fill('500'); await p.wait(600); });
  await s('pc-payment-debt', 'В долг — подпись клиента', G, { code: [...code, 'src/ui/SignaturePad.tsx'], h: 1080, links: X('pc-job-pay') }, async () => {
    await pay(j.ready); await way(/^В долг$/);
    const c = sh('canvas').first(); await c.scrollIntoViewIfNeeded(); await p.wait(400);
    const x = await c.boundingBox(); const pt = (a, b) => [x.x + x.width * a, x.y + x.height * b];
    await page.mouse.move(...pt(0.2, 0.62)); await page.mouse.down();
    for (let k = 0; k <= 60; k++) { const q = k / 60; await page.mouse.move(...pt(0.2 + q * 0.52, 0.55 - 0.28 * Math.sin(q * 19) * (1 - q * 0.55) + 0.05 * Math.cos(q * 40))); }
    await page.mouse.up(); await p.wait(400);
    await ev(() => { for (const i of document.querySelectorAll('.mantine-Modal-content input')) { try { i.setSelectionRange(i.value.length, i.value.length); } catch { /* a field with no selection */ } i.blur(); } getSelection()?.removeAllRanges(); for (const e of document.querySelectorAll('.mantine-Modal-content, .mantine-Modal-content *')) if (e.scrollTop) e.scrollTop = 0; });
    await p.wait(500);
  });
  await s('pc-handover', 'Выдача — всё проверено', G, { code: ['HandoverChecks.tsx', 'JobPage.tsx'], fit: true, links: [...JL(), ['[data-hand-over]', 'pc-handed-over']] }, async () => {
    await ev(async (o) => { const { db } = await import('/src/db/db.ts'); const inv = await db.invoices.where('orderId').equals(o).first(); await (await import('/src/services/money.ts')).addPayment(o, { kind: 'payment', method: 'card', amountFils: inv.totalFils }); }, j.ready);
    await job(j.ready, '', 1700); const chips = page.locator('.handover-checks .chip'); await chips.first().waitFor();
    const n = await chips.count(); for (let i = 0; i < n; i++) if ((await chips.nth(i).getAttribute('aria-pressed')) !== 'true') { await chips.nth(i).click(); await p.wait(350); }
    await p.wait(500);
  });
  await s('pc-handed-over', 'Выдана — «Отменить»', G, { code: ['JobPage.tsx', 'src/ui/components.tsx'], toasts: true, links: [...SIDE, ...BAR, ...CARDS] }, async () => {
    await job(j.ready, '', 1500);
    await ev(() => { const s = document.createElement('style'); s.textContent = '.mantine-Notifications-root{display:block!important}'; document.head.append(s); });
    await page.locator('[data-hand-over]').last().click(); await page.locator('.mantine-Notification-root').first().waitFor(); await away(); await p.wait(1000);
  });
  await s('pc-payment-refund', 'Возврат денег', G, { code, links: X('pc-job-closed') }, async () => { await job(j.closed, '', 1500); await tile('refund'); await sh('input').first().fill('84'); await p.wait(500); });
  await s('pc-job-delete', 'Удалить заказ', G, { code: 'src/features/orders/DeleteJob.tsx', links: X('pc-job') }, async () => { await job(j.work, '', 1500); await tile('remove'); });
} };

/* ---- the photos, the job card, the evidence */
PARTS.film = { async run({ p, page, j, ev, job, line, tile, sh, s, shut, away }) {
  const G = 'Фото и Job card';
  const go = async () => { await job(j.work, 'notes', 1800); await page.waitForFunction(() => [...document.querySelectorAll('.job-desk-main img')].every((i) => i.complete && i.naturalWidth), null, { timeout: 15000 }).catch(() => 0); await p.wait(1500); };
  await s('pc-gallery', 'Все фото и видео заказа', G, { code: 'GallerySheet.tsx', links: [['.mantine-Modal-close', 'pc-job-notes'], ['.gal button, [data-gallery] button', 'pc-photo']] }, async () => { await go(); await page.locator('[data-gallery-open]').first().click(); await page.locator('[data-gallery]').waitFor(); await p.wait(1400); });
  await s('pc-photo', 'Просмотр фото', G, { code: 'src/ui/PhotoViewer.tsx', links: [['.viewer [aria-label="Закрыть"]', 'pc-job-notes']] }, async () => { await go(); await page.locator('[data-gallery-open]').first().click(); await page.locator('[data-gallery] button').nth(3).click(); await page.locator('.viewer').waitFor(); await p.wait(1600); });
  await s('pc-claim', 'Разбор претензии — было и стало', G, { code: 'src/features/claims/ClaimPage.tsx', links: [...SIDE, ['.desk-back', 'pc-job-closed']], fit: true }, async () => { await p.go('#/', 700); await p.go('#/orders/' + j.closed + '/claim', 2200); });
  const code = ['JobCard.tsx', 'src/ui/Car3D.tsx', 'src/ui/car3d/scene.ts'];
  j.bmw = await ev(async () => {
    const was = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, opts) { return was.call(this, kind, /webgl/.test(kind) ? { ...opts, preserveDrawingBuffer: true } : opts); };
    const orders = await import('/src/services/orders.ts'); const { db } = await import('/src/db/db.ts');
    const o = await orders.checkIn({ plate: { emirate: 'DXB', code: 'K', number: '7741' }, make: 'BMW', model: 'X5', year: 2021, vin: '5UXCR6C07M9F41820', name: 'Daniel Moreau', phone: '050 774 1200', docLanguage: 'en', complaint: 'Service A, front brake noise', arrivedNow: true });
    await db.vehicles.update(o.vehicleId, { color: 'Blue' });
    const { getOrCreateInspection, addDamageMark, addMarkPhoto } = await import('/src/services/inspections.ts');
    const i = await getOrCreateInspection(o.id, 'intake');
    const im = await fetch('/cars/bmw-x5.jpg').then((r) => r.blob()).then(createImageBitmap);
    const pic = async (z, dx, dy) => { const c = new OffscreenCanvas(1200, 900); const s = Math.max(1200 / im.width, 900 / im.height) * z; c.getContext('2d').drawImage(im, (1200 - im.width * s) * dx, (900 - im.height * s) * dy, im.width * s, im.height * s); return c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }); };
    const at = (n) => new Date(Date.now() - (40 - n) * 60e3).toISOString();
    const a = await addDamageMark(i.id, { view: 'left', x: 0.36, y: 0.55, type: 'scratch', part: 'doorFront.l', at: at(1) });
    const b = await addDamageMark(i.id, { view: 'front', x: 0.3, y: 0.62, type: 'dent', part: 'bumperFront', at: at(2) });
    await addDamageMark(i.id, { view: 'top', x: 0.5, y: 0.2, type: 'chip', part: 'bonnet', at: at(3) });
    await addMarkPhoto(a.id, await pic(2.4, 0.62, 0.62)); await addMarkPhoto(a.id, await pic(3.2, 0.7, 0.7)); await addMarkPhoto(b.id, await pic(2.6, 0.12, 0.72));
    return o.id;
  });
  const openCard = async () => {
    await job(j.bmw, '', 1600);
    await page.locator('button.vin-chip[aria-label="Job card"]').first().click(); await page.locator('.jc-full').waitFor();
    await page.waitForFunction(() => { const h = document.querySelector('.car3d'); const c = h?.querySelector('canvas.car3d-canvas'); return h && !h.hasAttribute('data-loading') && c && c.width > 0; }, null, { timeout: 60000 });
    await p.wait(2000);
  };
  const L = [['.jc-close', 'pc-job'], ['.jc-pdf', 'pc-jobcard-pdf']];
  await s('pc-jobcard', 'Job card — повреждения', G, { code, links: [...L, ['.jc-row', 'pc-jobcard-point']] }, openCard);
  await s('pc-jobcard-point', 'Точка повреждения', G, { code, links: L }, async () => { await openCard(); await page.locator('.jc-row').first().click(); await p.wait(2000); });
  await s('pc-jobcard-pdf', 'Job card — PDF', G, { paper: true, code: ['src/pdf/JobCardPdf.tsx', 'src/ui/PdfViewer.tsx'], links: [['[data-pdf-close]', 'pc-jobcard']] }, async () => { await openCard(); await page.locator('.jc-pdf').click(); await page.locator('.pdfv-page canvas').first().waitFor({ timeout: 45000 }); await p.wait(1800); });
} };

/* ---- the car's papers, the notes under the mouse */
PARTS.more = { async run({ p, page, j, ev, job, tile, sh, s, shut, away }) {
  const G = 'Бумаги машины и заметки';
  await ev(async (o) => {
    const { db } = await import('/src/db/db.ts'); const { keepDoc } = await import('/src/services/clientDocs.ts'); const order = await db.orders.get(o);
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
  await s('pc-job-docs', 'Документы клиента', G, { code: 'src/features/docs/ClientDocs.tsx', links: X('pc-job') }, async () => { await job(j.work, '', 1500); await tile('docs'); await p.wait(900); });
  await s('pc-job-vin', 'Снять или вписать VIN', G, { code: 'CarCover.tsx', links: X('pc-job-look') }, async () => { await job(j.look, '', 1500); await page.locator('.vin-chip').first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1000); });
  await s('pc-job-odometer', 'Пробег', G, { code: 'Odometer.tsx', links: X('pc-job') }, async () => { await job(j.work, '', 1500); await page.locator('.odo-chip').first().click(); await page.locator('.mantine-Modal-content').last().waitFor(); await p.wait(1300); });
  const NL = [...HEADPC, ['[data-gallery-open]', 'pc-gallery']];
  await s('pc-notes-write', 'Заметка набирается', G, { code: 'Notes.tsx', links: NL }, async () => { await job(j.work, 'notes', 2600); await page.locator('.notes-composer textarea, .notes-composer input[type="text"]').last().fill('Old shock absorbers are in the boot, ask the customer to look before he pays'); await p.wait(700); });
  await s('pc-notes-pick', 'Заметка выбрана — что сделать', G, { code: 'HistoryFeed.tsx', links: [...NL, ['[data-notes-forward]', 'pc-notes-forward']], also: ['pc-notes-forward'] }, async () => {
    await job(j.work, 'notes', 1800); await page.locator('.notes-composer textarea, .notes-composer input[type="text"]').last().fill('').catch(() => 0); await p.wait(400);
    await page.locator('[data-note-id]').filter({ hasText: 'New shock absorbers' }).first().click({ button: 'right', position: { x: 160, y: 20 } }); await p.wait(700);
    const say = page.getByText('Выбрать', { exact: true }).locator('visible=true'); if (await say.count() && !(await page.locator('[data-notes-forward]').count())) { await say.last().click(); await p.wait(500); }
    await page.locator('[data-notes-forward]').waitFor(); await p.wait(500);
  });
  await s('pc-notes-forward', 'Переслать заметки', G, { code: 'NotesForward.tsx', keep: true, links: X('pc-job-notes') }, async () => { await page.locator('[data-notes-forward]').click(); await p.wait(1300); });
} };

PARTS.empty = { seed: 'day', async run({ p, page, j, ev, s }) {
  await s('pc-board-empty', 'Доска — пусто', 'Доска', { code: [B + 'BoardPage.tsx', B + 'DeskBoard.tsx'], links: [...SIDE, ['.empty-state button:first-of-type', 'pc-new-order']] }, async () => {
    await ev(async () => { const { db } = await import('/src/db/db.ts'); await db.orders.toCollection().modify((o) => { if (!['closed', 'delivered', 'cancelled'].includes(o.stage)) o.stage = 'cancelled'; delete o.archivedAt; }); });
    await p.go('#/money', 800); await p.go('#/', 1700);
  });
} };
