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
        cp.setPagesTransport({ info: async () => ({ g: 'TESTSECRETabcdefghijkl' }), page: async (id, pg, media) => window.__pages.push({ id, pg, media }), off: async () => undefined });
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
    await settle(2500);
    await page.screenshot({ path: `${OUT}/app-01-circle-recording.png` });
    await page.mouse.up();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await page.waitForFunction(async (id) => (await (await import('/src/db/db.ts')).db.notes.where('orderId').equals(id).toArray()).some((n) => n.round), job.id, { timeout: 20000 }).catch(() => undefined);
    check((await circles()) === 1, 'a held circle, let go — one round note');

    // A short touch — it records on; ➤ sends.
    await btn.click();
    await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 15000 });
    await settle(1800);
    await page.locator('[data-circle-send]').click();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await settle(1200);
    check((await circles()) === 2, 'a short touch records on, ➤ sends it');

    // × — nothing kept.
    await btn.click();
    await page.locator('.circle-layer[data-phase="rec"]').waitFor({ timeout: 15000 });
    await settle(1200);
    await page.locator('.circle-layer button[aria-label="Отмена"]').click();
    await page.locator('.circle-layer').waitFor({ state: 'detached', timeout: 15000 });
    await settle(800);
    check((await circles()) === 2, '× — nothing kept');
    await top('.note-circle').first().waitFor({ timeout: 15000 });
    const shape = await top('.note-circle').first().evaluate((e) => ({ w: e.offsetWidth, h: e.offsetHeight, r: getComputedStyle(e).borderRadius }));
    check(shape.w === shape.h && shape.r === '50%', `the notes show it round (${JSON.stringify(shape)})`);
    await page.screenshot({ path: `${OUT}/app-02-notes-circles.png` });
    const vid = await page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const n = (await db.notes.where('orderId').equals(id).toArray()).find((x) => x.round);
      const m = await db.media.get(n.mediaId);
      const b = (await db.mediaBlobs.get(n.mediaId)).blob;
      const bytes = new Uint8Array(await b.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { mime: m.mime, size: b.size, b64: btoa(s), seconds: n.seconds };
    }, job.id);
    check(vid.size > 5000 && /^video\//.test(vid.mime) && vid.seconds >= 2, `the circle is a video (${vid.mime}, ${vid.size} B, ${vid.seconds} s)`);
    circleBytes = { mime: vid.mime.split(';')[0], data: Buffer.from(vid.b64, 'base64') };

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
    check(/car\.html#TESTSECRETabcdefghijkl\./.test(text), 'the message carries the link');
    await page.screenshot({ path: `${OUT}/app-04-send.png` });
    await ctx.close();

    /* ---------- 3. The page itself ---------- */
    const ID = 'PageIdForTheTest123456';
    const OFF = 'PageIdTurnedOff1234567';
    const page0 = leftPage.pg;
    // The test page: the app's page, a second visit from before with a point and photos, so every part shows.
    const photo = fs.readFileSync(path.join(__dirname, '..', 'public', 'cars', 'toyota-camry.jpg'));
    const photo2 = fs.readFileSync(path.join(__dirname, '..', 'public', 'cars', 'toyota-land-cruiser.jpg'));
    const media = new Map(page0.media.map((m) => [m.id, m.kind === 'video' ? { type: circleBytes.mime, data: circleBytes.data } : { type: 'image/jpeg', data: photo }]));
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
    const thePage = { ...page0, car: { ...page0.car, km: page0.car.km ?? 84500, cover: page0.car.cover ?? 'p-front' }, media: [...page0.media, ...extra], visits: [...page0.visits, oldVisit] };
    const asked = [];
    const garage = http.createServer((req, res) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      const parts = req.url.split('?')[0].split('/').filter(Boolean);
      if (parts[2] === OFF) return res.writeHead(410, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, off: true, garage: { name: 'MADE UP GARAGE', phone: '+97140000000' } }));
      if (parts[2] !== ID) return res.writeHead(404, cors).end('{}');
      if (parts.length === 3) return res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(thePage));
      if (parts[3] === 'f') {
        const f = media.get(decodeURIComponent(parts[4]));
        if (!f) return res.writeHead(404, cors).end();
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
    const url = (id) => `${BASE}car.html?server=${encodeURIComponent(server)}#TESTSECRETabcdefghijkl.${id}`;

    for (const scheme of ['light', 'dark']) {
      const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-GB', hasTouch: true, isMobile: true, colorScheme: scheme });
      const p = await c2.newPage();
      watch(p, `page-${scheme}`);
      await p.goto(url(ID));
      await p.locator('.cp-head h1').waitFor({ timeout: 30000 });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${OUT}/page-${scheme}-01-top.png` });
      if (scheme === 'light') {
        const body = await p.locator('body').innerText();
        check(!/AED|SECRET|30001|04465/.test(body), 'the page says no money and no supplier');
        check(/Toyota Camry/.test(await p.locator('.cp-head h1').innerText()), 'the car’s name on top');
        check((await p.locator('.cp-pill').first().innerText()).length > 0, 'the visit now — its state');
        check((await p.locator('.cp-steps li').count()) === 5, 'its five steps');
        check((await p.locator('#photos .cp-th').count()) === thePage.media.length, `the gallery — every photo and video (${thePage.media.length})`);
        check((await p.locator('#photos .cp-th[data-round]').count()) === 2, 'the circles round in the gallery');
        // A photo full size; swipe to the next; «Back» closes.
        await p.locator('#photos .cp-th[data-kind="photo"]').first().click();
        await p.locator('.cv').waitFor();
        await p.waitForTimeout(700);
        await p.screenshot({ path: `${OUT}/page-light-02-viewer.png` });
        await p.goBack();
        await p.locator('.cv').waitFor({ state: 'detached' });
        // The car in 3D.
        await p.locator('#car3d').scrollIntoViewIfNeeded();
        await p.locator('#car3d .car3d-canvas').waitFor({ timeout: 40000 });
        await p.locator('#car3d .car3d:not([data-loading])').waitFor({ timeout: 40000 });
        await p.waitForTimeout(2500);
        check((await p.locator('#car3d .jc-pin').count()) === 2, 'the check-in’s points on the car');
        await p.locator('#car3d').screenshot({ path: `${OUT}/page-light-03-3d.png` });
        await p.locator('.cp-mark').first().click();
        await p.locator('.cv').waitFor({ timeout: 10000 });
        await p.waitForTimeout(800);
        check(/scratch on the bumper/i.test(await p.locator('.cv-caption').innerText()), 'a point — its photo full size, with its words');
        await p.goBack();
        await p.waitForTimeout(600);
        // The history: the old visit, its lines with photos on the right.
        await p.locator('#history .cp-visit').first().scrollIntoViewIfNeeded();
        await p.waitForTimeout(800);
        check((await p.locator('#history .cp-line-media .cp-th').count()) >= 2 && (await p.locator('#history .cp-th-more').count()) === 1, 'a line’s photos on its right, «+1» for the rest');
        await p.locator('#history').screenshot({ path: `${OUT}/page-light-04-history.png` });
        // The assistant.
        await p.locator('#ask').scrollIntoViewIfNeeded();
        await p.locator('#ask .cp-suggest .cp-chip').first().click();
        await p.locator('#ask .cp-msg[data-who="a"]:not([data-wait])').waitFor({ timeout: 15000 });
        check(asked.length === 1 && asked[0].q.length > 3, 'a question goes to the garage’s assistant');
        await p.locator('#ask').screenshot({ path: `${OUT}/page-light-05-ask.png` });
        await p.screenshot({ path: `${OUT}/page-light-06-full.png`, fullPage: true });
        // Kept on the phone: opened again with the garage away — the page still shows.
        garage.close();
        await p.reload();
        await p.locator('.cp-head h1').waitFor({ timeout: 30000 });
        await p.locator('.cp-stale').waitFor({ timeout: 30000 }).catch(() => undefined);
        check(await p.locator('.cp-stale').isVisible(), 'the garage away — the page kept on the phone shows, said so');
        await new Promise((r) => garage.listen(Number(server.split(':').pop()), '127.0.0.1', r));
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
