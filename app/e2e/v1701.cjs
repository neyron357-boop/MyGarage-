const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.70.1 — the owner's note #52 (ZIP 11/12/2026, a PC 1920×1014): «при разделении экрана двух чатов в ватсапе, у правого экрана не
 * должно быть бокового списка чатов». Every name made up, the server played in the page (`setWaTransport`): nobody's WhatsApp is
 * touched, nothing is sent anywhere.
 * - a chat opened beside the left one: the right half is the chat alone — no list, no line to pull, the chat the half's width;
 *   the left half keeps its list and its chat;
 * - a letter typed outside a field in the right half goes into the right chat's field, not the left's (the field was the first
 *   on the page); Alt+↓ there — the next chat in the list's order, in the right half; the left stays;
 * - «‹» in the right chat — the list in the whole half (no empty chat place beside it); a chat chosen there — the chat alone again.
 * Shots — test-results/v1701/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1701.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1701');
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

/** The server's part, in the page: a few suppliers' chats, each with a message of its own. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const min = 60_000;
    const ME = '971500000001';
    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const names = ['Made-up Parts Trading', 'Sample Spare Parts LLC', 'Example Auto Parts', 'Imaginary Tyres', 'Fictional Bearings Co'];
    const suppliers = names.map((name, i) => chat(`55512345000${i}@lid`, name, `97150199900${i}`, { t: now - (i + 1) * min }));
    const chats = suppliers.map((x) => ({ ...x, last: { id: `false_${x.id}_M1`, t: x.t, me: false, type: 'chat', text: `Hello from ${x.name}` } }));
    await db.settings.update('main', { phone: '+971500000001', waChatTags: Object.fromEntries(suppliers.map((x) => [x.id, 'supplier'])) });
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: chats.length, unread: 0 };
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: true, ...state });
    const nameOf = (id) => chats.find((c) => c.id === id)?.name ?? '';
    window.__wa = { chats };
    setWaTransport(
      async (p, init) => {
        await new Promise((r) => setTimeout(r, 40));
        if (p === 'status') return status();
        if (p === 'chats') return { chats, total: chats.length, unread: 0 };
        if (p === 'messages') return { messages: [{ id: `false_${init.query.chat}_M1`, chat: init.query.chat, t: now - 5 * min, me: false, type: 'chat', text: `Hello from ${nameOf(init.query.chat)}`, ack: 0 }], more: false };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
        if (p === 'presence') return { ok: true };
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
  try {
    const desk = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-GB' });
    await desk.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'en');
    });
    const pc = await desk.newPage();
    pc.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    pc.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    await playServer(pc);
    await pc.goto(BASE + '#/settings');
    await pc.goto(BASE + '#/whatsapp');
    await pc.locator('[data-wa-chips]').waitFor({ timeout: 20000 });
    const chip = pc.locator('[data-wa-tab="suppliers"]');
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
    await pc.locator('.wa-desk-list [data-wa-chat]').nth(4).waitFor({ timeout: 10000 });

    // The left half: a chat; then another beside it from its row's menu.
    await pc.locator('.wa-desk-list [data-wa-chat]').nth(0).click();
    await pc.locator('[data-wa-field]').waitFor();
    await pc.locator('.wa-desk-list [data-wa-chat]').nth(1).click({ button: 'right' });
    await pc.getByRole('menuitem', { name: 'Open beside' }).click();
    const left = pc.locator('.desk-twin-pane[data-pane="main"]');
    const right = pc.locator('.desk-twin-pane[data-pane="side"]');
    await right.locator('[data-wa-field]').waitFor({ timeout: 10000 });
    await pc.waitForTimeout(600);
    await pc.screenshot({ path: `${OUT}/01-two-chats.png` });

    const r = await pc.evaluate(() => {
      const side = document.querySelector('.desk-twin-pane[data-pane="side"]');
      const desk = side.querySelector('.wa-desk');
      const chat = side.querySelector('.wa-desk-chat');
      return {
        lists: side.querySelectorAll('.wa-desk-list').length,
        lines: side.querySelectorAll('[data-wa-list-line]').length,
        desk: Math.round(desk.getBoundingClientRect().width),
        chat: Math.round(chat.getBoundingClientRect().width),
        back: getComputedStyle(side.querySelector('[data-wa-desk-back]')).display !== 'none',
        overflow: side.scrollWidth > side.clientWidth + 1,
      };
    });
    check(r.lists === 0 && r.lines === 0, `#52 the right half: no list of chats, no line to pull (${r.lists}, ${r.lines})`);
    check(r.chat >= r.desk - 2, `#52 … its chat the half's whole width (${r.chat} of ${r.desk} px)`);
    check(r.back && !r.overflow, '#52 … «‹» in its head, nothing wider than the half');
    check((await left.locator('.wa-desk-list [data-wa-chat]').count()) >= 4 && (await left.locator('[data-wa-field]').count()) === 1, '#52 the left half keeps its list and its chat');
    check((await right.locator('.wa-chat-head').innerText()).includes('Sample Spare Parts LLC') && (await left.locator('.wa-chat-head').innerText()).includes('Made-up Parts Trading'), '#52 the chat beside is the one chosen, the left one stays');

    // A letter outside a field in the right half — into the right chat's field.
    const wall = await right.locator('.wa-pane-scroll').boundingBox();
    await pc.mouse.click(wall.x + 30, wall.y + 30);
    await pc.keyboard.type('ok');
    await pc.waitForTimeout(200);
    const typed = { right: await right.locator('[data-wa-field]').inputValue(), left: await left.locator('[data-wa-field]').inputValue() };
    check(typed.right === 'ok' && typed.left === '', `v1.70.1: letters typed in the right half go into its own field (${JSON.stringify(typed)})`);
    await right.locator('[data-wa-field]').fill('');

    // Alt+↓ in the right half — the next chat there; the left stays.
    await pc.mouse.click(wall.x + 30, wall.y + 30);
    await pc.keyboard.press('Alt+ArrowDown');
    await pc.waitForTimeout(700);
    const rightName = await right.locator('.wa-chat-head').innerText();
    check(rightName.includes('Example Auto Parts') && (await left.locator('.wa-chat-head').innerText()).includes('Made-up Parts Trading'), `v1.70.1: Alt+↓ in the right half — its next chat (${rightName.split('\n')[0]}), the left stays`);
    check((await right.locator('.wa-desk-list').count()) === 0, '#52 … still no list there');

    // «‹» — the list in the whole half; a chat chosen there — alone again.
    await right.locator('[data-wa-desk-back]').click();
    await right.locator('.wa-desk-list [data-wa-chat]').first().waitFor();
    await pc.waitForTimeout(400);
    const l = await pc.evaluate(() => {
      const side = document.querySelector('.desk-twin-pane[data-pane="side"]');
      const chat = side.querySelector('.wa-desk-chat');
      return { list: Math.round(side.querySelector('.wa-desk-list').getBoundingClientRect().width), desk: Math.round(side.querySelector('.wa-desk').getBoundingClientRect().width), chat: chat ? getComputedStyle(chat).display : 'none' };
    });
    check(l.list >= l.desk - 2 && l.chat === 'none', `#52 «‹» — the list in the whole half, no empty chat place (${JSON.stringify(l)})`);
    await pc.screenshot({ path: `${OUT}/02-right-list.png` });
    await right.locator('.wa-desk-list [data-wa-chat]').nth(3).click();
    await right.locator('[data-wa-field]').waitFor();
    await pc.waitForTimeout(400);
    check((await right.locator('.wa-desk-list').count()) === 0 && (await right.locator('.wa-chat-head').innerText()).includes('Imaginary Tyres'),'#52 a chat chosen there — the chat alone again');

    // The window whole again: the list beside the chat, as before.
    await right.locator('[data-twin-close]').click();
    await pc.locator('.desk-twin').waitFor({ state: 'detached' });
    await pc.waitForTimeout(300);
    check((await pc.locator('.wa-desk-list [data-wa-chat]').count()) >= 4 && (await pc.locator('[data-wa-list-line]').count()) === 1, 'the window whole: the list and its line beside the chat, as before');
    await pc.screenshot({ path: `${OUT}/03-whole.png` });
  } catch (e) {
    errors.push(`script: ${e.message}`);
    console.log(e);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('\nall good');
})();
