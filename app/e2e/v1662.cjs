const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.66.2 — the owner's notes #48–#49 (ZIP 10/12/2026, a PC 1920×1014), WhatsApp on a PC. Every name made up, the server played in
 * the page (`setWaTransport`): nobody's WhatsApp is touched, nothing is sent anywhere.
 * - #49: the contact's panel, «Media»: a photo WhatsApp keeps no preview of shows the photo itself, a video — its first frame, a file
 *   WhatsApp no longer has — its mark (before: empty squares, the one preview blurred);
 * - #48: the files picked, before they go — «Crop» and «Draw» over a photo: the box pulled, the photo turned, a box and words drawn,
 *   «Undo»; «Done» puts the changed copy in the picked one's place, and only «Send» sends it — cut, turned, with the marks.
 * - the phone: the editor (now with its tools in a row of their own, and cutting) within 390 × 844.
 * Shots — test-results/v1662/.
 *
 * Usage: BASE_URL=http://localhost:5173/ node e2e/v1662.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1662');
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

/** The server's part, in the page: a customer's chat with photos (some without WhatsApp's preview), a video, a gone file. */
async function playServer(page) {
  await page.evaluate(async () => {
    const { setWaTransport } = await import('/src/services/whatsapp.ts');
    const { db } = await import('/src/db/db.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const now = Date.now();
    const min = 60_000;
    const ME = '971500000001';
    const picture = async (w, h, paint, type = 'image/jpeg') => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      paint(c.getContext('2d'), w, h);
      const blob = await new Promise((r) => c.toBlob(r, type, 0.9));
      const small = document.createElement('canvas');
      small.width = Math.round(w / 20);
      small.height = Math.round(h / 20);
      small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
      return { blob, url: URL.createObjectURL(blob), thumb: small.toDataURL('image/jpeg', 0.5).split(',')[1] };
    };
    const car = (g, w, h) => {
      g.fillStyle = '#d9d4cc';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#5b6770';
      g.fillRect(w * 0.12, h * 0.33, w * 0.76, h * 0.3);
      g.fillStyle = '#222';
      g.beginPath();
      g.arc(w * 0.27, h * 0.64, w * 0.09, 0, Math.PI * 2);
      g.arc(w * 0.73, h * 0.64, w * 0.09, 0, Math.PI * 2);
      g.fill();
    };
    const p1 = await picture(960, 1280, car);
    const p2 = await picture(1280, 960, (g, w, h) => {
      g.fillStyle = '#2e6bd1';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd60a';
      g.fillRect(w * 0.25, h * 0.25, w * 0.5, h * 0.5);
    });
    // A gone file: an address that no longer answers.
    const goneUrl = URL.createObjectURL(new Blob(['x'], { type: 'image/jpeg' }));
    URL.revokeObjectURL(goneUrl);

    // A short video of its own (WebCodecs VP8, put in a WebM here — headless Chrome records nothing): green, then red.
    const video = await (async () => {
      const W = 320;
      const H = 240;
      const chunks = [];
      const enc = new VideoEncoder({ output: (ch) => {
        const b = new Uint8Array(ch.byteLength);
        ch.copyTo(b);
        chunks.push({ t: ch.timestamp, data: b });
      }, error: () => undefined });
      enc.configure({ codec: 'vp8', width: W, height: H, bitrate: 400_000, framerate: 10 });
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d');
      for (let i = 0; i < 10; i++) {
        g.fillStyle = i < 5 ? '#2fb34a' : '#d23a2f';
        g.fillRect(0, 0, W, H);
        const f = new VideoFrame(c, { timestamp: i * 100_000 });
        enc.encode(f, { keyFrame: true });
        f.close();
      }
      await enc.flush();
      const bytes = [];
      const num = (v, n) => Array.from({ length: n }, (_, i) => (v / 2 ** (8 * (n - 1 - i))) & 0xff);
      const el = (id, body) => [...id, 0x01, ...num(body.length, 7), ...body];
      const uint = (id, v) => el(id, num(v, 4));
      const str = (id, s) => el(id, [...new TextEncoder().encode(s)]);
      bytes.push(...el([0x1a, 0x45, 0xdf, 0xa3], [...uint([0x42, 0x86], 1), ...uint([0x42, 0xf7], 1), ...uint([0x42, 0xf2], 4), ...uint([0x42, 0xf3], 8), ...str([0x42, 0x82], 'webm'), ...uint([0x42, 0x87], 2), ...uint([0x42, 0x85], 2)]));
      const info = el([0x15, 0x49, 0xa9, 0x66], [...uint([0x2a, 0xd7, 0xb1], 1_000_000), ...str([0x4d, 0x80], 't'), ...str([0x57, 0x41], 't')]);
      const tracks = el([0x16, 0x54, 0xae, 0x6b], el([0xae], [...uint([0xd7], 1), ...uint([0x73, 0xc5], 1), ...uint([0x83], 1), ...str([0x86], 'V_VP8'), ...el([0xe0], [...uint([0xb0], W), ...uint([0xba], H)])]));
      const blocks = chunks.flatMap((ch) => el([0xa3], [0x81, ...num(Math.round(ch.t / 1000), 2), 0x80, ...ch.data]));
      const cluster = el([0x1f, 0x43, 0xb6, 0x75], [...uint([0xe7], 0), ...blocks]);
      const body = [...info, ...tracks, ...cluster];
      bytes.push(0x18, 0x53, 0x80, 0x67, 0x01, ...num(body.length, 7), ...body);
      return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/webm' }));
    })();

    const chat = (id, name, phone, over = {}) => ({ id, name, group: false, phone, unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    const people = Array.from({ length: 12 }, (_, i) => chat(`55512345670${String(i).padStart(3, '0')}@lid`, `Customer ${String.fromCharCode(65 + i)}`, `97150100${String(i).padStart(4, '0')}`, { t: now - (60 + i) * min }));
    const chats = people.map((x) => ({ ...x, last: { id: `false_${x.id}_M1`, t: x.t, me: false, type: 'chat', text: 'Hello' } }));
    await db.settings.update('main', { phone: '+971500000001', waChatTags: Object.fromEntries(people.map((x) => [x.id, 'customer'])) });
    const CHAT = people[0].id;
    const id = (k) => `false_${CHAT}_${k}`;
    const messages = {
      [CHAT]: [
        { id: id('P1'), chat: CHAT, t: now - 9 * min, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', size: p1.blob.size, w: 960, h: 1280, thumb: p1.thumb, here: true } },
        { id: id('M1'), chat: CHAT, t: now - 5 * min, me: false, type: 'chat', text: 'This one, the front left', ack: 0 },
      ],
    };
    // «Media»: as WhatsApp Web gives it — a photo with its preview, one without (WhatsApp fetches it when it draws it), a video
    // without, a photo no longer on WhatsApp.
    const media = [
      { id: id('P1'), chat: CHAT, t: now - 9 * min, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', w: 960, h: 1280, thumb: p1.thumb, here: true } },
      { id: id('P2'), chat: CHAT, t: now - 10 * min, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', w: 1280, h: 960, here: true } },
      { id: id('V1'), chat: CHAT, t: now - 11 * min, me: false, type: 'video', text: '', ack: 0, file: { mime: 'video/webm', w: 320, h: 240, sec: 1, here: true } },
      { id: id('P3'), chat: CHAT, t: now - 12 * min, me: false, type: 'image', text: '', ack: 0, file: { mime: 'image/jpeg', w: 800, h: 600, here: false } },
    ];
    const files = { [id('P1')]: p1.url, [id('P2')]: p2.url, [id('V1')]: video, [id('P3')]: goneUrl };
    const state = { phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 0, me: { id: `${ME}@c.us`, phone: ME, name: 'Garage' }, platform: 'smbi', web: '2.3000.1055910951', error: '', chats: chats.length, unread: 0 };
    const status = () => ({ ok: true, available: true, installed: true, browser: true, on: true, ...state });
    window.__wa = { chat: CHAT, ids: { p1: id('P1'), p2: id('P2'), v1: id('V1'), p3: id('P3') }, sent: [] };
    setWaTransport(
      async (p, init) => {
        await new Promise((r) => setTimeout(r, 40));
        if (p === 'status') return status();
        if (p === 'chats') return { chats, total: chats.length, unread: 0 };
        if (p === 'messages') return { messages: messages[init.query.chat] ?? [{ id: `false_${init.query.chat}_M1`, chat: init.query.chat, t: now - 5 * min, me: false, type: 'chat', text: 'Hello', ack: 0 }], more: false };
        if (p === 'chat-media') return { messages: init.query.chat === CHAT ? media : [] };
        if (p === 'presence') return { online: false, typing: null };
        if (p === 'seen') return { ok: true, unread: 0 };
        if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
        if (p === 'file') {
          const f = init.file;
          const bmp = await createImageBitmap(f);
          const cv = document.createElement('canvas');
          cv.width = bmp.width;
          cv.height = bmp.height;
          const cx = cv.getContext('2d');
          cx.drawImage(bmp, 0, 0);
          // What colour is where (fractions of the sent picture).
          const at = (x, y) => Array.from(cx.getImageData(Math.min(bmp.width - 1, Math.round(x * bmp.width)), Math.min(bmp.height - 1, Math.round(y * bmp.height)), 1, 1).data.slice(0, 3));
          let red = 0;
          let yellow = 0;
          const d = cx.getImageData(0, 0, bmp.width, bmp.height).data;
          for (let i = 0; i < d.length; i += 4 * 7) {
            if (d[i] > 190 && d[i + 1] < 110 && d[i + 2] < 110) red++;
            if (d[i] > 200 && d[i + 1] > 180 && d[i + 2] < 90) yellow++;
          }
          window.__wa.sent.push({ chat: init.query.chat, name: init.query.name, caption: init.query.caption ?? '', type: f.type, w: bmp.width, h: bmp.height, corner: at(0.03, 0.03), edge: at(0.5, 0.3), middle: at(0.5, 0.5), red, yellow });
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
    p.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|ERR_FILE_NOT_FOUND|net::ERR/.test(m.text()) && errors.push(`${who} console: ${m.text().slice(0, 200)}`));
  };
  try {
    const desk = await browser.newContext({ viewport: { width: 1920, height: 1014 }, locale: 'en-GB' });
    await desk.addInitScript(() => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.lang', 'en');
      localStorage.removeItem('mygarage.waSide');
    });
    const pc = await desk.newPage();
    watch(pc, 'pc');
    await pc.goto(BASE + '#/');
    await pc.waitForTimeout(1200);
    await playServer(pc);
    await pc.goto(BASE + '#/settings');
    await pc.goto(BASE + '#/whatsapp');
    await pc.locator('[data-wa-chips]').waitFor({ timeout: 20000 });
    await pc.waitForTimeout(600);
    const { chat, ids } = await pc.evaluate(() => window.__wa);
    await pc.locator(`.wa-desk-list [data-wa-chat="${chat}"]`).click();
    await pc.locator('.wa-pic-open').first().waitFor({ timeout: 10000 });

    // #49 — the contact's panel: every tile shows something.
    await pc.locator('.wa-chat-head [data-wa-head]').click();
    await pc.locator('[data-wa-side-media] [data-wa-side-tile]').first().waitFor({ timeout: 10000 });
    const tile = (k) => `[data-wa-side-tile="${k}"]`;
    await pc.waitForFunction((sel) => !!document.querySelector(sel), `${tile(ids.p2)} img[data-full][data-shown]`, { timeout: 10000 }).catch(() => undefined);
    await pc.waitForFunction((sel) => !!document.querySelector(sel), `${tile(ids.v1)} video[data-full][data-shown]`, { timeout: 15000 }).catch(() => undefined);
    await pc.waitForFunction((sel) => !!document.querySelector(sel), `${tile(ids.p3)} [data-wa-side-gone]`, { timeout: 10000 }).catch(() => undefined);
    await pc.waitForTimeout(400);
    const tiles = await pc.evaluate((ids) => {
      const of = (k) => document.querySelector(`[data-wa-side-tile="${k}"]`);
      const pic = (k) => {
        const im = of(k)?.querySelector('img[data-full]');
        return im ? { shown: im.hasAttribute('data-shown'), w: im.naturalWidth, opacity: getComputedStyle(im).opacity } : null;
      };
      const v = of(ids.v1)?.querySelector('video[data-full]');
      return {
        p1: pic(ids.p1),
        p2: pic(ids.p2),
        v1: v ? { shown: v.hasAttribute('data-shown'), ready: v.readyState, w: v.videoWidth, play: !!of(ids.v1).querySelector('.wa-side-play') } : null,
        p3gone: !!of(ids.p3)?.querySelector('[data-wa-side-gone]'),
        empty: [...document.querySelectorAll('[data-wa-side-tile]')].filter((t) => !t.querySelector('img[data-full][data-shown], video[data-full][data-shown], [data-wa-side-gone], .wa-side-thumb')).length,
      };
    }, ids);
    check(tiles.p2?.shown && tiles.p2.w === 1280 && tiles.p2.opacity === '1', `#49 a photo without WhatsApp's preview — the photo itself: ${JSON.stringify(tiles.p2)}`);
    check(tiles.p1?.shown && tiles.p1.w === 960, `#49 a photo with its preview — the photo itself over it: ${JSON.stringify(tiles.p1)}`);
    check(tiles.v1?.shown && tiles.v1.ready >= 2 && tiles.v1.w === 320 && tiles.v1.play, `#49 a video — its first frame, ▶ on it: ${JSON.stringify(tiles.v1)}`);
    check(tiles.p3gone, '#49 a file WhatsApp no longer has — its mark');
    check(tiles.empty === 0, `#49 no empty squares: ${tiles.empty}`);
    // The video's frame is the video's own colour (green first).
    const frame = await pc.evaluate((k) => {
      const v = document.querySelector(`[data-wa-side-tile="${k}"] video`);
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const g = c.getContext('2d');
      g.drawImage(v, 0, 0, 8, 8);
      return Array.from(g.getImageData(4, 4, 1, 1).data.slice(0, 3));
    }, ids.v1);
    check(frame[1] > 120 && frame[0] < 120, `#49 the frame shown is the video's (green): ${frame}`);
    const side = await pc.locator('[data-wa-side]').boundingBox();
    await pc.screenshot({ path: `${OUT}/01-pc-media-tiles.png`, clip: side });
    // A tile still opens: the photo in the viewer.
    await pc.locator(tile(ids.p2)).click();
    await pc.locator('.viewer').waitFor();
    await pc.keyboard.press('Escape');
    await pc.locator('.viewer').waitFor({ state: 'detached' });
    // (Esc again — the panel closes.)
    await pc.keyboard.press('Escape');

    // #48 — a photo picked (a PNG: blue on the left, yellow on the right), «Crop», «Draw», then «Send».
    const png = await pc.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = '#2e6bd1';
      g.fillRect(0, 0, 600, 800);
      g.fillStyle = '#ffd60a';
      g.fillRect(600, 0, 600, 800);
      return c.toDataURL('image/png').split(',')[1];
    });
    await pc.locator('[data-wa-file]').first().setInputFiles({ name: 'screenshot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await pc.locator('[data-wa-files]').waitFor();
    await pc.locator('[data-wa-files-crop]').waitFor({ timeout: 5000 });
    check((await pc.locator('[data-wa-files-draw]').count()) === 1, '#48 «Crop» and «Draw» over a picked photo');
    await pc.screenshot({ path: `${OUT}/02-pc-files-sheet.png` });
    const before = await pc.locator('.wa-files-view img').getAttribute('src');

    await pc.locator('[data-wa-files-crop]').click();
    await pc.locator('[data-photo-draw][data-mode="crop"] [data-draw-crop]').waitFor({ timeout: 10000 });
    await pc.waitForTimeout(300);
    // Escape while cutting: back to drawing, the editor stays.
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(200);
    check((await pc.locator('[data-photo-draw][data-mode="draw"]').count()) === 1, '#48 Escape while cutting — back to drawing, the editor stays');
    await pc.locator('[data-draw-crop-open]').click();
    await pc.locator('[data-draw-crop]').waitFor();
    // The right edge pulled to the middle: the blue half kept.
    const pic = await pc.locator('.pd-pic').boundingBox();
    const eh = await pc.locator('[data-draw-crop] [data-h="e"]').boundingBox();
    await pc.mouse.move(eh.x + eh.width / 2, eh.y + eh.height / 2);
    await pc.mouse.down();
    // (The box's right edge — not the handle's middle — onto the photo's middle.)
    const box0 = await pc.locator('[data-draw-crop]').boundingBox();
    const edgeOff = box0.x + box0.width - (eh.x + eh.width / 2);
    await pc.mouse.move(pic.x + pic.width * 0.5 - edgeOff, eh.y + eh.height / 2, { steps: 8 });
    await pc.mouse.up();
    const cb = await pc.locator('[data-draw-crop]').boundingBox();
    check(Math.abs(cb.width - pic.width * 0.5) < pic.width * 0.03, `#48 the box pulled to half the photo: ${Math.round(cb.width)} of ${Math.round(pic.width)}`);
    await pc.screenshot({ path: `${OUT}/03-pc-cutting.png` });
    // A quarter turn to the left, then ✓.
    await pc.locator('[data-draw-rotate]').click();
    await pc.waitForTimeout(200);
    const turned = await pc.locator('.pd-pic').boundingBox();
    check(turned.height > turned.width, `#48 turned: the photo upright now (${Math.round(turned.width)}×${Math.round(turned.height)})`);
    await pc.locator('[data-draw-crop-done]').click();
    await pc.locator('[data-photo-draw][data-mode="draw"]').waitFor();
    // (The box tool sits where ✓ was: a click there within 0.35 s is the same tap — ui/tapGuard.)
    await pc.waitForTimeout(450);
    const kept = await pc.locator('.pd-pic').boundingBox();
    check(Math.abs(kept.width / kept.height - 800 / 600) < 0.03, `#48 the part kept shown alone (800 × 600 turned): ${Math.round(kept.width)}×${Math.round(kept.height)}`);
    // A red box round the middle.
    const P = (fx, fy) => ({ x: kept.x + kept.width * fx, y: kept.y + kept.height * fy });
    await pc.locator('[data-draw-tool="rect"]').click();
    let a = P(0.3, 0.3);
    let b = P(0.7, 0.7);
    await pc.mouse.move(a.x, a.y);
    await pc.mouse.down();
    await pc.mouse.move(b.x, b.y, { steps: 6 });
    await pc.mouse.up();
    // A circle, taken back by Ctrl+Z.
    await pc.locator('[data-draw-tool="oval"]').click();
    a = P(0.1, 0.1);
    b = P(0.25, 0.25);
    await pc.mouse.move(a.x, a.y);
    await pc.mouse.down();
    await pc.mouse.move(b.x, b.y, { steps: 4 });
    await pc.mouse.up();
    await pc.keyboard.press('Control+z');
    // Words: a click, typed, Enter.
    await pc.locator('[data-draw-tool="text"]').click();
    await pc.locator('[data-draw-color="white"]').click();
    await pc.mouse.click(P(0.5, 0.85).x, P(0.5, 0.85).y);
    const field = pc.locator('[data-draw-text-in]');
    await field.waitFor({ timeout: 5000 });
    check(await field.evaluate((el) => document.activeElement === el), '#48 words: the field takes the keys at once');
    await pc.keyboard.type('LEFT DOOR');
    await pc.keyboard.press('Enter');
    await field.waitFor({ state: 'detached' });
    const painted = await pc.locator('[data-draw-canvas]').evaluate((el) => {
      const d = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
      let white = 0;
      let red = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        if (d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230) white++;
        if (d[i] > 200 && d[i + 1] < 100) red++;
      }
      return { white, red };
    });
    check(painted.white > 80 && painted.red > 200, `#48 a red box and white words on the photo: ${JSON.stringify(painted)}`);
    await pc.screenshot({ path: `${OUT}/04-pc-drawn.png` });
    await pc.locator('[data-draw-done]').click();
    await pc.locator('[data-photo-draw]').waitFor({ state: 'detached' });
    const after = await pc.locator('.wa-files-view img').getAttribute('src');
    check(after !== before && (await pc.locator('[data-wa-files]').count()) > 0, '#48 «Done» — the changed photo in the picked one’s place, the sheet still open');
    check((await pc.evaluate(() => window.__wa.sent.length)) === 0, '#48 … nothing sent yet');
    await pc.waitForTimeout(300);
    await pc.screenshot({ path: `${OUT}/05-pc-files-changed.png` });
    await pc.locator('[data-wa-files] textarea').fill('The left door');
    await pc.locator('[data-wa-files-send]').click();
    await pc.waitForFunction(() => window.__wa.sent.length > 0, null, { timeout: 10000 });
    const sent = await pc.evaluate(() => window.__wa.sent[0]);
    check(Math.abs(sent.w - 800) <= 2 && Math.abs(sent.h - 600) <= 2, `#48 sent cut and turned: ${sent.w}×${sent.h}`);
    check(sent.type === 'image/png' && /^screenshot\.png$/.test(sent.name), `#48 a PNG stays a PNG, its name kept: ${sent.type} ${sent.name}`);
    check(sent.yellow === 0 && sent.corner[2] > 180 && sent.corner[0] < 90, `#48 only the blue half went: ${JSON.stringify({ yellow: sent.yellow, corner: sent.corner })}`);
    check(sent.edge[0] > 190 && sent.edge[1] < 110 && sent.middle[2] > 180 && sent.middle[0] < 90, `#48 a box, not a line: red on its edge, the photo in its middle: ${JSON.stringify({ edge: sent.edge, middle: sent.middle })}`);
    check(sent.red > 50 && sent.caption === 'The left door', `#48 the box drawn into it, the caption with it: ${JSON.stringify({ red: sent.red, caption: sent.caption })}`);

    // «Draw» straight away, then × — nothing changes.
    await pc.locator('[data-wa-file]').first().setInputFiles({ name: 'other.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await pc.locator('[data-wa-files-draw]').waitFor();
    const src0 = await pc.locator('.wa-files-view img').getAttribute('src');
    await pc.locator('[data-wa-files-draw]').click();
    await pc.locator('[data-photo-draw][data-mode="draw"] [data-draw-canvas]').waitFor();
    await pc.waitForTimeout(200);
    await pc.keyboard.press('Escape');
    await pc.locator('[data-photo-draw]').waitFor({ state: 'detached' });
    check((await pc.locator('[data-wa-files]').count()) > 0 && (await pc.locator('.wa-files-view img').getAttribute('src')) === src0, '#48 Escape in the editor — the sheet stays, the photo as it was');
    await pc.locator('[data-wa-files-drop]').click();
    await desk.close();

    // The phone: the chat photo's editor — drawing and cutting, all within the screen.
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
    const pchat = await ph.evaluate(() => window.__wa.chat);
    await ph.goto(BASE + `#/whatsapp/chat/${encodeURIComponent(pchat)}`);
    await ph.locator('.screen[data-role="top"] .wa-pic-open').first().waitFor({ timeout: 20000 });
    await ph.waitForTimeout(500);
    await ph.locator('.screen[data-role="top"] .wa-pic-open').first().click();
    await ph.locator('[data-photo-draw-open]').click();
    await ph.locator('[data-draw-canvas]').waitFor({ timeout: 10000 });
    await ph.waitForTimeout(400);
    const fit = async () =>
      ph.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('[data-photo-draw] button, [data-photo-draw] input, [data-draw-canvas]')) {
          const r = el.getBoundingClientRect();
          if (r.width && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1)) out.push(el.getAttribute('aria-label') || el.className || el.tagName);
        }
        const pic = document.querySelector('.pd-pic')?.getBoundingClientRect();
        return { out, scrollW: document.documentElement.scrollWidth, picH: Math.round(pic?.height ?? 0) };
      });
    const drawFit = await fit();
    check(drawFit.out.length === 0 && drawFit.scrollW <= 390 && drawFit.picH > 380, `phone: the editor within the screen, the photo large: ${JSON.stringify(drawFit)}`);
    await ph.screenshot({ path: `${OUT}/06-phone-editor.png` });
    await ph.locator('[data-draw-crop-open]').tap();
    await ph.locator('[data-draw-crop]').waitFor();
    await ph.waitForTimeout(300);
    const cropFit = await fit();
    check(cropFit.out.length === 0 && cropFit.scrollW <= 390, `phone: cutting within the screen: ${JSON.stringify(cropFit)}`);
    await ph.screenshot({ path: `${OUT}/07-phone-cutting.png` });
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
