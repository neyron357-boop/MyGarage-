const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.40.4 — feedback #36 (the owner, a PC 1920×1014: «в пк я не могу скролить рабочие чаты чтобы выбрать»): WhatsApp's own
 * chats over the folders («Свои сверху») — a sideways row the mouse's wheel did not move. Every name made up, a server played
 * in the page (`setWaTransport`): nobody's WhatsApp is touched.
 * - a PC: more own chats than the pane holds; the wheel over the row scrolls it sideways (the list under it stays), its edge
 *   fades, a chip past the edge is reached and opens its chat; at the row's end the wheel scrolls the list again;
 * - a phone: the row as it was (its padding, no fade) — the fix is the PC's only.
 * Shots — test-results/v1404/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1404.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1404');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** The server's part, in the page: the own chats (oneself and groups given «Работа» by hand) and customers' chats. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const min = 60_000;
    const ME = '971500000001';
    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const groups = ['Sunrise Garage All Car Job Order', 'North Star Auto Service Team', 'Blue Lagoon Carwash Partners', 'Desert Rose Workshop Drivers', 'Tax Work Internal', 'Night Shift Mechanics Group'];
    const own = groups.map((name, i) => chat(`12036300000000000${i}@g.us`, name, '', { group: true, t: now - (i + 1) * min, unread: i === 4 ? 3 : 0 }));
    const people = Array.from({ length: 24 }, (_, i) => chat(`55512345670${String(i).padStart(3, '0')}@lid`, `Customer ${String.fromCharCode(65 + i)}`, `97150100${String(i).padStart(4, '0')}`, { t: now - (60 + i) * min }));
    const chats = [chat('5551234567999@lid', 'You', ME, { self: true, t: now - 30 * min }), ...own, ...people].map((c) => ({ ...c, last: { id: `false_${c.id}_M1`, t: c.t, me: false, type: 'chat', text: 'Hello' } }));
    const tags = Object.fromEntries([...own.map((c) => [c.id, 'work']), ...people.map((c) => [c.id, 'customer'])]);
    await db.settings.update('main', { phone: '+971500000001', waChatTags: tags });
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: chats.length, unread: 3 };
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: true, ...state });
    window.__wa = { chats };
    setWaTransport(
      async (p, init) => {
        await new Promise((r) => setTimeout(r, 60));
        if (p === 'status') return status();
        if (p === 'chats') return { chats, total: chats.length, unread: 3 };
        if (p === 'messages') return { messages: [{ id: `false_${init.query.chat}_M1`, chat: init.query.chat, t: now - 5 * min, me: false, type: 'chat', text: 'Hello', ack: 0 }], more: false };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
        throw new SyncError(404, 'not found');
      },
      () => '',
    );
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (p, who) => {
    p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who} console: ${m.text().slice(0, 200)}`));
  };
  try {
    // 1. A PC as the owner's: 1920×1014, English.
    const desk = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-GB' });
    await desk.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'en');
    });
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    await playServer(pc);
    await pc.goto(BASE + '#/settings');
    await pc.goto(BASE + '#/whatsapp');
    const row = pc.locator('[data-wa-own]');
    await row.waitFor({ timeout: 20000 });
    await pc.waitForTimeout(800);
    const m0 = await row.evaluate((el) => ({ w: el.scrollWidth, c: el.clientWidth, x: el.scrollLeft, chips: el.querySelectorAll('[data-wa-own-chat]').length }));
    check(m0.chips === 7 && m0.w > m0.c + 200, `more own chats than the pane holds: ${m0.chips} chips, ${m0.w} of ${m0.c} px`);
    const mask = await row.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
    check(/gradient/.test(mask), 'its edge fades where more chats go on');
    await pc.screenshot({ path: `${OUT}/01-pc-row.png` });

    // The wheel over the row: sideways, the list under it stays where it is.
    const list = pc.locator('.wa-desk-list');
    const listTop = await list.evaluate((el) => el.scrollTop);
    const box = await row.boundingBox();
    await pc.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await pc.mouse.wheel(0, 240);
    await pc.waitForTimeout(400);
    const m1 = await row.evaluate((el) => ({ x: el.scrollLeft, scrolled: el.hasAttribute('data-scrolled') }));
    check(m1.x > 100, `the wheel scrolls the row sideways: ${m1.x} px`);
    check(m1.scrolled, 'scrolled from its start — its left edge fades too');
    check((await list.evaluate((el) => el.scrollTop)) === listTop, 'the list under it does not move meanwhile');
    await pc.screenshot({ path: `${OUT}/02-pc-row-scrolled.png` });

    // To the row's end: the last chat reached and opened.
    await pc.mouse.wheel(0, 4000);
    await pc.waitForTimeout(400);
    const m2 = await row.evaluate((el) => ({ x: el.scrollLeft, max: el.scrollWidth - el.clientWidth }));
    check(m2.x >= m2.max - 1, `the wheel takes it to its end: ${m2.x} of ${m2.max}`);
    const last = row.locator('[data-wa-own-chat]').last();
    const lb = await last.boundingBox();
    check(!!lb && lb.x + lb.width <= box.x + box.width + 1, 'the last chat is in sight');
    await pc.screenshot({ path: `${OUT}/03-pc-row-end.png` });

    // At the end the wheel scrolls the list again.
    await pc.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await pc.mouse.wheel(0, 300);
    await pc.waitForTimeout(500);
    check((await list.evaluate((el) => el.scrollTop)) > listTop, 'at the row’s end the wheel scrolls the list');
    await list.evaluate((el) => (el.scrollTop = 0));
    await pc.waitForTimeout(300);
    const lastId = await last.getAttribute('data-wa-own-chat');
    await last.click();
    await pc.waitForURL(/#\/whatsapp\/chat\//, { timeout: 10000 });
    check(decodeURIComponent(pc.url()).includes(lastId), `the chat past the old edge opens: ${decodeURIComponent(pc.url()).split('#')[1]}`);
    await pc.screenshot({ path: `${OUT}/04-pc-chat.png` });

    await desk.close();

    // 2. A phone: the row as it was (the PC's rules are under html.desk).
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
    await phone.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const ph = await phone.newPage();
    watch(ph, 'phone');
    await ph.goto(BASE + '#/');
    await ph.waitForTimeout(1200);
    await playServer(ph);
    await ph.goto(BASE + '#/whatsapp');
    const prow = ph.locator('.screen[data-role="top"] [data-wa-own]');
    await prow.waitFor({ timeout: 20000 });
    await ph.waitForTimeout(800);
    const pst = await prow.evaluate((el) => {
      const s = getComputedStyle(el);
      return { pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '), margin: s.marginLeft, mask: s.maskImage || s.webkitMaskImage };
    });
    check(pst.pad === '8px 16px 4px 16px' && pst.margin === '-16px' && !/gradient/.test(pst.mask), `the phone's row as it was: padding ${pst.pad}, margin ${pst.margin}, mask ${pst.mask}`);
    await ph.screenshot({ path: `${OUT}/05-phone.png` });
    await phone.close();
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join('\n')}` : '\nall ok');
  process.exit(errors.length ? 1 : 0);
})();
