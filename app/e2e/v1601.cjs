const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.60.1 — the owner's notes #43–#47 (ZIP 09/12/2026, a PC 1920×1014), WhatsApp on a PC. Every name made up, the server played in
 * the page (`setWaTransport`): nobody's WhatsApp is touched, nothing is sent anywhere.
 * - #43: the menu's strip over the chats does not open under the mouse (56 px stays); an icon's name is said beside it, to the right;
 * - #44: the tabs are «Customers · Suppliers · Personal · Work» — no «Unread», no chips of the own chats; «Work» lists them;
 * - #47: a row's buttons under the mouse never paint over the list's sticky head (search and tabs) as the row scrolls under it;
 * - #45: the video player's stage is one cell its own size — an upright phone video is letterboxed, not cut and enlarged
 *   (the old rule reproduces the fault: the cell three times the stage's height);
 * - #46: a chat's photo — «Draw»: a pen line, an arrow, a circle, «Undo», a caption, «Send» → a JPEG with the marks to this chat;
 *   the editor and the view close, the chat is in front again.
 * Shots — test-results/v1601/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1601.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1601');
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

/** The server's part, in the page: own chats (oneself, groups given «Work»), customers, a supplier; a customer's chat has a photo. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const min = 60_000;
    const ME = '971500000001';
    // A photo of its own: a grey car-ish shape on a light floor, 960 × 1280 (upright, as a phone's).
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 1280;
    const g = c.getContext('2d');
    g.fillStyle = '#d9d4cc';
    g.fillRect(0, 0, 960, 1280);
    g.fillStyle = '#5b6770';
    g.fillRect(120, 420, 720, 380);
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(260, 820, 90, 0, Math.PI * 2);
    g.arc(700, 820, 90, 0, Math.PI * 2);
    g.fill();
    const photo = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const photoUrl = URL.createObjectURL(photo);
    const small = document.createElement('canvas');
    small.width = 48;
    small.height = 64;
    small.getContext('2d').drawImage(c, 0, 0, 48, 64);
    const thumb = small.toDataURL('image/jpeg', 0.5).split(',')[1];

    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const groups = ['Sunrise Garage All Car Job Order', 'North Star Auto Service Team', 'Blue Lagoon Carwash Partners'];
    const own = groups.map((name, i) => chat(`12036300000000000${i}@g.us`, name, '', { group: true, t: now - (i + 1) * min, unread: i === 1 ? 2 : 0 }));
    const people = Array.from({ length: 40 }, (_, i) => chat(`55512345670${String(i).padStart(3, '0')}@lid`, `Customer ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? 2 : ''}`, `97150100${String(i).padStart(4, '0')}`, { t: now - (60 + i) * min }));
    const supplier = chat('5551234500001@lid', 'Made-up Parts Trading', '971501999999', { t: now - 10 * min });
    const self = chat('5551234567999@lid', 'You', ME, { self: true, t: now - 30 * min });
    const chats = [self, ...own, supplier, ...people].map((x) => ({ ...x, last: { id: `false_${x.id}_M1`, t: x.t, me: false, type: 'chat', text: 'Hello' } }));
    const tags = Object.fromEntries([...own.map((x) => [x.id, 'work']), ...people.map((x) => [x.id, 'customer']), [supplier.id, 'supplier']]);
    await db.settings.update('main', { phone: '+971500000001', waChatTags: tags });
    const PHOTO_CHAT = people[0].id;
    const messages = {
      [PHOTO_CHAT]: [
        { id: `false_${PHOTO_CHAT}_P1`, chat: PHOTO_CHAT, t: now - 6 * min, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', size: photo.size, w: 960, h: 1280, thumb, here: true } },
        { id: `false_${PHOTO_CHAT}_M1`, chat: PHOTO_CHAT, t: now - 5 * min, me: false, type: 'chat', text: 'This one, the front left', ack: 0 },
      ],
    };
    const files = { [`false_${PHOTO_CHAT}_P1`]: photoUrl };
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: chats.length, unread: 2 };
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: true, ...state });
    window.__wa = { chats, own: own.map((x) => x.id).concat(self.id), photoChat: PHOTO_CHAT, sent: [] };
    setWaTransport(
      async (p, init) => {
        await new Promise((r) => setTimeout(r, 40));
        if (p === 'status') return status();
        if (p === 'chats') return { chats, total: chats.length, unread: 2 };
        if (p === 'messages') return { messages: messages[init.query.chat] ?? [{ id: `false_${init.query.chat}_M1`, chat: init.query.chat, t: now - 5 * min, me: false, type: 'chat', text: 'Hello', ack: 0 }], more: false };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
        if (p === 'file') {
          const f = init.file;
          const bmp = await createImageBitmap(f);
          // The sent picture: its size, and what colour is where the pen went (the middle of the photo).
          const cv = document.createElement('canvas');
          cv.width = bmp.width;
          cv.height = bmp.height;
          const cx = cv.getContext('2d');
          cx.drawImage(bmp, 0, 0);
          const red = (x, y) => {
            const d = cx.getImageData(Math.round(x * bmp.width), Math.round(y * bmp.height), 1, 1).data;
            return d[0] > 180 && d[1] < 110 && d[2] < 110;
          };
          window.__wa.sent.push({ chat: init.query.chat, caption: init.query.caption ?? '', type: f.type, w: bmp.width, h: bmp.height, redMid: red(0.5, 0.5), redCorner: red(0.02, 0.02) });
          const sent = { id: `true_${init.query.chat}_S${window.__wa.sent.length}`, chat: init.query.chat, t: Date.now(), me: true, type: 'image', text: init.query.caption ?? '', ack: 1, file: { mime: f.type, size: f.size, here: true } };
          (messages[init.query.chat] ??= []).push(sent);
          files[sent.id] = URL.createObjectURL(f);
          return { ok: true, msg: sent };
        }
        throw new SyncError(404, 'not found');
      },
      (kind, id) => (kind === 'media' ? (files[id] ?? '') : ''),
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
    await pc.locator('[data-wa-chips]').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(800);

    // #43 — the strip: the mouse on WhatsApp's icon; it stays 56 px, its name to the right of it.
    const side = pc.locator('.desk-side');
    const item = pc.locator('.desk-nav-item[data-route="/whatsapp"]');
    const ib = await item.boundingBox();
    await pc.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2);
    await pc.waitForTimeout(1000);
    const sw = (await side.boundingBox()).width;
    check(sw <= 60, `#43 the strip does not open under the mouse: ${Math.round(sw)} px`);
    const tip = await pc.evaluate(() => {
      const el = document.querySelector('.desk-tip[data-on]');
      return el ? { text: el.textContent, side: el.dataset.side, left: el.getBoundingClientRect().left } : null;
    });
    check(!!tip && tip.text === 'WhatsApp' && tip.side === 'right' && tip.left >= ib.x + ib.width, `#43 its name beside it, to the right: ${JSON.stringify(tip)}`);
    // v1.97 (note #84): no cash row at the foot of the menu — «Money» above is the one way in.
    check((await pc.locator('.desk-side-cash').count()) === 0, '#84 no second «money» button in the menu');
    const twinItem = pc.locator('[data-twin-side]');
    const cb = await twinItem.boundingBox();
    await pc.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await pc.waitForTimeout(300);
    const twinTip = await pc.evaluate(() => document.querySelector('.desk-tip[data-on]')?.textContent ?? '');
    check(/Split screen/.test(twinTip), `#43 a foot button's name too: «${twinTip}»`);
    await pc.screenshot({ path: `${OUT}/01-pc-strip-tip.png` });
    await pc.mouse.move(1200, 500);

    // #44 — four tabs, no «Unread», no own chips; «Work» lists the own chats.
    const tabs = await pc.locator('[data-wa-chips] [data-wa-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wa-tab')));
    check(JSON.stringify(tabs) === JSON.stringify(['customers', 'suppliers', 'personal', 'work']), `#44 tabs: ${tabs.join(' · ')}`);
    check((await pc.locator('[data-wa-own-chat], [data-wa-tab="unread"]').count()) === 0, '#44 no own chips, no «Unread»');
    const workN = await pc.locator('[data-wa-tab="work"] .wa-filter-n').innerText().catch(() => '');
    check(workN === '1', `#44 «Work» counts its unread chats: ${workN}`);
    await pc.locator('[data-wa-tab="work"]').click();
    await pc.waitForTimeout(400);
    const workRows = await pc.locator('.wa-desk-list .wa-chats [data-wa-chat]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wa-chat')));
    const own = await pc.evaluate(() => window.__wa.own);
    check(workRows.length === own.length && own.every((id) => workRows.includes(id)), `#44 «Work» — the own chats: ${workRows.length} of ${own.length}`);
    await pc.screenshot({ path: `${OUT}/02-pc-work-tab.png` });
    await pc.locator('[data-wa-tab="customers"]').click();
    await pc.waitForTimeout(400);
    const custRows = await pc.locator('.wa-desk-list .wa-chats [data-wa-chat]').count();
    check(custRows >= 20, `#44 «Customers» as before: ${custRows} rows`);

    // #47 — a row's buttons (shown as under the mouse) scrolled under the sticky head: the head is on top.
    await pc.addStyleTag({ content: 'html.desk .row-hover { opacity: 1 !important; }' });
    const list = pc.locator('.wa-desk-list');
    const head = await pc.locator('.wa-list-head').boundingBox();
    await list.evaluate((el) => (el.scrollTop = 0));
    const firstRow = pc.locator('.wa-desk-list .wa-chats .list-row').nth(2);
    const rb = await firstRow.boundingBox();
    // Scroll the list so that this row's middle sits 20 px over the head's foot.
    await list.evaluate((el, by) => (el.scrollTop += by), rb.y + rb.height / 2 - (head.y + head.height - 20));
    await pc.waitForTimeout(300);
    const hit = await pc.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { inHead: !!el?.closest('.wa-list-head'), inHover: !!el?.closest('.row-hover'), cls: el?.className?.toString().slice(0, 60) };
    }, { x: head.x + head.width - 60, y: head.y + head.height - 20 });
    check(hit.inHead && !hit.inHover, `#47 the head stays over a scrolled row's buttons: ${JSON.stringify(hit)}`);
    await pc.screenshot({ path: `${OUT}/03-pc-row-under-head.png`, clip: { x: head.x, y: head.y, width: head.width, height: head.height + 140 } });

    // #45 — the player's stage with an upright phone video (480 × 848, made here): letterboxed in the stage, not cut.
    // (A replaced element of a phone video's size — a canvas 480 × 848 with the video's class: MediaRecorder crashes headless Chrome;
    // the cell's sizing is the same for any replaced element with width and height 100 %.)
    const vid = await pc.evaluate(async () => {
      const W = 480;
      const H = 848;
      const measure = async (old) => {
        const vp = document.createElement('div');
        vp.className = 'vp';
        vp.innerHTML = '<div class="vp-top"><button class="cam-icon"></button></div><div class="vp-stage"></div><div class="vp-bottom"><button class="cam-icon"></button></div>';
        const stage = vp.querySelector('.vp-stage');
        if (old) stage.style.gridTemplate = 'none';
        const v = document.createElement('canvas');
        v.width = W;
        v.height = H;
        v.className = 'vp-video';
        stage.appendChild(v);
        document.body.appendChild(vp);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const s = stage.getBoundingClientRect();
        const b = v.getBoundingClientRect();
        // The picture inside the element (object-fit: contain), and how much of it the stage shows.
        const k = Math.min(b.width / W, b.height / H);
        const pw = W * k;
        const ph = H * k;
        const top = b.top + (b.height - ph) / 2;
        const shown = Math.max(0, Math.min(top + ph, s.bottom) - Math.max(top, s.top)) / ph;
        const out = { stageH: Math.round(s.height), boxH: Math.round(b.height), picW: Math.round(pw), picH: Math.round(ph), shown: Math.round(shown * 100) / 100 };
        vp.remove();
        return out;
      };
      return { now: await measure(false), old: await measure(true) };
    });
    check(vid.now.boxH <= vid.now.stageH + 1 && vid.now.shown === 1 && vid.now.picH <= vid.now.stageH + 1, `#45 an upright video whole in the stage: ${JSON.stringify(vid.now)}`);
    check(vid.old.shown < 0.6, `#45 (the old rule reproduces the fault — cut and enlarged: ${JSON.stringify(vid.old)})`);

    // #46 — a chat's photo: «Draw», marks, a caption, «Send».
    const photoChat = await pc.evaluate(() => window.__wa.photoChat);
    await list.evaluate((el) => (el.scrollTop = 0));
    await pc.locator(`.wa-desk-list [data-wa-chat="${photoChat}"]`).click();
    await pc.locator('.wa-pic-open').first().waitFor({ timeout: 10000 });
    await pc.waitForTimeout(400);
    await pc.locator('.wa-pic-open').first().click();
    await pc.locator('[data-photo-draw-open]').waitFor({ timeout: 10000 });
    await pc.screenshot({ path: `${OUT}/04-pc-viewer-draw-button.png` });
    await pc.locator('[data-photo-draw-open]').click();
    const canvas = pc.locator('[data-draw-canvas]');
    await canvas.waitFor({ timeout: 10000 });
    await pc.waitForTimeout(300);
    check((await pc.locator('[data-draw-send]').isDisabled()) === true, '#46 «Send» waits for a mark');
    const cvb = await canvas.boundingBox();
    const P = (fx, fy) => ({ x: cvb.x + cvb.width * fx, y: cvb.y + cvb.height * fy });
    // A pen line across the middle.
    let a = P(0.3, 0.5);
    await pc.mouse.move(a.x, a.y);
    await pc.mouse.down();
    for (let i = 1; i <= 20; i++) {
      const q = P(0.3 + (0.4 * i) / 20, 0.5);
      await pc.mouse.move(q.x, q.y);
    }
    await pc.mouse.up();
    // An arrow, yellow.
    await pc.locator('[data-draw-tool="arrow"]').click();
    await pc.locator('[data-draw-color="yellow"]').click();
    a = P(0.15, 0.2);
    let b = P(0.35, 0.35);
    await pc.mouse.move(a.x, a.y);
    await pc.mouse.down();
    await pc.mouse.move(b.x, b.y, { steps: 6 });
    await pc.mouse.up();
    // A circle, then «Undo» takes it back.
    await pc.locator('[data-draw-tool="oval"]').click();
    a = P(0.6, 0.15);
    b = P(0.85, 0.3);
    await pc.mouse.move(a.x, a.y);
    await pc.mouse.down();
    await pc.mouse.move(b.x, b.y, { steps: 6 });
    await pc.mouse.up();
    await pc.screenshot({ path: `${OUT}/05-pc-drawing.png` });
    await pc.locator('[data-draw-undo]').click();
    // A click without a drag: no circle.
    await pc.mouse.click(P(0.7, 0.8).x, P(0.7, 0.8).y);
    const painted = await canvas.evaluate((el) => {
      const g = el.getContext('2d');
      const d = g.getImageData(0, 0, el.width, el.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    });
    check(painted > 200, `#46 the marks on the canvas: ${painted} px painted`);
    await pc.locator('[data-draw-caption]').fill('Here, the front left');
    await pc.screenshot({ path: `${OUT}/06-pc-drawn.png` });
    await pc.locator('[data-draw-send]').click();
    await pc.waitForFunction(() => window.__wa.sent.length > 0, null, { timeout: 10000 });
    const sent = await pc.evaluate(() => window.__wa.sent[0]);
    check(sent.chat === photoChat && sent.caption === 'Here, the front left' && sent.type === 'image/jpeg', `#46 sent to this chat with its caption: ${JSON.stringify({ chat: sent.chat === photoChat, caption: sent.caption, type: sent.type })}`);
    check(sent.w === 960 && sent.h === 1280 && sent.redMid && !sent.redCorner, `#46 the photo at its size, the red line drawn into it: ${JSON.stringify(sent)}`);
    await pc.waitForTimeout(1200);
    check((await pc.locator('[data-photo-draw], .viewer').count()) === 0, '#46 the editor and the view closed — the chat in front');
    check(pc.url().includes('/whatsapp/chat/'), `#46 still in the chat: ${decodeURIComponent(pc.url()).split('#')[1]}`);
    await pc.screenshot({ path: `${OUT}/07-pc-sent.png` });

    // Escape: the editor alone closes, the view stays.
    await pc.locator('.wa-pic-open').first().click();
    await pc.locator('[data-photo-draw-open]').click();
    await canvas.waitFor({ timeout: 10000 });
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(500);
    check((await pc.locator('[data-photo-draw]').count()) === 0 && (await pc.locator('.viewer').count()) === 1, '#46 Escape closes the editor only');
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(500);
    check((await pc.locator('.viewer').count()) === 0, 'then the view');
    await desk.close();

    // A phone: the editor at 390 × 844 — everything within the screen, finger-sized.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB' });
    await phone.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'en');
    });
    const ph = await phone.newPage();
    watch(ph, 'phone');
    await ph.goto(BASE + '#/');
    await ph.waitForTimeout(1200);
    await playServer(ph);
    const pchat = await ph.evaluate(() => window.__wa.photoChat);
    await ph.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(pchat)}`);
    await ph.locator('.screen[data-role="top"] .wa-pic-open').first().waitFor({ timeout: 20000 });
    await ph.waitForTimeout(500);
    await ph.locator('.screen[data-role="top"] .wa-pic-open').first().click();
    await ph.locator('[data-photo-draw-open]').click();
    await ph.locator('[data-draw-canvas]').waitFor({ timeout: 10000 });
    await ph.waitForTimeout(400);
    const fit = await ph.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('[data-photo-draw] button, [data-photo-draw] input, [data-draw-canvas]')) {
        const r = el.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) out.push(el.className || el.tagName);
      }
      return { out, scrollW: document.documentElement.scrollWidth };
    });
    check(fit.out.length === 0 && fit.scrollW <= 390, `phone: the editor within the screen: ${JSON.stringify(fit)}`);
    await ph.screenshot({ path: `${OUT}/08-phone-editor.png` });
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
