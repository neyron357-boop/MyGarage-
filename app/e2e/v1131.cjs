const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.131 (№153) — a chat's screenshot: from the message's menu, the head's button (PC) and «＋» (a phone); higher and lower; forwarded;
 * failed and taken again; «Скрин» of the customer's and the owner's yes. The garage's server is played in the page, everything made up.
 * Usage: BASE_URL=http://localhost:5190/ [WHERE=desk] [W=320] [SCHEME=dark] [LANG_UI=en] node e2e/v1131.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1131');
fs.mkdirSync(OUT, { recursive: true });
const CHAT = '971500000031@c.us';
const BOSS = '971500000032@c.us';

(async () => {
  let browser;
  for (const channel of [undefined, 'chrome', 'msedge']) if (!browser) browser = await chromium.launch(channel ? { channel } : {}).catch(() => undefined);
  const errors = [];
  const check = (ok, what) => (console.log(`${ok ? 'ok' : 'FAIL'} ${what}`), ok || errors.push(what));
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME });
  await ctx.addInitScript(([s, l]) => (localStorage.setItem('mygarage.feedback', '0'), localStorage.setItem('mygarage.scheme', s), localStorage.setItem('mygarage.lang', l)), [SCHEME, L]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 300)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const snap = (n) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${n}.png` });
  const press = (l) => (desk ? l.click() : l.tap());
  // (React's strict mode asks the first one twice, in development only)
  const asked = () => page.evaluate(() => window.__asked.filter((q, i, a) => !i || JSON.stringify(q) !== JSON.stringify(a[i - 1])));
  const until = async (fn, what) => {
    for (let k = 0; k < 40; k++) {
      if (await fn()) return check(true, what);
      await wait(200);
    }
    return check(false, what);
  };
  try {
    await page.goto(BASE + '#/', { timeout: 120000 });
    await wait(1200);
    const jobId = await page.evaluate(
      async ([CHAT, BOSS]) => {
        const { ensureSeed } = await import('/src/services/seed.ts');
        const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
        const { checkIn } = await import('/src/services/orders.ts');
        const { addItem, updateItem } = await import('/src/services/estimate.ts');
        const { saveWaAuto } = await import('/src/services/waAuto.ts');
        const { db } = await import('/src/db/db.ts');
        await ensureSeed();
        await db.settings.update('main', { cashStartFils: 90000 });
        window.__asked = [];
        window.__files = [];
        const chats = [[CHAT, 'Test Customer'], [BOSS, 'Test Owner']].map(([id, name], i) => ({ id, name, group: false, phone: id.split('@')[0], unread: 0, t: Date.now() - i * 1000, archived: false, pinned: false, muted: false, self: false, last: null }));
        const msgs = ['Hello', 'Your estimate is ready', 'Ok, go ahead', 'Thank you'].map((text, i) => ({ id: `${i % 2 ? 'true' : 'false'}_${CHAT}_K${i}`, chat: CHAT, t: Date.now() - (9 - i) * 60000, me: !!(i % 2), type: 'chat', text, ack: 3 }));
        const picture = (by) => {
          const c = Object.assign(document.createElement('canvas'), { width: 1170, height: 2532 });
          const g = c.getContext('2d');
          g.fillStyle = '#efe7de';
          g.fillRect(0, 0, 1170, 2532);
          g.fillStyle = '#fff';
          g.fillRect(0, 0, 1170, 180);
          g.fillRect(40, 1500, 700, 170);
          g.fillStyle = '#d9fdd3';
          g.fillRect(400, 1200, 730, 220);
          g.fillStyle = '#111';
          g.font = '54px sans-serif';
          g.fillText('Test chat ' + by, 160, 110);
          g.fillText('Ok, go ahead', 80, 1600);
          return c.toDataURL('image/jpeg', 0.8).split(',')[1];
        };
        setWaTransport(async (p, init) => {
          if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 2, unread: 0, shot: true };
          if (p === 'chats') return { chats, total: 2, unread: 0 };
          if (p === 'messages') return { messages: init.query.chat === CHAT ? msgs : [], more: false };
          if (p === 'number') return { ok: true, chat: init.query.phone + '@c.us' };
          if (p === 'shot') {
            window.__asked.push(init.query);
            await new Promise((r) => setTimeout(r, 500));
            if (window.__fail) throw new Error('no');
            const by = Math.max(-1000, Number(init.query.by || 0));
            return { ok: true, mime: 'image/jpeg', data: picture(by), by, up: by > -1000, down: by < 0 };
          }
          if (p === 'file') {
            window.__files.push([init.query.chat, init.file.type, init.file.size]);
            return { msg: { id: `true_${init.query.chat}_F${window.__files.length}`, chat: init.query.chat, t: Date.now(), me: true, type: 'image', text: '', ack: 1 } };
          }
          return {};
        });
        await refreshWa();
        await saveWaAuto('boss', { to: { chat: BOSS, name: 'Test Owner' }, on: false });
        await db.suppliers.put({ id: 'x-a', name: 'Test Parts', phone: '+971501110001', whatsapp: '+971501110001', waBy: 'hand' });
        const o = await checkIn({ plate: { emirate: 'DXB', code: 'B', number: '12801' }, make: 'Toyota', model: 'Camry', year: 2019, name: 'Test Customer', phone: '+971500000031', docLanguage: 'en', complaint: '', arrivedNow: true });
        const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Water pump', unitPriceFils: 30000 });
        await updateItem(pump.id, { offers: [{ id: 'of1', kind: 'oem', costFils: 21000, supplierId: 'x-a' }] });
        return o.id;
      },
      [CHAT, BOSS],
    );
    const sheet = page.locator('[data-wa-shot]');
    const ready = () => page.locator('[data-wa-shot="ready"] [data-wa-shot-img]').waitFor();
    const shut = async () => (await page.keyboard.press('Escape'), await sheet.waitFor({ state: 'detached' }), wait(300));

    await page.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(CHAT)}`);
    const words = page.locator(".wa-bubble").getByText("Ok, go ahead").last();
    await words.waitFor();
    await wait(800);
    await snap('1-chat');
    // 1. at a message
    if (desk) await words.click({ button: 'right' });
    else {
      const b = await words.boundingBox();
      const cdp = await ctx.newCDPSession(page);
      const at = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
      await wait(750);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await wait(500);
    await snap('2-menu');
    const name = L === 'ru' ? 'Скриншот' : 'Screenshot';
    await press(page.getByText(name, { exact: true }).last());
    await sheet.waitFor();
    await ready();
    await wait(400);
    await snap('3-shot');
    check(JSON.stringify(await asked()) === JSON.stringify([{ chat: CHAT, id: `false_${CHAT}_K2` }]), 'taken at that very message');
    const fits = await page.evaluate(() => {
      const f = document.querySelector('.wa-shot-frame').getBoundingClientRect();
      const b = document.querySelector('[data-wa-shot-forward]').getBoundingClientRect();
      const body = document.querySelector('[data-wa-shot]').closest('.mantine-Modal-content');
      return { ratio: f.width / f.height, foot: b.bottom <= innerHeight, wide: body.scrollWidth - body.clientWidth, right: document.querySelector('.wa-shot-step').getBoundingClientRect().right <= innerWidth };
    });
    check(Math.abs(fits.ratio - 390 / 844) < 0.02 && fits.foot && fits.wide <= 0 && fits.right, `the whole phone screen and its button in sight ${JSON.stringify(fits)}`);
    // 2. higher, lower
    check(await page.locator('[data-wa-shot-down]').isDisabled(), 'nothing below — said');
    await press(page.locator('[data-wa-shot-up]'));
    await ready();
    await press(page.locator('[data-wa-shot-up]'));
    await ready();
    check(await page.locator('[data-wa-shot-up]').isDisabled(), 'the top — said');
    await press(page.locator('[data-wa-shot-down]'));
    await ready();
    check((await asked()).slice(1).map((q) => q.by).join() === '-520,-1040,-480', `higher twice, lower from where it stopped: ${(await asked()).slice(1).map((q) => q.by)}`);
    // 3. forwarded
    await press(page.locator('[data-wa-shot-forward]'));
    await press(page.locator(`[data-chat-pick="${BOSS}"]`));
    await press(page.locator('[data-chat-confirm]'));
    await until(() => page.evaluate((b) => window.__files.length === 1 && window.__files[0][0] === b && window.__files[0][1] === 'image/jpeg', BOSS), 'forwarded to the chat picked, as a photo');
    await sheet.waitFor({ state: 'detached' });
    await wait(700);
    // 4. the chat's end: the head's button (a PC), «＋» (a phone); it fails — said, taken again
    await page.evaluate(() => (window.__fail = true));
    if (desk) await page.locator('[data-wa-head-shot]').click();
    else {
      await press(page.locator('[data-wa-plus]').last());
      await page.locator('[data-wa-quick-act="shot"]').waitFor();
      await wait(500);
      await snap('4-plus');
      await press(page.locator('[data-wa-quick-act="shot"]'));
    }
    await page.locator('[data-wa-shot="failed"]').waitFor();
    await wait(400);
    await snap('5-failed');
    await page.evaluate(() => (window.__fail = false));
    await press(page.locator('[data-wa-shot-again]'));
    await ready();
    check(!(await asked()).at(-1).id, 'the end of the chat, taken again');
    await shut();
    // 5. a purchase: the two yeses
    await page.goto(BASE + `#/orders/${jobId}`);
    const order = (desk ? page : page.locator('.screen[data-role="top"]')).locator(`:is(button.add-extra[aria-label="${L === 'ru' ? 'Заказать' : 'Order'}"], [data-part-act="buy"])`);
    await order.waitFor();
    await wait(600);
    await press(order);
    const buy = page.locator('.buy-sheet');
    const step = (who, st) => buy.locator(`[data-buy-step="${who}"]${st ? `[data-state="${st}"]` : ''}`);
    await step('client').waitFor();
    await wait(600);
    for (const [who, chat] of [['client', CHAT], ['owner', BOSS]]) {
      await press(step(who).locator('[data-buy-shot]'));
      await ready();
      await wait(400);
      await snap(`6-${who}`);
      check((await asked()).at(-1).chat === chat, `${who}: his own chat`);
      check((await page.locator('[data-wa-shot-gallery]').count()) === 1, '…the gallery still there');
      check((await step(who).getAttribute('data-state')) !== 'ok', '…nothing agreed by itself');
      await press(page.locator('[data-wa-shot-use]'));
      await step(who, 'ok').locator('[data-buy-shot-open]').waitFor();
      check(true, `${who}: kept with the screenshot`);
      await wait(700);
    }
    await buy.locator('[data-buy-go]').waitFor();
    await snap('7-both');
    const kept = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.media.where('ownerId').equals(id).toArray()).map((m) => m.slot).sort().join(), jobId);
    check(kept === 'buyClientOk,buyOwnerOk', `on the job: ${kept}`);
  } catch (e) {
    errors.push(String(e).slice(0, 500));
    await snap('failed').catch(() => undefined);
  }
  await browser.close();
  console.log(errors.length ? `FAILED\n${errors.join('\n')}` : 'ALL OK');
  process.exit(errors.length ? 1 : 0);
})();
