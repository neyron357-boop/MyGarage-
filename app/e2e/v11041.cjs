const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.104.1 — the owner's notes (ZIP 21/12/2026, a PC 1920×1014, dark, English). Every name made up, the server played in the page
 * (`setWaTransport`): nobody's WhatsApp is touched, nothing is sent anywhere.
 * №103 «правая кнопка мыши отправка по времени»:
 * - a right click on «Send» in a chat — «Send later» (the words stay in the field); «In 30 min» — handed to the server with its time,
 *   the field empty, over it «🕒 at HH:MM · the words · ×», the toast says when; a left click still sends at once;
 * - «×» — taken off the server's queue, the words back in the field; the server says «sent» — the row goes by itself;
 * - a phone: a hold on «Send» — the same sheet; a tap still sends.
 * №104 «добавить возможность обратно вставить в работу»: a car gone with money owed — «Back to work» among its tiles; tapped — the job
 *   in the workshop, waiting for its money (not «Gone · owes»), with «Undo»; undone — gone again.
 * Shots — test-results/v11041/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v11041.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v11041');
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

/** The server's part, in the page: one customer's chat; what is asked of it — in `window.__wa.asked`. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const ME = '971500000001';
    const CHAT = '971500000777@c.us';
    const chats = [{ id: CHAT, name: 'Made-up Customer', group: false, phone: '971500000777', unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: { id: `false_${CHAT}_M1`, t: now, me: false, type: 'chat', text: 'Is my car ready?' } }];
    const messages = [{ id: `false_${CHAT}_M1`, chat: CHAT, t: now - 60_000, me: false, type: 'chat', text: 'Is my car ready?', ack: 0 }];
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: 1, unread: 0, later: true };
    const asked = [];
    window.__wa = { asked, CHAT };
    setWaTransport(
      async (p, init) => {
        asked.push({ path: p, body: init?.body });
        await new Promise((r) => setTimeout(r, 30));
        if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, ...state };
        if (p === 'chats') return { chats, total: chats.length, unread: 0 };
        if (p === 'messages') return { messages, more: false };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'presence') return { ok: true };
        if (p === 'send') {
          const sent = { id: `true_${CHAT}_S${asked.length}`, chat: CHAT, t: Date.now(), me: true, type: 'chat', text: init.body.text, ack: 1 };
          messages.push(sent);
          return { ok: true, msg: sent };
        }
        if (p === 'outbox' && init?.method === 'POST') return { items: init.body.items.map((x) => ({ key: x.key, state: 'queued', after: x.after, chat: x.chat, title: x.title })) };
        if (p === 'outbox') return { items: (init?.query?.keys ?? '').split(',').filter(Boolean).map((key) => ({ key, state: 'queued' })), queued: 0, failed: 0, sent: 0 };
        if (p === 'outbox-drop') return { item: { key: init.body.key, state: 'dropped' } };
        throw new SyncError(404, 'not found');
      },
      () => '',
    );
  });
}

const asked = (page, p) => page.evaluate((p) => window.__wa.asked.filter((a) => a.path === p && a.body), p);

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
    if (!ok) errors.push(what);
  };
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  };
  const init = () => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.lang', 'en');
    localStorage.setItem('mygarage.scheme', 'dark');
  };
  try {
    /* ---------- №103 on a PC ---------- */
    const desk = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-GB', colorScheme: 'dark' });
    await desk.addInitScript(init);
    const pc = await desk.newPage();
    watch(pc);
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    await playServer(pc);
    await pc.goto(BASE + '#/settings');
    await pc.goto(BASE + `#/whatsapp/chat/${encodeURIComponent('971500000777@c.us')}`);
    const field = pc.locator('[data-wa-field]');
    await field.waitFor({ timeout: 20000 });
    await field.fill('Your car is ready, see you at 6');
    const send = pc.locator('[data-wa-send]');
    await send.click({ button: 'right' });
    const sheet = pc.locator('[data-later-choices]');
    await sheet.waitFor({ timeout: 5000 });
    check((await field.inputValue()) === 'Your car is ready, see you at 6', '#103 a right click on «Send» — «Send later», the words still in the field');
    check((await asked(pc, 'send')).length === 0, '#103 … nothing sent by the right click');
    check(await pc.locator('[data-later-go]').innerText().then((s) => /^Send at \d\d:\d\d$/.test(s.trim())), '#103 … its button says the time alone (no «· 1»)');
    await pc.screenshot({ path: `${OUT}/01-pc-send-later.png` });
    await pc.locator('[data-later="in30"]').click();
    await pc.locator('[data-wa-later-row]').waitFor({ timeout: 5000 });
    const handed = (await asked(pc, 'outbox')).flatMap((a) => a.body.items ?? []);
    const it = handed[0];
    const in30 = it && it.after - Date.now();
    check(handed.length === 1 && it.chat === '971500000777@c.us' && it.parts?.[0]?.text === 'Your car is ready, see you at 6' && in30 > 25 * 60_000 && in30 < 31 * 60_000, `#103 «In 30 min» — handed to the server with its time (${JSON.stringify(it)?.slice(0, 160)})`);
    check((await field.inputValue()) === '', '#103 … the field empty');
    const row = await pc.locator('[data-wa-later-row]').innerText();
    check(/at \d\d:\d\d/.test(row) && row.includes('Your car is ready, see you at 6'), `#103 … over the field: when and the words (${row.replace(/\n/g, ' · ')})`);
    check(await pc.getByText(/^Will be sent at \d\d:\d\d$/).isVisible(), '#103 … the toast says when, with «Undo»');
    check((await asked(pc, 'send')).length === 0, '#103 … nothing sent now');
    await pc.screenshot({ path: `${OUT}/02-pc-row.png` });

    // «×»: off the server, the words back in the field.
    await pc.locator('[data-wa-later-back]').click();
    await pc.locator('[data-wa-later-row]').waitFor({ state: 'detached', timeout: 5000 });
    const drops = await asked(pc, 'outbox-drop');
    check(drops.length === 1 && drops[0].body.key === it.key, '#103 «×» — taken off the server’s queue');
    check((await field.inputValue()) === 'Your car is ready, see you at 6', '#103 … the words back in the field');

    // A left click still sends at once.
    await send.click();
    await pc.waitForTimeout(600);
    const sent = await asked(pc, 'send');
    check(sent.length === 1 && sent[0].body.text === 'Your car is ready, see you at 6', '#103 a left click on «Send» — sent at once, as ever');

    // Put off again, then the server says it went: the row goes by itself.
    await field.fill('Invoice in the morning');
    await send.click({ button: 'right' });
    await pc.locator('[data-later="in60"]').click();
    await pc.locator('[data-wa-later-row]').waitFor({ timeout: 5000 });
    const key = (await asked(pc, 'outbox')).flatMap((a) => a.body.items ?? []).pop().key;
    await pc.evaluate(async (key) => {
      const { waSaid } = await import('/src/services/whatsapp.ts');
      waSaid({ t: 'outbox', item: { key, state: 'sent', chat: window.__wa.CHAT } });
    }, key);
    await pc.locator('[data-wa-later-row]').waitFor({ state: 'detached', timeout: 5000 });
    check(true, '#103 the server says it went — the row goes by itself');

    /* ---------- №104 on a PC ---------- */
    const id = await pc.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem } = await import('/src/services/estimate.ts');
      const { approveAll, leaveOnDebt } = await import('/src/services/flow.ts');
      const { quickInvoice } = await import('/src/services/money.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'J', number: '30581' }, make: 'Nissan', model: 'Altima', year: 2010, name: 'Made-up Friend', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Engine belt replacement', unitPriceFils: 20000 });
      await approveAll(o.id);
      const inv = await quickInvoice(o.id);
      await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
      return o.id;
    });
    await pc.goto(BASE + `#/orders/${id}`);
    const tile = pc.locator('.action-tile', { hasText: 'Back to work' });
    await tile.waitFor({ timeout: 15000 });
    const pill = pc.locator('[data-status]').first();
    check((await pill.getAttribute('data-status')) === 'owes', '#104 a car gone with money owed — «Gone · owes»');
    await pc.screenshot({ path: `${OUT}/03-pc-gone.png` });
    await tile.click();
    await pc.getByText('The car is back in work').waitFor({ timeout: 5000 });
    await pc.waitForTimeout(500);
    const stage = () => pc.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.orders.get(id)).stage, id);
    check((await stage()) === 'ready' && (await pill.getAttribute('data-status')) !== 'owes', `#104 «Back to work» — in the workshop, waiting for its money (${await stage()}, ${await pill.getAttribute('data-status')})`);
    check((await pc.locator('.action-tile', { hasText: 'Back to work' }).count()) === 0, '#104 … the tile gone (the car is here)');
    await pc.screenshot({ path: `${OUT}/04-pc-back-in-work.png` });
    await pc.getByRole('button', { name: 'Undo' }).last().click();
    await pc.waitForTimeout(800);
    check((await stage()) === 'delivered', '#104 «Undo» — gone again, as it was');
    await desk.close();

    /* ---------- №103 on a phone ---------- */
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', colorScheme: 'dark', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await mob.addInitScript(init);
    const ph = await mob.newPage();
    watch(ph);
    await ph.goto(BASE + '#/');
    await ph.waitForTimeout(1200);
    await playServer(ph);
    await ph.goto(BASE + '#/settings');
    await ph.goto(BASE + `#/whatsapp/chat/${encodeURIComponent('971500000777@c.us')}`);
    const pf = ph.locator('[data-wa-field]');
    await pf.waitFor({ timeout: 20000 });
    await pf.fill('Tomorrow at 9');
    await ph.waitForTimeout(400);
    const box = await ph.locator('[data-wa-send]').boundingBox();
    const cdp = await mob.newCDPSession(ph);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await ph.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await ph.locator('[data-later-choices]').waitFor({ timeout: 5000 });
    check((await asked(ph, 'send')).length === 0 && (await pf.inputValue()) === 'Tomorrow at 9', '#103 a phone: a hold on «Send» — «Send later», nothing sent');
    await ph.screenshot({ path: `${OUT}/05-phone-hold.png` });
    await ph.locator('[data-later="in120"]').click();
    await ph.locator('[data-wa-later-row]').waitFor({ timeout: 5000 });
    await ph.waitForTimeout(400);
    const ov = await ph.evaluate(() => {
      const r = document.querySelector('[data-wa-later-row]').getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth + 0.5;
    });
    check(ov, '#103 a phone: the row within the screen');
    await ph.screenshot({ path: `${OUT}/06-phone-row.png` });
    await pf.fill('Thanks');
    await ph.waitForTimeout(400);
    const box2 = await ph.locator('[data-wa-send]').boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box2.x + 18, y: box2.y + 18 }] });
    await ph.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await ph.waitForTimeout(800);
    const tapped = await asked(ph, 'send');
    check(tapped.length === 1 && tapped[0].body.text === 'Thanks', '#103 a phone: a tap on «Send» — sent at once, as ever');
    await mob.close();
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
