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
    // 1. A PC: no row of own chats any more — since v1.57 they were chips in the list's one row, since v1.60.1 (feedback #44) the
    // «Работа» tab's (checked by e2e/v1601.cjs). The phone's row is as it was:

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
