const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.46 — the customer's page of their car, and a round video («кружочек») in a job's «История». Everything made up:
 * 1. The app, a phone 390×844 with a fake camera: the circle's button beside the camera — held 2.5 s and let go: a round note;
 *    a short touch — it records on, ➤ sends it; × — nothing. The notes show them round.
 * 2. «…» → «Страница авто»: the link made, its page left on the (played) server — no cost, no supplier, no voice, the circle in
 *    it; a tap on a photo takes it off the page; «Отправить клиенту» — the message with the link.
 * 3. The page itself (car.html) against a played garage server: the head (photo, name, plate, facts, «Здравствуйте»), the visit
 *    now with its steps, the gallery, the car in 3D with its points (a point — its photos full size), the history (lines with
 *    their photos), the assistant (a question — its answer), the garage's WhatsApp; never «AED»; light, dark, a PC; a link
 *    turned off — only that, and the garage.
 * v1.46.1 (the owner: «ссылка слишком длинная… удалит последние строки — попадёт в приложение… кружочки адаптированы плохо и
 * загружаются долго… сделай качественнее и интерактивнее»): the link — the pages' own site, `#<code><id>` (< 60 letters); a
 * circle keeps its first frame as its picture; the page: the round videos in a row and their player (plays, swiped to the
 * next, closed), the gallery's choice, the history's cards that open, the 3D car's sides and whole screen, the assistant in a
 * sheet from the bar at the bottom, a newer page shown by itself, a link cut short — «not complete».
 * v1.46.2 (the owner: «более интерактивным и живым… чтобы клиент ощущал, что тут работают профессионалы»): the garage's logo and
 * «Directions» on top; «online» and the steps of the visit now, who works on it, what happened minute by minute, a word to the
 * garage written already; the visit before — checked before handover (v1.46.4: no warranty — even a page left before it
 * still carrying one shows none); the mileage by visit;
 * the services coming; the rating of the last visit (sent — «thank you», Google offered).
 * v1.59 (the owner: «слева видео кружочки, а справа заголовок работы… быстро снимал, а заголовки потом добавлял… из веб убрать
 * галерею и 3D-модель»): under each circle in the notes «＋ Заголовок»; its sheet — a line of the job tapped, then the next circle
 * without a title at once, words typed, Enter — done; on the page the circles are a list (the circle left, its title right, a
 * visit a group, the newest open), the player says the title; no gallery, no car in 3D — the check-in's points a list in the visit.
 * Screenshots — test-results/v146/.
 *
 * Usage: a fresh dev server, then: BASE_URL=http://127.0.0.1:5296/ node e2e/v146.cjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v146');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel, args } : { args });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

const errors = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAIL'} ${what}`);
  if (!ok) errors.push(what);
};
/** A tap where a finger would be: the element in the middle of the screen (the page's bars stay on top of its edges). */
const tap = async (loc) => {
  await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  try {
    await loc.click({ timeout: 8000 });
  } catch (e) {
    const info = await loc.evaluate((el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const wide = [...document.querySelectorAll('body *')].filter((x) => { const b = x.getBoundingClientRect(); return b.right > innerWidth + 1 && !x.closest('.cp-hero-track, .cp-nav, .cp-circles, .cp-views, .cp-strip, .cp-chips'); }).slice(0, 6).map((x) => x.className + ':' + Math.round(x.getBoundingClientRect().right)); return { y: r.y, sx: scrollX, sw: document.documentElement.scrollWidth, iw: innerWidth, vv: visualViewport && visualViewport.scale, wide, at: at && (at.className || at.tagName) }; });
    await loc.page().screenshot({ path: OUT + '/debug-tap.png' });
    throw new Error('tap: ' + JSON.stringify(info));
  }
};
const watch = (page, tag) => {
  page.on('pageerror', (e) => errors.push(`${tag} page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|WebSocket|net::ERR/.test(m.text()) && errors.push(`${tag} console: ${m.text()}`));
};

(async () => {
  const browser = await launch();
  let circleBytes;
  let leftPage;
  try {
    /* ---------- 1–2. The app ---------- */
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, permissions: ['camera', 'microphone'] });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    watch(page, 'app');
    const settle = (ms) => page.waitForTimeout(ms);
    const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await settle(1500);
    const job = await page.evaluate(async () => {
      const { checkIn } = await import('/src/services/orders.ts');
      const { addItem, updateItem } = await import('/src/services/estimate.ts');
      const { updateVehicle } = await import('/src/services/customers.ts');
      const { addNote } = await import('/src/services/notes.ts');
      const { db, uid } = await import('/src/db/db.ts');
      const o = await checkIn({ plate: { emirate: 'DXB', code: 'C', number: String(40000 + Math.floor(Math.random() * 50000)) }, make: 'Toyota', model: 'Camry', name: 'Made Up Owner', phone: '', docLanguage: 'en', complaint: 'Noise from the front brakes', arrivedNow: true });
      await updateVehicle(o.vehicleId, { year: 2021, color: 'White', vin: 'JTNB11HK0J1234567' });
      const sup = uid();
      await db.suppliers.put({ id: sup, name: 'SECRET PARTS SUPPLIER', phone: '+971501112233', createdAt: new Date().toISOString() });
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 45000, costPriceFils: 30001, supplierId: sup, partNumber: '04465-33471', detail: 'ORIGINAL' });
      await db.items.update(pads.id, { approvalState: 'approved' });
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 });
      await addNote(o.id, { text: 'Pads worn to 2 mm, supplier gave 300 AED' });
      return { id: o.id, vehicleId: o.vehicleId };
    });
    // AI and the pages' server, played.
    await page.evaluate(() => {
      window.__pages = [];
      return Promise.all([import('/src/services/ai.ts'), import('/src/services/clientPage.ts')]).then(([ai, cp]) => {
        ai.setAiTransport(async (p, body) => {
          if (p !== 'story') throw new Error('no ai');
          return { summary: 'We replaced the worn front brake pads and checked the wheels.', lines: [{ n: 1, text: 'New pads, so the car stops safely.' }], media: (body.visit.notes ?? []).filter((n) => n.kind !== 'text').map((n) => ({ n: n.n, line: 1, caption: 'The pads before and after' })) };
        });
        cp.setPagesTransport({ info: async () => ({ g: 'TESTSECRETabcdefghijkl', c: 'Gr4ge7' }), page: async (id, pg, media) => window.__pages.push({ id, pg, media }), off: async () => undefined });
      });
    });
    await page.goto(BASE + `#/orders/${job.id}?tab=notes`);
    await top('[data-note-circle]').first().waitFor({ timeout: 30000 });
    await settle(800);
    const circles = () => page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).filter((n) => n.round).length, job.id);

    // Held 2.5 s, let go — sent.
    const btn = top('[data-note-circle]').first();
    const box = await btn.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 15000 });
    await settle(1200);
    // v1.59.1: held and slid up — closer, to the closest (the camera here has no zoom of its own: the picture's middle, 3×).
    const zoomAt = async () => Number(await page.locator('.circle-layer').getAttribute('data-zoom'));
    check((await page.locator('[data-circle-zoom]').innerText()).trim() === '1×', 'the circle opens at «1×»');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20 - 0.4 * 844 - 30, { steps: 10 });
    await settle(400);
    check((await zoomAt()) === 3 && (await page.locator('[data-circle-zoom]').innerText()).trim() === '3×', `held, slid up — the closest (${await zoomAt()})`);
    await settle(900);
    await page.screenshot({ path: `${OUT}/app-01-circle-recording.png` });
    await page.mouse.up();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await page.waitForFunction(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).some((n) => n.round), job.id, { timeout: 20000 }).catch(() => undefined);
    check((await circles()) === 1, 'a held circle, let go — one round note');

    // A short touch — it records on; ➤ sends.
    await btn.click();
    await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 15000 });
    await settle(600);
    // The zoom: «1×» tapped — 2×, 3×, 1× again; a finger slid on the circle; two fingers; the wheel.
    check((await zoomAt()) === 1, 'a new circle — 1× again');
    const near = async (want, what) => {
      await settle(450);
      const z = await zoomAt();
      check(Math.abs(z - want) < 0.06, `${what} (${z})`);
    };
    await page.locator('[data-circle-zoom]').click();
    await near(2, '«1×» tapped — 2×');
    await page.locator('[data-circle-zoom]').click();
    await near(3, 'again — 3×');
    await page.locator('[data-circle-zoom]').click();
    await near(1, 'again — 1×');
    const fb = await page.locator('.circle-frame').boundingBox();
    const cx = fb.x + fb.width / 2;
    const cy = fb.y + fb.height / 2;
    await page.mouse.move(cx, cy + 60);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 100, { steps: 8 });
    await page.mouse.up();
    await near(2, 'a finger slid up on the circle 160 px — twice as close');
    await page.mouse.move(cx, cy - 60);
    await page.mouse.down();
    await page.mouse.move(cx, cy + 100, { steps: 8 });
    await page.mouse.up();
    await near(1, 'slid down — back');
    const cdp = await ctx.newCDPSession(page);
    const pinch = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
    await pinch('touchStart', 40);
    for (const d of [48, 56, 64, 72, 80]) await pinch('touchMove', d);
    await pinch('touchEnd', 0);
    await near(2, 'two fingers apart twice — twice as close');
    await page.screenshot({ path: `${OUT}/app-01b-circle-zoomed.png` });
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, 900);
    await near(1, 'the wheel back — 1×');
    await settle(400);
    await page.locator('[data-circle-send]').click();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await settle(1200);
    check((await circles()) === 2, 'a short touch records on, ➤ sends it');

    // × — nothing kept. And a camera with a zoom of its own (the iPhone's — played here): asked of the camera, not the picture's middle.
    await page.evaluate(() => {
      const P = MediaStreamTrack.prototype;
      window.__zooms = [];
      window.__was = [P.getCapabilities, P.getSettings, P.applyConstraints];
      const [caps, sets, apply] = window.__was;
      P.getCapabilities = function () {
        const c = caps.call(this);
        return this.kind === 'video' ? { ...c, zoom: { min: 1, max: 10, step: 0.1 } } : c;
      };
      P.getSettings = function () {
        const s = sets.call(this);
        return this.kind === 'video' ? { ...s, zoom: window.__hw ?? 1 } : s;
      };
      P.applyConstraints = function (c) {
        const z = c && c.advanced && c.advanced[0] && c.advanced[0].zoom;
        if (this.kind === 'video' && z) {
          window.__zooms.push(z);
          window.__hw = z;
          return new Promise((ok) => setTimeout(ok, 30));
        }
        return apply.call(this, c);
      };
    });
    await btn.click();
    await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 15000 });
    await settle(600);
    await page.locator('[data-circle-zoom]').click();
    await near(2, 'a camera with its own zoom — 2×');
    const zoomsAsked = await page.evaluate(() => window.__zooms);
    check(zoomsAsked.length > 0 && Math.abs(zoomsAsked[zoomsAsked.length - 1] - 2) < 0.01, `its own zoom asked of the camera, the last 2 (${zoomsAsked.length} asks)`);
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -2400);
    await near(8, 'the wheel on — to its 8×');
    await page.evaluate(() => {
      const P = MediaStreamTrack.prototype;
      [P.getCapabilities, P.getSettings, P.applyConstraints] = window.__was;
    });
    await page.locator('.circle-layer button[aria-label="Отмена"]').click();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await settle(800);
    check((await circles()) === 2, '× — nothing kept');
    await top('.note-circle').first().waitFor({ timeout: 15000 });
    const shape = await top('.note-circle').first().evaluate((e) => ({ w: e.offsetWidth, h: e.offsetHeight, r: getComputedStyle(e).borderRadius }));
    check(shape.w === shape.h && shape.r === '50%', `the notes show it round (${JSON.stringify(shape)})`);
    await page.screenshot({ path: `${OUT}/app-02-notes-circles.png` });
    // v1.59: titled later — «＋ Заголовок» under each; a line tapped, the next one at once; words typed, Enter — done.
    check((await top('[data-circle-title][data-empty]').count()) === 2, 'under each new circle — «＋ Заголовок»');
    await top('[data-circle-title][data-empty]').first().click();
    const sheet = page.locator('[data-circle-title-sheet]');
    await sheet.waitFor({ timeout: 15000 });
    await settle(700);
    const firstId = await sheet.getAttribute('data-circle-title-sheet');
    await page.screenshot({ path: `${OUT}/app-02b-circle-title.png` });
    await page.locator('[data-title-line]', { hasText: 'FRONT BRAKE PADS' }).first().click();
    await page.waitForFunction((f) => { const e = document.querySelector('[data-circle-title-sheet]'); return e && e.getAttribute('data-circle-title-sheet') !== f; }, firstId, { timeout: 10000 }).catch(() => undefined);
    check((await sheet.getAttribute('data-circle-title-sheet')) !== firstId, 'a line tapped — the next circle without a title at once');
    await page.locator('[data-circle-title-input]').fill('Old pads, worn to the metal');
    await page.locator('[data-circle-title-input]').press('Enter');
    await sheet.waitFor({ state: 'detached', timeout: 10000 }).catch(() => undefined);
    await settle(900);
    const titled = await page.evaluate(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).filter((n) => n.round).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((n) => [n.title, n.titleLine ?? '']), job.id);
    check(titled.length === 2 && titled[0][0] === 'FRONT BRAKE PADS' && !!titled[0][1] && titled[1][0] === 'Old pads, worn to the metal' && !titled[1][1], `each titled — a line, words (${JSON.stringify(titled)})`);
    check((await top('[data-circle-title][data-empty]').count()) === 0 && /FRONT BRAKE PADS/.test(await top('.note-circle-title').first().innerText()), 'the notes say the titles under the circles');
    await page.screenshot({ path: `${OUT}/app-02c-notes-titled.png` });
    const vid = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const n = (await db.notes.where('orderId').equals(id).toArray()).find((x) => x.round);
      const m = await db.media.get(n.mediaId);
      const b = (await db.mediaBlobs.get(n.mediaId)).blob;
      const bytes = new Uint8Array(await b.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const t = (await db.mediaBlobs.get(n.mediaId)).thumb;
      const tb = t ? new Uint8Array(await t.arrayBuffer()) : new Uint8Array();
      let ts = '';
      for (let i = 0; i < tb.length; i += 0x8000) ts += String.fromCharCode(...tb.subarray(i, i + 0x8000));
      return { mime: m.mime, size: b.size, b64: btoa(s), seconds: n.seconds, poster: !!m.poster, thumb: btoa(ts) };
    }, job.id);
    check(vid.size > 5000 && /^video\//.test(vid.mime) && vid.seconds >= 2, `the circle is a video (${vid.mime}, ${vid.size} B, ${vid.seconds} s)`);
    check(vid.poster && vid.thumb.length > 1000, 'the circle keeps its first frame as its picture');
    circleBytes = { mime: vid.mime.split(';')[0], data: Buffer.from(vid.b64, 'base64'), thumb: Buffer.from(vid.thumb, 'base64') };

    // «…» → «Страница авто».
    await page.goto(BASE + `#/orders/${job.id}`);
    await top('[data-add-line]').first().waitFor({ timeout: 30000 });
    await settle(800);
    await top('button[aria-label="Ещё"]').first().click();
    await page.getByRole('dialog').locator('.action-tile', { hasText: 'Страница авто' }).first().click();
    await page.locator('.cp-sheet').waitFor({ timeout: 20000 });
    await page.locator('.cp-grid .cp-thumb').first().waitFor({ timeout: 20000 });
    await settle(1500);
    await page.screenshot({ path: `${OUT}/app-03-car-page-sheet.png` });
    await page.waitForFunction(() => window.__pages.length > 0, null, { timeout: 20000 });
    const first = await page.evaluate(() => window.__pages[window.__pages.length - 1]);
    const json = JSON.stringify(first.pg);
    for (const secret of ['30001', 'SECRET PARTS', '04465', '+971501112233', '300 AED', 'Pads worn']) check(!json.includes(secret), `the page holds no «${secret}»`);
    check(first.pg.visits[0].lines.map((l) => l.name).join(',') === 'FRONT BRAKE PADS', `the agreed line only (${first.pg.visits[0].lines.map((l) => l.name)})`);
    check(first.pg.media.filter((m) => m.round).length === 2 && first.media.length === first.pg.media.length, `both circles on the page, files listed (${first.media.length})`);
    const pageTitles = first.pg.media.filter((m) => m.round).map((m) => m.title).sort();
    check(JSON.stringify(pageTitles) === JSON.stringify(['FRONT BRAKE PADS', 'Old pads, worn to the metal']), `the circles’ titles on the page (${JSON.stringify(pageTitles)})`);
    // The AI's words come a moment later, the page again with them.
    await page.waitForFunction(() => window.__pages.some((p) => p.pg.visits[0]?.summary), null, { timeout: 20000 }).catch(() => undefined);
    leftPage = await page.evaluate(() => [...window.__pages].reverse().find((p) => p.pg.visits[0]?.summary) ?? window.__pages[window.__pages.length - 1]);
    check(!!leftPage.pg.visits[0].summary && leftPage.pg.visits[0].lines[0].text === 'New pads, so the car stops safely.', 'the AI’s words on the page');
    // A photo taken off the page.
    const before = (await page.evaluate(() => window.__pages[window.__pages.length - 1])).media.length;
    await page.locator('.cp-grid .cp-thumb').first().click();
    await page.locator('.cp-grid .cp-thumb[data-hidden]').first().waitFor({ timeout: 10000 });
    await settle(600);
    const after = (await page.evaluate(() => window.__pages[window.__pages.length - 1])).media.length;
    check(after === before - 1, `a tap takes one off the page (${before} → ${after})`);
    await page.locator('.cp-grid .cp-thumb[data-hidden]').first().click();
    await settle(800);
    // «Отправить клиенту»: the message with the link.
    await page.locator('[data-cp-send]').click();
    await settle(1200);
    const text = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('textarea')].map((t) => t.value).join(' '));
    check(/car\.html#Gr4ge7[2-9a-zA-Z]{10}\b/.test(text), 'the message carries the short link');
    const prod = await page.evaluate(async () => (await import('/src/services/clientPage.ts')).pageAddress('Gr4ge7', 'k7Qm2Xa9rT', new URL('https://neyron357-boop.github.io/MyGarage-/')));
    check(prod === 'https://neyron357-boop.github.io/#Gr4ge7k7Qm2Xa9rT' && prod.length < 60, `the link on the public site — the pages' own, short (${prod}, ${prod.length})`);
    await page.screenshot({ path: `${OUT}/app-04-send.png` });
    await ctx.close();

    /* ---------- 3. The page itself ---------- */
    const ID = 'k7Qm2Xa9rT';
    const OFF = 'Offk7Qm2Xa';
    const page0 = leftPage.pg;
    // The test page: the app's page, a second visit from before with a point and photos, so every part shows.
    const photo = fs.readFileSync(path.join(__dirname, '..', 'public', 'cars', 'toyota-camry.jpg'));
    const photo2 = fs.readFileSync(path.join(__dirname, '..', 'public', 'cars', 'toyota-land-cruiser.jpg'));
    const media = new Map(page0.media.map((m) => [m.id, m.kind === 'video' ? { type: circleBytes.mime, data: circleBytes.data, thumb: circleBytes.thumb } : { type: 'image/jpeg', data: photo }]));
    const thumbsAsked = new Set();
    const oldVisit = {
      id: 'old',
      number: 351,
      at: '2026-09-14T06:00:00Z',
      until: '2026-09-15T12:00:00Z',
      km: 71250,
      state: 'done',
      complaint: 'Oil service',
      summary: 'A full oil service: new engine oil and filters.',
      lines: [
        { n: 1, name: 'ENGINE OIL 5W-30', detail: 'GENUINE', kind: 'part', state: 'done', qty: 4, text: 'Fresh oil keeps the engine running smoothly.', media: ['p-oil-1', 'p-oil-2', 'p-oil-3'] },
        { n: 2, name: 'OIL FILTER', kind: 'part', state: 'done', media: [] },
      ],
      media: ['p-front'],
      marks: [
        { id: 'mk1', n: 1, view: 'front', x: 0.32, y: 0.62, type: 'scratch', part: 'bumperFront', partWords: 'Front bumper', typeWords: 'Scratch', media: ['p-mark'] },
        { id: 'mk2', n: 2, view: 'left', x: 0.45, y: 0.5, type: 'dent', partWords: 'Front left door', typeWords: 'Dent', media: [] },
      ],
    };
    for (const [id, data] of [['p-oil-1', photo], ['p-oil-2', photo2], ['p-oil-3', photo], ['p-front', photo2], ['p-mark', photo]]) media.set(id, { type: 'image/jpeg', data });
    const extra = ['p-oil-1', 'p-oil-2', 'p-oil-3', 'p-front', 'p-mark'].map((id, k) => ({ id, kind: 'photo', at: `2026-09-14T0${k}:00:00Z`, visit: 'old', ...(id === 'p-mark' ? { caption: 'A scratch on the bumper' } : {}) }));
    // v1.59: a circle of the visit before (its own group, folded).
    extra.push({ id: 'c-old', kind: 'video', round: true, poster: true, secs: 9, at: '2026-09-14T08:00:00Z', visit: 'old', title: 'ENGINE OIL 5W-30' });
    media.set('c-old', { type: circleBytes.mime, data: circleBytes.data, thumb: circleBytes.thumb });
    const soon = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
    oldVisit.events = [
      { at: '2026-09-14T06:00:00Z', kind: 'in' },
      { at: '2026-09-14T06:10:00Z', kind: 'photos', n: 8 },
      { at: '2026-09-14T09:00:00Z', kind: 'work' },
      { at: '2026-09-14T11:00:00Z', kind: 'done', name: 'ENGINE OIL 5W-30' },
      { at: '2026-09-15T10:00:00Z', kind: 'qc' },
      { at: '2026-09-15T12:00:00Z', kind: 'out' },
    ];
    oldVisit.checks = ['Test drive · 5 km', 'No leaks', 'Washed'];
    // A page left on the server before v1.46.4 still carries the warranty: the page shows none of it.
    oldVisit.warranty = { until: soon(120), km: 81250 };
    oldVisit.team = [{ name: 'Rashid', role: 'Mechanic' }];
    page0.visits[0].team = [{ name: 'Ali', role: 'Auto electrician' }]; page0.visits[0].km = page0.visits[0].km ?? 84500;
    const thePage = { ...page0, garage: { ...page0.garage, nameAr: 'كراج الاختبار', maps: 'https://maps.google.com/?q=made+up+garage' }, next: [{ name: 'Engine oil & filter', at: soon(70), state: 'ok', lastAt: '2026-09-14T06:00:00Z' }, { name: 'Brake fluid', at: soon(4), state: 'soon' }], car: { ...page0.car, km: page0.car.km ?? 84500, cover: page0.car.cover ?? 'p-front' }, media: [...page0.media, ...extra], visits: [...page0.visits, oldVisit] };
    const asked = [];
    const rates = [];
    const RATE = 'Rate7Qm2Xa';
    const ratedPage = { ...thePage, visits: [{ ...oldVisit, until: soon(-5), warranty: { until: soon(175), km: 81250 } }] };
    const garage = http.createServer((req, res) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      const parts = req.url.split('?')[0].split('/').filter(Boolean);
      if (parts[2] === RATE && parts.length === 3) return res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(ratedPage));
      if (parts[2] === RATE && parts[3] === 'rate') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => (rates.push(JSON.parse(body)), res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end('{"ok":true}')));
        return;
      }
      if (parts[2] === OFF) return res.writeHead(410, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, off: true, garage: { name: 'MADE UP GARAGE', phone: '+97140000000' } }));
      if (parts[2] !== ID && parts[2] !== RATE) return res.writeHead(404, cors).end('{}');
      if (parts.length === 3) return res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(thePage));
      if (parts[3] === 'f') {
        const f = media.get(decodeURIComponent(parts[4]));
        if (!f) return res.writeHead(404, cors).end();
        if (parts[5] === 'thumb' && f.thumb) {
          thumbsAsked.add(parts[4]);
          return res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Content-Length': f.thumb.length }).end(f.thumb);
        }
        return res.writeHead(200, { ...cors, 'Content-Type': f.type, 'Content-Length': f.data.length }).end(f.data);
      }
      if (parts[3] === 'ask') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          asked.push(JSON.parse(body));
          res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, a: 'On your last visit we replaced the front brake pads. Your car is in work now.' }));
        });
        return;
      }
      res.writeHead(404, cors).end();
    });
    await new Promise((r) => garage.listen(0, '127.0.0.1', r));
    const server = `http://127.0.0.1:${garage.address().port}`;
    const url = (id) => `${BASE}car.html?server=${encodeURIComponent(server)}#Gr4ge7${id}`;

    for (const scheme of ['light', 'dark']) {
      const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-GB', hasTouch: true, isMobile: true, colorScheme: scheme });
      const p = await c2.newPage();
      watch(p, `page-${scheme}`);
      await p.goto(url(ID));
      await p.locator('.cp-head h1').waitFor({ timeout: 30000 });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${OUT}/page-${scheme}-01-top.png` });
      const width = await p.evaluate(() => ({ iw: innerWidth, wide: [...document.querySelectorAll('body *')].filter((x) => x.getBoundingClientRect().right > 391 && !x.closest('.cp-hero-track, .cp-nav, .cp-strip, .cp-chips')).slice(0, 5).map((x) => x.className + ':' + Math.round(x.getBoundingClientRect().right)) }));
      check(width.iw === 390 && !width.wide.length, `nothing wider than the phone (${JSON.stringify(width)})`);
      if (scheme === 'light') {
        const body = await p.locator('body').innerText();
        check(!/AED|SECRET|30001|04465/.test(body), 'the page says no money and no supplier');
        check(/Toyota Camry/.test(await p.locator('.cp-head h1').innerText()), 'the car’s name on top');
        check((await p.locator('.cp-hero-slide').count()) >= 2 && (await p.locator('.cp-hero-dots i').count()) >= 2, 'the head — the car’s photos swiped, dots under');
        check((await p.locator('.cp-steps li').count()) === 5, 'the visit now — its five steps');
        check((await p.locator('.cp-brand .cp-logo').count()) === 1 && (await p.locator('.cp-brand a[href^="https://maps.google.com"]').count()) === 1 && /كراج/.test(await p.locator('.cp-brand').innerText()), 'the garage on top: its logo, its name in Arabic too, the way to it');
        await p.locator('#now').evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await p.waitForTimeout(1600);
        check(/live|онлайн/i.test(await p.locator('#now .cp-live').innerText()), 'online — «live · just now»');
        check((await p.locator('#now .cp-events li').count()) >= 2, `what happened, minute by minute (${await p.locator('#now .cp-events li').count()})`);
        check(/Ali/.test(await p.locator('#now .cp-team').innerText()), 'who works on the car');
        check((await p.locator('#now .cp-quick a[href*="wa.me"][href*="text="]').count()) === 2, 'a word to the garage, written already');
        check((await p.locator('#now .cp-steps[data-in]').count()) === 1, 'the steps fill up as they come into sight');
        await p.screenshot({ path: `${OUT}/page-light-01b-now.png` });
        check((await p.locator('.cp-km-chart circle').count()) === 2, 'the mileage by visit');
        check((await p.locator('#next .cp-next li').count()) === 2 && (await p.locator('#next a[href*="wa.me"]').count()) === 1, 'the services coming, and booking one');
        check((await p.locator('.cp-bar a[href^="https://wa.me/"]').count()) === 1 && (await p.locator('.cp-bar a[href^="tel:"]').count()) === 1 && (await p.locator('.cp-bar-ask').count()) === 1, 'always at the bottom: WhatsApp, a call, a question');
        // v1.59: the round videos — a list: the circle on the left, its title on the right; a visit a group, the newest open.
        check((await p.locator('#now .cp-circle, #now .cp-reel').count()) === 0 && (await p.locator('#circles .cp-reel-group').count()) === 2 && (await p.locator('#circles .cp-reel-group[data-open]').count()) === 1, 'the round videos — their own list, a visit a group, the newest open');
        const reels = p.locator('#circles .cp-reel-group[data-open] .cp-reel');
        check((await reels.count()) === 2, 'the visit now — its two circles');
        const words = await p.locator('#circles .cp-reel-group[data-open] .cp-reel-text b').allInnerTexts();
        check(words.includes('FRONT BRAKE PADS') && words.includes('Old pads, worn to the metal'), `each with its title on the right (${JSON.stringify(words)})`);
        const row = await reels.first().evaluate((e) => { const c = e.querySelector('.cp-circle-face').getBoundingClientRect(); const t = e.querySelector('.cp-reel-text').getBoundingClientRect(); return { left: c.right <= t.left, w: Math.round(c.width) }; });
        check(row.left && row.w >= 70, `the circle on the left of its words (${JSON.stringify(row)})`);
        await p.locator('#circles').evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await p.waitForTimeout(900);
        check(thumbsAsked.size >= 2, `their first frames, not their files (${thumbsAsked.size})`);
        await p.screenshot({ path: `${OUT}/page-light-02a-circles.png` });
        await tap(p.locator('#circles .cp-reel-head').nth(1));
        await p.waitForTimeout(500);
        check((await p.locator('#circles .cp-reel-group[data-open]').count()) === 2 && /ENGINE OIL/.test(await p.locator('#circles .cp-reel-group').nth(1).innerText()), 'the visit before — opened by a tap');
        await p.locator('#circles').screenshot({ path: `${OUT}/page-light-02b-circles-groups.png` });
        await reels.first().click();
        await p.locator('.rp').waitFor();
        await p.waitForFunction(() => document.querySelector('.rp')?.getAttribute('data-state') === 'playing', null, { timeout: 15000 }).catch(() => undefined);
        check((await p.locator('.rp').getAttribute('data-state')) === 'playing', 'the player plays at once');
        check(/FRONT BRAKE PADS|Old pads/.test(await p.locator('.rp-caption').innerText()), 'the player says the title under the circle');
        await p.waitForTimeout(900);
        await p.screenshot({ path: `${OUT}/page-light-02-circle-player.png` });
        const box = await p.locator('.rp-stage').boundingBox();
        await p.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
        await p.mouse.down();
        await p.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 6 });
        await p.mouse.up();
        await p.waitForTimeout(500);
        check((await p.locator('.rp-dots i').nth(1).getAttribute('data-on')) === '', 'swiped — the next circle');
        await p.locator('.rp').click({ position: { x: 20, y: 400 } }).catch(() => undefined);
        await p.goBack();
        await p.locator('.rp').waitFor({ state: 'detached' });
        check((await p.locator('#circles .cp-reel-group[data-open] .cp-reel[data-seen]').count()) >= 2, 'watched — the rings quiet');
        // v1.59: no gallery, no car in 3D.
        check((await p.locator('#photos, #car3d, .cp-grid, .car3d').count()) === 0 && (await p.locator('.cp-nav a[data-to="photos"], .cp-nav a[data-to="car3d"]').count()) === 0, 'no gallery, no car in 3D — and no links to them');
        // A photo full size (the car's, on top); a double tap — closer; «Back» closes.
        await p.evaluate(() => window.scrollTo(0, 0));
        await p.waitForTimeout(300);
        await p.locator('.cp-hero-slide').first().click();
        await p.locator('.cv').waitFor();
        await p.waitForTimeout(500);
        await p.locator('.cv-slide img').first().dblclick();
        await p.waitForTimeout(300);
        check((await p.locator('.cv[data-zoomed]').count()) === 1, 'a double tap — the photo closer');
        await p.screenshot({ path: `${OUT}/page-light-03-viewer.png` });
        await p.goBack();
        await p.locator('.cv').waitFor({ state: 'detached' });
        // The check-in's points — a list in their visit (the car in 3D is gone).
        check((await p.locator('#history .cp-marks-block .cp-mark').count()) === 2, 'the check-in’s points — a list in their visit');
        await tap(p.locator('.cp-mark').first());
        await p.locator('.cv').waitFor({ timeout: 10000 });
        check(/scratch on the bumper/i.test(await p.locator('.cv-caption').innerText()), 'a point — its photo full size, with its words');
        await p.goBack();
        await p.waitForTimeout(600);
        // The history: the newest card open; a tap closes it.
        await p.locator('#history .cp-visit').first().scrollIntoViewIfNeeded();
        await p.waitForTimeout(600);
        check((await p.locator('#history .cp-visit[data-open]').count()) === 1 && (await p.locator('#history .cp-line-media .cp-th').count()) >= 2, 'the history — the newest visit open, its lines’ photos on the right');
        await p.locator('#history .cp-checks').evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await p.waitForTimeout(1500);
        check((await p.locator('#history .cp-checks li').count()) === 3 && /5 km/.test(await p.locator('#history .cp-checks').innerText()), 'checked before handover — the test drive with its km, once');
        check((await p.locator('.cp-warranty').count()) === 0 && !/warrant|гаранти/i.test(await p.locator('body').innerText()), 'no warranty on the work — not even from a page left before (v1.46.4)');
        await p.screenshot({ path: `${OUT}/page-light-06b-report.png` });
        await p.locator('#history').screenshot({ path: `${OUT}/page-light-06-history.png` });
        await tap(p.locator('#history .cp-visit-toggle').first());
        await p.waitForTimeout(400);
        check((await p.locator('#history .cp-visit[data-open]').count()) === 0, 'a tap — closed');
        await tap(p.locator('#history .cp-visit-toggle').first());
        // The assistant: from the bar, in its sheet.
        await p.locator('.cp-bar-ask').click();
        await p.locator('.cs-panel').waitFor();
        await tap(p.locator('.cs-chips .cp-chip').first());
        await p.waitForFunction(() => [...document.querySelectorAll('.cs-log .cp-msg[data-who="a"]')].some((m) => /front brake pads/.test(m.textContent ?? '')), null, { timeout: 15000 });
        await p.waitForTimeout(1500);
        check(asked.length === 1 && asked[0].q.length > 3, 'a question goes to the garage’s assistant, its answer in the sheet');
        await p.screenshot({ path: `${OUT}/page-light-07-assistant.png` });
        await p.goBack();
        await p.locator('.cs').waitFor({ state: 'detached' });
        await p.screenshot({ path: `${OUT}/page-light-08-full.png`, fullPage: true });
        // A newer page (the car is ready now): shown by itself, said so.
        thePage.visits[0] = { ...thePage.visits[0], state: 'ready' };
        await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await p.locator('.cp-toast').waitFor({ timeout: 15000 }).catch(() => undefined);
        check(/Ready/.test(await p.locator('.cp-head .cp-pill').innerText()), 'a newer page shows by itself');
        // Kept on the phone: opened again with the garage away — the page still shows.
        garage.close();
        await p.reload();
        await p.locator('.cp-head h1').waitFor({ timeout: 30000 });
        await p.locator('.cp-stale').waitFor({ timeout: 30000 }).catch(() => undefined);
        check(await p.locator('.cp-stale').isVisible(), 'the garage away — the page kept on the phone shows, said so');
        await new Promise((r) => garage.listen(Number(server.split(':').pop()), '127.0.0.1', r));
        // A link cut short: only «not complete».
        // (the same page, another link: it opens anew by itself)
        await p.goto(`${BASE}car.html?server=${encodeURIComponent(server)}#Gr4ge7`);
        await p.locator('.cp-note h1').waitFor({ timeout: 15000 });
        check(/not complete/i.test(await p.locator('.cp-note h1').innerText()), 'a link cut short — «not complete», nothing else');
      } else {
        await p.screenshot({ path: `${OUT}/page-dark-06-full.png`, fullPage: true });
      }
      await c2.close();
    }
    // A computer.
    const c3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' });
    const p3 = await c3.newPage();
    watch(p3, 'page-pc');
    await p3.goto(url(ID));
    await p3.locator('.cp-head h1').waitFor({ timeout: 30000 });
    await p3.waitForTimeout(1500);
    await p3.screenshot({ path: `${OUT}/page-pc-01.png` });
    // The rating of the last visit: stars, a few words, sent — «thank you», Google offered.
    await p3.goto(url(RATE));
    await p3.locator('#rate .cp-star').first().waitFor({ timeout: 30000 });
    await p3.locator('#rate').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await p3.waitForTimeout(700);
    await p3.locator('#rate .cp-star').nth(4).click();
    await p3.locator('#rate .cp-rate-text').fill('Fast and clean, thank you');
    await p3.waitForTimeout(600);
    await p3.screenshot({ path: `${OUT}/page-pc-03-rate.png` });
    await p3.locator('#rate button.cp-btn-ink').click();
    await p3.locator('#rate .cp-stars[data-done]').waitFor({ timeout: 10000 });
    check(rates.length === 1 && rates[0].stars === 5 && rates[0].visit === 'old' && /Fast/.test(rates[0].text), 'the rating goes to the garage');
    check((await p3.locator('#rate a[href^="https://maps.google.com"]').count()) === 1, 'rated — thanked, Google offered');
    await p3.screenshot({ path: `${OUT}/page-pc-04-rated.png` });
    if (process.env.V146_DEBUG) console.log('circles', JSON.stringify(await p3.evaluate(() => [...document.querySelectorAll('.cp-circle-face')].map((f) => { const i = f.querySelector('img,video'); return { tag: i && i.tagName, src: i && (i.getAttribute('src') || '').slice(-40), inn: i && i.hasAttribute('data-in'), broken: i && i.hasAttribute('data-broken'), nw: i && i.naturalWidth, op: i && getComputedStyle(i).opacity }; }))));
    // A link turned off: only that, and the garage.
    await p3.goto(url(OFF));
    await p3.locator('.cp-note h1').waitFor({ timeout: 30000 });
    check(/turned off/i.test(await p3.locator('.cp-note h1').innerText()) && (await p3.locator('.cp-contacts a').count()) === 2, 'a link turned off says so, with the garage’s WhatsApp and number');
    await p3.screenshot({ path: `${OUT}/page-pc-02-off.png` });
    await c3.close();
    garage.close();
  } catch (e) {
    errors.push(`stopped: ${e.stack || e.message}`);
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
