/**
 * v1.123 — the polish of the whole app, measured (the owner: «довести до идеала, отполировать… премиальный дизайн, премиальный продукт,
 * чтобы оно чувствовалось»). On demo data, a stub for WhatsApp: the screen's one left edge, one right edge, one height of the pills that
 * stand side by side, one grey of the plain buttons, no «·» left alone at the end or the start of a line, cards seen on a dark sheet.
 *
 * node e2e/v1123.cjs   (a dev server at BASE_URL; WHERE=desk — a PC, SCHEME=dark, LANG_UI=en, W/H; OUT — a folder for the pictures)
 */
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || 'test-results/v1123';
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390)), H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light', L = process.env.LANG_UI || 'ru';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  let browser;
  for (const ch of [undefined, 'chrome', 'msedge']) {
    try {
      browser = await chromium.launch({ ...(ch ? { channel: ch } : {}), args: ['--enable-unsafe-swiftshader'] });
      break;
    } catch {
      /* the next one */
    }
  }
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: desk ? 1 : 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(([s, l]) => { localStorage.setItem('mygarage.feedback', '0'); localStorage.setItem('mygarage.scheme', s); localStorage.setItem('mygarage.lang', l); }, [SCHEME, L]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('page: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push('console: ' + m.text().slice(0, 300)));
  const wait = (ms) => page.waitForTimeout(ms);
  const check = (ok, what, seen) => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : ' — ' + JSON.stringify(seen))); if (!ok) errors.push(what); };
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'pc' : 'ph'}${W}-${SCHEME}-${L}-${name}.png` });
  const top = () => page.locator(desk ? 'body' : '.screen[data-role="top"]');
  const go = async (h, ms = 1000) => { await page.goto(BASE + h); await wait(ms); };
  await go('#/');
  await page.evaluate(async () => {
    await (await import('/src/services/demo.ts')).loadDemoData();
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { waDigits } = await import('/src/domain/whatsapp.ts');
    const now = Date.now();
    const cs = (await db.customers.toArray()).filter((c) => waDigits(c.whatsapp || c.phone)).slice(0, 5);
    const sup = (await db.suppliers.toArray()).filter((s) => waDigits(s.phone)).slice(0, 4);
    const chat = (id, name, phone, text, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now - 3600_000, archived: false, pinned: false, muted: false, self: false, last: { id: 'm' + id, chat: id, t: now - 3600_000, me: false, type: 'chat', text, ack: 0 }, ...over });
    const W0 = ['Ok, please go ahead', 'When will it be ready?', 'Thank you!', 'Спасибо, жду звонка', 'Can you send me the invoice?'];
    const chats = [
      ...cs.map((c, i) => chat(`97150000010${i}@c.us`, c.name || c.companyName, waDigits(c.whatsapp || c.phone), W0[i % 5], { unread: i === 0 ? 2 : 0, t: now - i * 2400_000 })),
      ...sup.map((s, i) => chat(`97150000020${i}@c.us`, s.name, waDigits(s.phone), ['Available 240 AED', 'Not available', 'Checking', 'Genuine 380'][i % 4], { t: now - 5000_000 - i * 900_000 })),
      chat('120363000000000001@g.us', 'Garage team', '', 'Imran: Camry ready', { group: true, pinned: true }),
      chat('971500000009@c.us', 'Omar', '971500000009', 'ok', { t: now - 9000_000 }),
    ];
    const msgs = (id) => [['chat', false, 'Hello, my car makes noise from the front', 7200], ['chat', true, 'Good morning! Please bring it, we will check it today.', 7000], ['chat', false, 'Ok, I will come at 11', 6900], ['chat', true, 'Front brake pads are worn out. Price with labour 420 AED incl. VAT.', 3900], ['chat', false, 'Ok, please go ahead', 3600]].map(([type, me, text, ago], i) => ({ id: `${me}_${id}_${i}`, chat: id, me, t: now - ago * 1000, type, text, ack: 3 }));
    setWaTransport(async (p, init) => {
      if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: chats.length, unread: 2, later: true, turns: true };
      if (p === 'chats') return { chats, total: chats.length, unread: 2 };
      if (p === 'messages') return { messages: msgs(init.query.chat), more: false };
      if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
      if (p === 'outbox') return { items: (init.body?.items ?? []).map((x) => ({ key: x.key, state: x.after ? 'queued' : 'sent', at: now, after: x.after })), queued: 0, failed: 0, sent: 0 };
      return {};
    });
    await refreshWa();
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    await saveWaAuto('boss', { to: { chat: '971500000009@c.us', name: 'Omar' }, on: true });
    await saveWaAuto('work', { to: { chat: '120363000000000001@g.us', name: 'Garage team' } });
    // debts, credit
    const { addExpense } = await import('/src/services/money.ts');
    const { payCredit } = await import('/src/services/debts.ts');
    const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
    const cat = (await db.expenseCategories.toArray()).find((c) => c.code === 'parts');
    const o = await db.orders.toCollection().first();
    const e = await addExpense({ date: dubaiDate(), categoryId: cat.id, amountFils: 100000, vatFils: 0, vendor: 'Al Futtaim Parts', method: 'credit' });
    await payCredit(e.id, { amountFils: 30000, method: 'cash' });
    await addExpense({ date: dubaiDate(), categoryId: cat.id, amountFils: 45000, vatFils: 0, vendor: 'Al Noor Auto Spare Parts Trading LLC', method: 'credit', note: 'BRAKE PADS', owedTo: { kind: 'new', name: 'Karim Hassan', phone: '050 444 5566' } });
    await addExpense({ date: shiftDay(dubaiDate(), -1), categoryId: cat.id, amountFils: 18350, vatFils: 874, vendor: 'Star Spares', method: 'cash', orderId: o.id, note: 'OIL FILTER' });
    const { addNote, GARAGE_NOTES } = await import('/src/services/notes.ts');
    await addNote(GARAGE_NOTES, { text: 'Купить бумагу для принтера' });
   const { resetWaAsks } = await import('/src/services/waConfirm.ts'); resetWaAsks();
  });
  await page.addStyleTag({ content: '.mantine-Notifications-root { display: none !important; }' });
  const hush = () => page.evaluate(async () => (await import('/src/services/waConfirm.ts')).resetWaAsks());
  const ids = await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const o = await db.orders.toArray();
    const items = await db.items.toArray();
    const many = (x) => items.filter((i) => i.orderId === x.id).length;
    const act = o.filter((x) => !['closed', 'cancelled'].includes(x.stage)).sort((a, b) => many(b) - many(a));
    const closed = o.filter((x) => x.stage === 'closed').sort((a, b) => many(b) - many(a));
    const withDebt = (await db.customers.toArray())[0];
    return { jobs: act.map((x) => x.id), closed: closed.map((x) => x.id), cust: act[0].customerId ?? withDebt.id, car: act[0].vehicleId };
  });
  await hush();

  // ---- what is measured on the screen in front
  const seen = () =>
    page.evaluate((desk) => {
      const root = desk ? document.body : document.querySelector('.screen[data-role="top"]');
      const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left * 2) / 2, r: Math.round(r.right * 2) / 2, t: Math.round(r.top * 2) / 2, b: Math.round(r.bottom * 2) / 2, h: Math.round(r.height * 2) / 2, w: Math.round(r.width * 2) / 2 }; };
      // Lines of text as drawn: one that starts or ends with a «·» on its own.
      const alone = [];
      for (const e of root.querySelectorAll('.list-row .subtitle, .list-row .title')) {
        if (!shown(e)) continue;
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        const lines = new Map();
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const p = n.parentElement;
          if (!shown(p)) continue;
          const clip = p.closest('[data-line-clamp], [data-truncate]')?.getBoundingClientRect();
          for (let i = 0; i < n.data.length; i++) {
            if (!n.data[i].trim()) continue;
            const g = document.createRange();
            g.setStart(n, i);
            g.setEnd(n, i + 1);
            const r = g.getClientRects()[0];
            if (!r || (clip && (r.top >= clip.bottom - 1 || r.left >= clip.right))) continue;
            const y = Math.round((r.top + r.bottom) / 2 / 6);
            lines.set(y, (lines.get(y) ?? '') + n.data[i]);
          }
        }
        for (const s of lines.values()) if (/^·|·$/.test(s) && s.length > 1) alone.push(s.slice(0, 60));
      }
      const wide = [...root.querySelectorAll('.screen-body *')].filter((e) => shown(e) && e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll-tabs, .chip-row, .hscroll, [data-scroll-x], .swipe-action, .photo-strip, .zam-pager, [data-truncate], [data-line-clamp]')).slice(0, 3).map((e) => e.className || e.tagName);
      return { alone, wide: desk ? [] : wide, over: document.documentElement.scrollWidth > innerWidth + 1, titles: [...root.querySelectorAll('.section-head h5, .section-head .group-title, .group-title')].filter(shown).map((e) => { const g = document.createRange(); g.selectNodeContents(e); return { text: e.textContent.trim().slice(0, 24), l: Math.round(g.getBoundingClientRect().left) }; }) };
    }, desk);
  const at = (sel) => page.evaluate(([sel, desk]) => { const root = desk ? document : document.querySelector('.screen[data-role="top"]'); const e = [...root.querySelectorAll(sel)].find((x) => x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height, w: r.width, radius: parseFloat(c.borderTopLeftRadius), bg: c.backgroundColor, color: c.color, size: parseFloat(c.fontSize) }; }, [sel, desk]);
  const near = (a, b, d = 1) => a !== undefined && b !== undefined && Math.abs(a - b) <= d;

  try {
    const routes = { board: '#/', job: `#/orders/${ids.jobs[0]}`, job2: `#/orders/${ids.jobs[1]}`, job3: `#/orders/${ids.jobs[2]}`, closed: `#/orders/${ids.closed[0]}`, 'new-order': '#/orders/new', search: '#/search?q=' + encodeURIComponent('масло'), customer: `#/customers/${ids.cust}`, vehicle: `#/vehicles/${ids.car}`, parts: '#/parts', book: '#/money?tab=book', cash: '#/money?tab=cash', expenses: '#/money?tab=expenses', owed: '#/money?tab=debts', owe: '#/money?tab=debts&side=owe', payments: '#/money/payments', tracker: '#/money/tracker', day: '#/money/tracker?p=day', salaries: '#/money?tab=salaries', todo: '#/todo/all', zam: '#/todo', notify: '#/notify', wa: '#/whatsapp', 'wa-setup': '#/whatsapp/setup', gone: '#/orders/no-such-job' };
    for (const [name, hash] of Object.entries(routes)) {
      await go(hash);
      await hush();
      const m = await seen();
      await shot(name);
      // (a PC's rows are its own: only what the phone draws is held to the rule of «·»)
      // (a 320 phone wraps more: there «·» may begin a line, it never ends one)
      const alone = W < 375 ? m.alone.filter((s) => s.endsWith('·')) : m.alone;
      if (!desk) check(!alone.length, `${name}: no «·» alone at a line's edge`, alone);
      check(!m.over && !m.wide.length, `${name}: nothing wider than the screen`, m.wide);
      if (!desk && name === 'job') {
        const tabs = await at('.lg-tabs .scroll-tabs button');
        if (tabs) check(near(tabs.l, 16), 'job: the groups’ row starts at the screen’s 16', tabs.l);
        const plus = await page.evaluate(() => { const r = [...document.querySelectorAll('.tab-plus')].at(-1).getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; });
        const bar = await page.evaluate(() => { const b = [...document.querySelectorAll('.screen[data-role="top"] .screen-bottom .sticky-bar button')].filter((x) => x.getClientRects().length); const r = b.at(-1)?.getBoundingClientRect(); return r && { l: b[0].getBoundingClientRect().left, r: r.right }; });
        if (bar) check(near(plus.r, W - 16) && near(plus.l - bar.r, 10) && near(bar.l, 16), 'job: the bottom row stands in the screen’s 16, 10 before «＋»', { plus, bar });
        const marks = await page.evaluate(() => [...new Set([...document.querySelectorAll('.screen[data-role="top"] .line-mark')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect().width))]);
        check(marks.length <= 1, 'job: the state marks — one width', marks);
      }
      if (!desk && ['customer', 'vehicle', 'new-order'].includes(name)) check(new Set(m.titles.map((x) => x.l)).size <= (name === 'new-order' ? 2 : 1), `${name}: the titles on one edge`, m.titles);
      if (name === 'customer') {
        const k = await page.evaluate(() => [...document.querySelectorAll('.kpi .value')].filter((e) => e.getClientRects().length).map((e) => { const g = document.createRange(); g.selectNodeContents(e); const i = document.createElement('i'); i.style.cssText = 'display:inline-block;width:0;height:0'; e.append(i); const base = i.getBoundingClientRect().bottom; i.remove(); return { size: parseFloat(getComputedStyle(e).fontSize), base: Math.round(base) }; }));
        check(Math.max(...k.map((x) => x.base)) - Math.min(...k.map((x) => x.base)) <= 1, 'customer: the three figures on one line', k);
      }
      if (name === 'expenses' || name === 'cash') {
        const pay = await at('.list-row .money, .dt .money, .list-row .tnum');
        check(!!pay, `${name}: rows drawn`, pay);
      }
      if (!desk && name === 'tracker') { const c = await at('.fin-card'), l = await at('.fin-kpi'); check(c && c.radius === 24 && (!l || l.radius === 24), 'tracker: the app’s own corners', { c, l }); }
      if (!desk && name === 'day') { const s = await at('.fin-stepper'); check(s && s.w > W - 32, 'tracker: the day’s arrows at both edges', s); }
      if (!desk && name === 'wa') { const s = await at('.screen-body'); check(s && s.bg === (SCHEME === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'), 'WhatsApp: the canvas of a main screen', s?.bg); }
      if (!desk && name === 'gone') check((await top().locator('.nav-bar button').count()) > 0, 'a job that is gone: a way back');
      if (desk && name === 'job') {
        const p = await at('.paper-label'), v = await at('.paper-value');
        if (p && v) check(v.size <= p.size, 'job: a paper’s value is not larger than its name', { p: p.size, v: v.size });
      }
      if (desk && name === 'board') {
        const gaps = await page.evaluate(() => { const t = [...document.querySelectorAll('.desk-shell[data-side-rail] .desk-nav .desk-nav-item')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().top)); return t.slice(1).map((y, i) => y - t[i]); });
        if (gaps.length) check(new Set(gaps).size <= 2, 'the strip: one step between the icons, one between its parts', gaps);
      }
      if (desk && (name === 'book' || name === 'customer' || name === 'tracker')) {
        const h = await page.evaluate(() => [...document.querySelectorAll('.desk-bar-right :is(.mantine-Button-root, .mantine-ActionIcon-root)')].filter((e) => e.getClientRects().length).map((e) => ({ h: e.getBoundingClientRect().height, shadow: getComputedStyle(e).boxShadow !== 'none' })));
        check(h.every((x) => x.h === 34 && !x.shadow), `${name}: the bar’s buttons — one height, no glow`, h);
      }
      if (desk && name === 'book') { const n = await page.evaluate(() => [...document.querySelectorAll('.dt .dt-clip')].filter((e) => e.scrollWidth > e.clientWidth + 1 && /AED|осталось|left/.test(e.textContent)).map((e) => e.textContent)); check(!n.length, 'book: what is still owed is not cut', n); }
    }
    if (!desk) {
      // The sheets of a job and of money.
      await go(routes.job, 1200);
      await top().locator('.nav-bar .mantine-ActionIcon-root').last().tap();
      await page.locator('.job-acts-card').first().waitFor();
      await wait(500);
      const c = await page.evaluate(() => ({ sheet: getComputedStyle(document.querySelector('.job-acts-card').closest('.mantine-Modal-content')).backgroundColor, card: getComputedStyle(document.querySelector('.job-acts-card')).backgroundColor }));
      check(c.sheet !== c.card, 'the job’s actions: the cards are seen on the sheet', c);
      await shot('sheet-acts');
      await go('#/money?tab=expenses&add=1', 1700);
      await page.locator('[data-receipt-tile]').waitFor();
      const p = await page.evaluate(() => { const f = (s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), k = getComputedStyle(e); return { t: r.top, h: r.height, radius: parseFloat(k.borderTopLeftRadius), size: k.fontSize, bg: k.backgroundColor }; }; return { day: f('.mantine-Modal-content .day-pill-input'), receipt: f('[data-receipt-tile]') }; });
      check(near(p.day.t, p.receipt.t) && near(p.day.h, p.receipt.h) && p.day.size === p.receipt.size && p.day.radius >= 18 && p.day.bg === p.receipt.bg, '«Сегодня» and «Фото чека» — one height, one capsule, one grey', p);
      await shot('sheet-expense');
      await go(routes['new-order'], 1200);
      const d = await page.evaluate(() => { const e = [...document.querySelectorAll('.screen[data-role="top"] .ios-row .day-pill-input')].find((x) => x.getClientRects().length); if (!e) return null; const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(), r = e.getBoundingClientRect(); return { left: t.left - r.left, right: r.right - t.right }; });
      if (d) check(near(d.left, d.right, 1.5), 'new job: the day in the middle of its pill', d);
    }
  } catch (e) {
    errors.push(String(e?.stack ?? e).slice(0, 700));
    await shot('failed').catch(() => undefined);
  }
  await browser.close();
  if (errors.length) {
    console.log('\nERRORS ' + errors.length + '\n' + [...new Set(errors)].join('\n'));
    process.exit(1);
  }
  console.log('\nALL OK');
})();
