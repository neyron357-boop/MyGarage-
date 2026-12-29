/*
 * The mechanic's page of the parts (v1.133) as a phone holds it: the real server code (store, API, parts) over an invented garage in a
 * folder of its own, and the built page (`node scripts/site.cjs --mechanic`) — nothing of the garage's is touched. People, cars, numbers
 * and pictures here are made up; the pictures are drawings.
 *
 *   node e2e/mechanic.cjs [part…]   — parts: job · net · got · add · own · shut · looks (all, one after another, when none is named)
 *   OUT=<folder> for the shots (test-results/mechanic/), ENGINE=webkit — Safari's engine
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { launch } = require('./walook.cjs');

const SITE = path.resolve(process.env.SITE || path.join(__dirname, '..', 'dist-site', 'mechanic'));
const OUT = path.resolve(process.env.OUT || path.join(__dirname, '..', 'test-results', 'mechanic'));
const PARTS = process.argv.slice(2);
const wants = (p) => !PARTS.length || PARTS.includes(p);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const errors = [];
const check = (ok, what, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !more ? '' : ` — ${more}`}`);
  if (!ok) errors.push(what);
};
const NUMBER = 'AB123-45C00';
const OTHER = 'AB777-45C00';
const uid = (x) => `item-${String(x).padStart(12, '0')}`;

/** Pictures drawn for the test: a ring, a box with a number, a car's outline — nobody's photo. */
async function drawings(browser) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const shot = async (svg, bg = '#8b8f94', w = 1200, h = 900) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<body style="margin:0;background:${bg};display:grid;place-items:center;height:100vh">${svg}</body>`);
    return page.screenshot({ type: 'jpeg', quality: 80 });
  };
  const ring = (r, c = '#23262b') => `<svg width="800" height="800" viewBox="0 0 200 200"><circle cx="100" cy="100" r="${r}" fill="none" stroke="${c}" stroke-width="22"/><circle cx="100" cy="100" r="${r - 14}" fill="none" stroke="#b4793a" stroke-width="5"/></svg>`;
  const out = {
    ring: await shot(ring(70)),
    small: await shot(ring(45), '#a59a86'),
    tall: await shot(ring(60), '#6f7f77', 900, 1300),
    box: await shot(`<div style="width:820px;height:480px;background:#f4efe2;border:3px solid #333;font:700 70px monospace;display:grid;place-items:center">OIL FILTER<br>${OTHER}</div>`, '#5d5348'),
    engine: await shot('<svg width="1100" height="800" viewBox="0 0 220 160"><rect x="50" y="20" width="110" height="110" rx="8" fill="none" stroke="#222" stroke-width="2"/><circle cx="60" cy="100" r="18" fill="none" stroke="#222" stroke-width="2"/><circle cx="150" cy="100" r="22" fill="none" stroke="#222" stroke-width="2"/><path d="M50 50h110M50 75h110" stroke="#222"/></svg>', '#ffffff'),
  };
  await page.close();
  return out;
}

async function garage(browser) {
  const src = (f) => import(`file:///${path.join(__dirname, '..', '..', 'server', 'src', f).replace(/\\/g, '/')}`);
  const [{ createApi, createPairing }, { loadConfig }, { createParts }, { openStore }] = await Promise.all(['api.mjs', 'config.mjs', 'parts.mjs', 'store.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-mechanic-e2e-'));
  const store = openStore(dir, { keepBackups: 1 });
  let aiOn = false;
  let clock = 0;
  const ai = {
    on: () => aiOn,
    partClarify: async ({ lines }) => ({ lines: lines.map((l) => ({ n: l.n, note: '', questions: [] })) }),
    partWords: async ({ words }) => ({ words: words.map((w) => `~${w}`) }),
    partVoice: async () => ({ text: 'main seal chahiye peeche wala, aur do drain plug', lang: 'hi', english: 'I need the main seal, the rear one, and two drain plugs', parts: [{ name: 'REAR MAIN SEAL', qty: 1, note: '' }, { name: 'DRAIN PLUG', qty: 2, note: '' }] }),
  };
  const parts = createParts({ store, ai, push: { news: async () => {} }, events: { changed: () => {} }, clientPages: { code: () => 'Gr4ge7' }, now: () => Date.now() + clock, lookMs: 1, aiMs: 1, tellMs: 5 });
  store.push(null, [
    { t: 'settings', k: 'main', d: { id: 'main', name: 'Test Garage' } },
    { t: 'employees', k: 'emp-1', d: { id: 'emp-1', name: 'Ahmed Test', role: 'mechanic', active: true } },
    { t: 'employees', k: 'emp-2', d: { id: 'emp-2', name: 'Omar Test', role: 'mechanic', active: true } },
    { t: 'employees', k: 'emp-3', d: { id: 'emp-3', name: 'Boss Test', role: 'manager', active: true } },
    { t: 'vehicles', k: 'car-1', d: { id: 'car-1', make: 'HYUNDAI', model: 'SONATA', year: 2016, vin: 'TESTVIN0000000001', plate: { emirate: 'DXB', code: 'K', number: '10203' } } },
    { t: 'vehicles', k: 'car-2', d: { id: 'car-2', make: 'TOYOTA', model: 'LAND CRUISER PRADO', year: 2019 } },
    { t: 'orders', k: 'job-1', d: { id: 'job-1', number: 101, vehicleId: 'car-1', complaint: 'Oil leak from the engine, noise when cold', mechanicIds: ['emp-1', 'emp-2'], createdAt: '2026-12-29T05:00:00.000Z' } },
    { t: 'orders', k: 'job-2', d: { id: 'job-2', number: 102, vehicleId: 'car-2', complaint: 'Brakes', mechanicIds: ['emp-1'], createdAt: '2026-12-28T05:00:00.000Z' } },
    { t: 'media', k: 'cover-1', d: { id: 'cover-1', ownerType: 'vehicle', ownerId: 'car-1', slot: 'cover', kind: 'photo', createdAt: '2026-12-29T05:00:00.000Z' } },
  ]);
  const pics = await drawings(browser);
  const keepPic = (id, bytes) => ['thumb', 'card', 'blob'].forEach((v) => {
    const tmp = path.join(dir, `f-${id}-${v}.tmp`);
    fs.writeFileSync(tmp, bytes);
    store.keepFile(id, v, 'image/jpeg', tmp, bytes.length, `${id}${v}`);
  });
  const cars = path.join(__dirname, '..', 'public', 'cars');
  keepPic('cover-1', fs.readFileSync(path.join(cars, 'hyundai-sonata.jpg')));
  keepPic('ph-seal-1', pics.ring);
  keepPic('ph-seal-2', pics.tall);
  keepPic('dg-seal', pics.engine);
  keepPic('ph-front', pics.small);
  keepPic('ph-box', pics.box);
  keepPic('ph-old', pics.ring);
  parts.start();
  const item = (id, titleEn, more = {}) => {
    const had = store.record('items', id);
    store.push('dev', [{ t: 'items', k: id, d: { ...(had ?? { id, orderId: 'job-1', kind: 'part', titleRu: '', qty: 1, unit: 'pcs', priceFils: 100, costFils: 50, approvalState: 'approved', procurementStatus: 'needed' }), titleEn, ...more } }]);
    parts.look();
  };
  let n = 0;
  const boss = async (body) => parts.device({ op: `boss-${String(++n).padStart(6, '0')}`, ...body }, { name: 'PC' });
  const link = async (employee = 'emp-1', order = 'job-1', more = {}) => (await boss({ do: order ? 'ask' : 'myLink', ...(order ? { order } : {}), employee, ...more })).link;

  const api = http.createServer(createApi({ store, config: loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' }), pairing: createPairing(), log: (x) => console.log('  server:', x), onSeen: () => {}, ai, mechanics: parts }));
  let down = false;
  let deaf = false;
  let old = false;
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p.startsWith('/garage/')) {
      if (down) return req.socket.destroy();
      if (old) return res.writeHead(401, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }).end('{"ok":false,"error":"not paired"}');
      req.url = req.url.slice(7);
      // The command is heard and done, its answer is lost on the way.
      // (every time while it is so: the browser itself asks once more on a socket that broke)
      if (deaf) res.end = () => (req.socket.destroy(), res);
      return api.emit('request', req, res);
    }
    const f = path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
    if (!f.startsWith(SITE) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${site.address().port}`;
  return {
    store, parts, item, boss, link, pics,
    url: (l) => `${base}/?server=${encodeURIComponent(`${base}/garage`)}#${l ? `Gr4ge7${l.key}` : ''}`,
    raw: (hash) => `${base}/?server=${encodeURIComponent(`${base}/garage`)}#${hash}`,
    events: (id, t) => store.parts.events(id).filter((e) => !t || e.t === t),
    state: (id) => parts.partOf(id),
    ai: (v) => (aiOn = v),
    clock: (ms) => (clock = ms),
    old: (v) => (old = v),
    /** The answers are lost, the commands are done. */
    deaf: (v) => (deaf = v),
    down: (v) => {
      down = v;
      if (v) site.closeAllConnections();
    },
    close: () => {
      parts.stop();
      site.closeAllConnections();
      site.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1';
async function phone(browser, url, { w = 390, h = 844, scheme = 'light', lang, visit, touch = true } = {}) {
  const chromium = browser.browserType().name() === 'chromium';
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: touch, isMobile: chromium && touch, userAgent: touch ? IOS : undefined, colorScheme: scheme, reducedMotion: 'reduce', timezoneId: 'Europe/London', ...(chromium ? { permissions: ['microphone'] } : {}) });
  await ctx.addInitScript(({ lang, visit }) => {
    if (lang) localStorage.setItem('mg.mech.lang', lang);
    if (visit && !localStorage.getItem('mg.mech.visit')) localStorage.setItem('mg.mech.visit', visit);
  }, { lang, visit });
  ctx.setDefaultTimeout(6000);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|access control|network connection/i.test(m.text()) && check(false, `console: ${m.text().slice(0, 200)}`));
  await page.goto(url);
  const card = (id) => page.locator(`[data-part="${id}"]`);
  const act = async (id, what) => {
    await card(id).locator(`[data-do="${what}"]`).click();
  };
  const yes = () => page.locator('.sheet [data-do="yes"]').click();
  // (confirmed — and, when nothing else stands between it and the shop, ready to be bought)
  const status = (id, s) => page.locator((s === 'confirmed' ? ['confirmed', 'oem', 'ready'] : [s]).map((x) => `[data-part="${id}"][data-status="${x}"]`).join(', ')).waitFor();
  const type = async (pin) => {
    for (const d of pin) await page.locator(`[data-key="${d}"]`).click();
    await page.locator('[data-pin="ok"]').click();
  };
  return { ctx, page, card, act, yes, status, type };
}

/** Words cut or wider than the screen; a thing to tap that is too small: what must never be. */
const spill = (page) =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('.layer')].pop() ?? document.getElementById('app');
    const bad = [];
    const wide = document.documentElement.scrollWidth;
    if (wide > innerWidth) bad.push(`the page is ${wide} wide on ${innerWidth}`);
    for (const el of top.querySelectorAll('*')) {
      if (el.closest('.track, .sr, svg, .holder') || !el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`${el.className || el.tagName}: ${Math.round(r.left)}…${Math.round(r.right)}`);
      const s = getComputedStyle(el);
      if (s.display !== 'inline' && el.scrollWidth > el.clientWidth + 2 && !/INPUT|TEXTAREA|AUDIO/.test(el.tagName) && el.textContent.trim()) bad.push(`cut: ${el.className || el.tagName} «${el.textContent.trim().slice(0, 40)}»`);
      if (el.tagName === 'BUTTON' && !el.closest('.gate') && (r.height < 43.5 || r.width < 43.5)) bad.push(`small to tap: ${el.textContent.trim() || el.getAttribute('aria-label')} ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (/INPUT|TEXTAREA/.test(el.tagName) && parseFloat(s.fontSize) < 16) bad.push(`an iPhone would zoom: ${s.fontSize}`);
    }
    return bad.slice(0, 6);
  });
const settle = (page) => page.evaluate(() => Promise.all([...document.images].map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r)))));

(async () => {
  if (!fs.existsSync(path.join(SITE, 'index.html'))) throw new Error('build it first: node scripts/site.cjs --mechanic');
  fs.mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const browser = await launch();
  const g = await garage(browser);
  const see = async (p, name, full = false) => {
    await p.page.waitForTimeout(120);
    await settle(p.page);
    const bad = await spill(p.page);
    check(!bad.length, `${name}: nothing cut, nothing too small`, bad.join(' | '));
    await p.page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
  };
  const PIN = '4826';
  let visit;
  /** Let in once; the others come with the same visit. */
  const inn = async (l, o = {}) => {
    if (!visit) {
      const p = await phone(browser, g.url(l));
      await p.page.locator('.pad').waitFor();
      await p.type(PIN);
      if (await p.page.locator('h1', { hasText: 'Same PIN' }).count()) await p.type(PIN);
      await p.page.locator('.job, .jobs').first().waitFor();
      visit = await p.page.evaluate(() => localStorage.getItem('mg.mech.visit'));
      await p.ctx.close();
    }
    return phone(browser, g.url(l), { visit, ...o });
  };

  const [SEAL, AIR, CABIN, BATTERY, ARM, ALT, STARTER, FUEL, OIL, RAD, LONG] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(uid);
  g.item(SEAL, 'MAIN SEAL', { mediaIds: ['ph-seal-1', 'ph-seal-2'], diagramIds: ['dg-seal'], diagramMarks: [{ id: 'dg-seal', x: 0.71, y: 0.62, rx: 0.13, ry: 0.17 }], detail: 'Genuine' });
  await g.boss({ do: 'proof', part: SEAL, media: ['ph-front'], kind: 'sample', q: 'end', v: 'front' });
  g.item(BATTERY, 'BATTERY 70AH');
  g.item(ARM, 'FRONT LOWER CONTROL ARM LEFT', { unit: 'pcs' });
  g.item(ALT, 'ALTERNATOR');
  g.item(STARTER, 'STARTER');
  g.item(FUEL, 'FUEL PUMP');
  g.item(OIL, 'OIL FILTER', { partNumber: NUMBER, mediaIds: ['ph-old'] });
  g.item(RAD, 'RADIATOR HOSE CLAMP', { qty: 4 });

  try {
    const l = await g.link();
    for (const [id, pn] of [[OIL, OTHER], [RAD, '']]) {
      const p = g.state(id);
      if (id === OIL) await g.boss({ do: 'oem', part: id, pn: NUMBER, ok: true, vin: true, source: 'Dealer' });
      await g.boss({ do: 'order', part: id, qty: p.spec.qty });
      await g.boss({ do: 'receive', part: id, ...(pn ? { boxPn: pn, media: ['ph-box'], kinds: { 'ph-box': 'box' } } : {}) });
    }

    if (wants('job')) {
      const p = await phone(browser, g.url(l));
      const { page } = p;
      await page.locator('.pad').waitFor();
      check((await page.locator('.me').textContent()) === 'Ahmed' && /Test Garage/.test(await page.locator('.garage').textContent()), 'the first screen: his name and the garage');
      check(/does not confirm anything/.test(await page.locator('.gate').textContent()), 'opening confirms nothing — said');
      await see(p, '01-pin');
      await p.type('1234');
      check(/Too easy/.test(await page.locator('.bad').textContent()), 'an easy PIN is refused at once');
      await p.type(PIN);
      await p.type('4827');
      check(/not the same/.test(await page.locator('.bad').textContent()), 'typed differently the second time — from the start');
      await p.type(PIN);
      await p.type(PIN);
      await page.locator('.job').waitFor();
      visit = await page.evaluate(() => localStorage.getItem('mg.mech.visit'));
      check(!!visit, 'PIN made, let in');
      check(!g.events(SEAL, 'confirmed').length, 'nothing is confirmed by opening');
      await settle(page);
      await see(p, '02-job');
      await see(p, '03-job-whole', true);
      const text = await page.locator('.job').textContent();
      check(/SONATA 2016/i.test(text) && /10203/.test(text) && /TESTVIN0000000001/.test(text) && text.includes(`Job ${g.store.record('orders', 'job-1').number}`) && /Oil leak/.test(text), 'the car, its plate, VIN, the job’s number, the complaint');
      check((await p.card(uid(9)).getAttribute('data-status')) === 'received', 'a received part is among them');

      // MAIN SEAL: front or rear is chosen first
      const seal = p.card(SEAL);
      check((await seal.locator('[data-do="confirm"]').count()) === 0 && (await seal.locator('.first').count()) === 1, 'MAIN SEAL: no «confirm» before front or rear is said');
      check((await seal.locator('.opt').count()) === 3 && (await seal.locator('.noneof').count()) === 1, 'two choices and «none of these»');
      check(/Image unavailable/.test(await seal.locator('[data-v="rear"]').textContent()) && (await seal.locator('[data-v="front"] img').count()) === 1, 'a choice without a photo says so; the one with a photo shows it');
      await seal.locator('.opts').scrollIntoViewIfNeeded();
      await see(p, '04-choice');
      await seal.locator('[data-v="rear"]').click();
      await p.act(SEAL, 'confirm');
      await page.locator('.sheet').waitFor();
      check(/I confirm that this is the part required for the repair of this vehicle\./.test(await page.locator('.sheet').textContent()), 'the exact words of the «yes»');
      await see(p, '05-confirm');
      await p.yes();
      await p.status(SEAL, 'confirmed');
      check(g.state(SEAL).spec.name === 'REAR MAIN SEAL' && g.events(SEAL, 'confirmed').length === 1, 'REAR MAIN SEAL confirmed on the server');
      check(/CONFIRMED BY Ahmed Test/.test(await seal.textContent()) && /\d\d\/\d\d\/\d{4}, \d\d:\d\d/.test(await seal.textContent()), 'by whom and when');
      const dubai = new Date(Date.parse(g.state(SEAL).conf.at) + 4 * 3600e3).toISOString().slice(11, 16);
      check((await seal.textContent()).includes(dubai), 'the time is Dubai’s on a phone set to London');
      await see(p, '06-confirmed');

      // a picture over the whole screen
      await p.card(FUEL).scrollIntoViewIfNeeded();
      await seal.locator('.open').first().click();
      await page.locator('.viewer img').waitFor();
      const box = await page.locator('.vstage').boundingBox();
      await page.touchscreen.tap(box.width / 2, box.height / 2);
      await page.touchscreen.tap(box.width / 2, box.height / 2);
      await page.waitForTimeout(150);
      check(/scale\(2\.5\)/.test(await page.locator('.holder').getAttribute('style')), 'two taps bring the picture nearer');
      await page.touchscreen.tap(box.width / 2, box.height / 2);
      await page.touchscreen.tap(box.width / 2, box.height / 2);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.locator('.marks').waitFor();
      await see(p, '07-diagram');
      await page.keyboard.press('Escape');
      check((await page.locator('.viewer').count()) === 0, 'Escape closes it');

      // correct
      await p.act(ARM, 'correct');
      await page.locator('.sheet').waitFor();
      check(await page.locator('.sheet [data-do="yes"]').isDisabled(), 'nothing corrected — nothing to send');
      await page.locator('.spots [data-v="LEFT"]').click();
      await page.locator('.spots [data-v="RIGHT"]').click();
      check((await page.locator('.sheet .caps').inputValue()) === 'FRONT LOWER CONTROL ARM RIGHT', 'the place chosen by a tap goes into the name');
      await page.locator('.sheet .stepper [aria-label="More"]').click();
      await page.locator('.sheet textarea').fill('Right side, two pieces');
      await see(p, '08-correct');
      await page.locator('.sheet blockquote').scrollIntoViewIfNeeded();
      await see(p, '09-correct-end');
      await p.yes();
      await p.status(ARM, 'confirmed');
      check(g.state(ARM).spec.name === 'FRONT LOWER CONTROL ARM RIGHT' && g.state(ARM).spec.qty === 2 && g.state(ARM).versions[0].spec.name === 'FRONT LOWER CONTROL ARM LEFT', 'corrected; what was asked before stays');

      // reject
      await p.act(ALT, 'reject');
      check(await page.locator('.sheet [data-do="yes"]').isDisabled(), 'no reason — no rejection');
      await page.locator('.sheet [data-v="old_is_good"]').click();
      await see(p, '10-reject');
      await p.yes();
      await p.status(ALT, 'rejected');
      check(g.state(ALT).refusal?.reason === 'The old one is good', 'rejected with its reason');

      // stale: the manager changed the quantity while the sheet was open
      await p.act(BATTERY, 'confirm');
      await page.locator('.sheet').waitFor();
      g.item(BATTERY, 'BATTERY 70AH', { qty: 2 });
      await p.yes();
      await p.card(BATTERY).locator('.notice').waitFor();
      check(!g.events(BATTERY, 'confirmed').length, 'the changed part is not confirmed by the old «yes»');
      check(/has changed/.test(await p.card(BATTERY).textContent()) && /Quantity: 2/.test(await p.card(BATTERY).textContent()), 'said plainly, the new quantity shown');
      await page.waitForTimeout(200);
      await see(p, '11-stale');
      await p.act(BATTERY, 'confirm');
      await p.yes();
      await p.status(BATTERY, 'confirmed');
      check(g.state(BATTERY).conf.spec.qty === 2, 'looked at again and confirmed: two');

      // a photo with a drawing
      await p.card(FUEL).locator('[data-do="photo"]').first().click();
      await page.locator('[data-pick="gallery"] input').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: g.pics.ring });
      await page.locator('.editor canvas').waitFor();
      const c = await page.locator('.editor canvas').boundingBox();
      const drag = async (a, b) => {
        await page.mouse.move(c.x + c.width * a[0], c.y + c.height * a[1]);
        await page.mouse.down();
        await page.mouse.move(c.x + c.width * ((a[0] + b[0]) / 2), c.y + c.height * ((a[1] + b[1]) / 2));
        await page.mouse.move(c.x + c.width * b[0], c.y + c.height * b[1]);
        await page.mouse.up();
      };
      await drag([0.2, 0.2], [0.45, 0.55]);
      await page.locator('[data-tool="arrow"]').click();
      await drag([0.9, 0.9], [0.62, 0.66]);
      await page.locator('[data-tool="free"]').click();
      await drag([0.1, 0.8], [0.4, 0.9]);
      await page.locator('.tools .round').click();
      await page.locator('.editor [data-v="damage"]').click();
      await see(p, '12-draw');
      await page.locator('.editor .btn.main').click();
      await page.waitForFunction((id) => document.querySelectorAll(`[data-part="${id}"] .slide`).length === 2, FUEL);
      const proofs = g.state(FUEL).proofs;
      check(proofs.length === 2 && proofs[0].kind === 'damage' && proofs[1].kind === 'marked' && proofs[1].of === proofs[0].media, 'two files: the photo as it was and the drawn one beside it', JSON.stringify(proofs.map((x) => x.kind)));
      const size = (m) => fs.statSync(g.store.file(m, 'blob').abs).size;
      check(size(proofs[0].media) !== size(proofs[1].media) && !!g.store.file(proofs[0].media, 'thumb'), 'both kept, with a small one for the lists');
      await p.card(FUEL).scrollIntoViewIfNeeded();
      await p.card(FUEL).locator('.track').evaluate((x) => x.scrollTo(x.clientWidth, 0));
      await see(p, '13-photo-added');

      // confirm all: two plain parts left, each looked at first
      g.item(AIR, 'AIR FILTER');
      g.item(CABIN, 'CABIN FILTER');
      await g.boss({ do: 'ask', order: 'job-1', employee: 'emp-1', parts: [AIR, CABIN] });
      await page.evaluate(() => scrollTo(0, 0));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await p.card(CABIN).waitFor();
      await p.act(FUEL, 'reject');
      await page.locator('.sheet textarea').fill('Pump tested, pressure is good');
      await p.yes();
      await p.status(FUEL, 'rejected');
      await p.act(STARTER, 'confirm');
      await p.yes();
      await p.status(STARTER, 'confirmed');
      // (the page brought to its head, and a new visit of it: nothing is seen yet)
      await page.reload();
      await p.card(CABIN).waitFor();
      const early = await page.locator('[data-do="all"]').count();
      for (const id of [AIR, CABIN]) {
        await p.card(id).locator('.what').scrollIntoViewIfNeeded();
        await page.waitForTimeout(120);
      }
      await page.locator('[data-do="all"]').waitFor();
      check(early === 0, '«confirm all» only when every one was on the screen');
      await see(p, '14-all-bar');
      await page.locator('[data-do="all"]').click();
      check(/AIR FILTER/.test(await page.locator('.sheet').textContent()) && /CABIN FILTER/.test(await page.locator('.sheet').textContent()), 'the names of all of them before the «yes»');
      await see(p, '15-all');
      await p.yes();
      await p.status(AIR, 'confirmed');
      await p.status(CABIN, 'confirmed');
      check(g.events(AIR, 'confirmed')[0].d.how === 'all', 'confirmed together, and the record says so');
      await see(p, '16-done', true);
      await p.ctx.close();
    }

    if (wants('net')) {
      const id = uid(21);
      g.item(id, 'THERMOSTAT');
      const id2 = uid(22);
      g.item(id2, 'WATER PUMP');
      await g.boss({ do: 'ask', order: 'job-1', employee: 'emp-1', parts: [id, id2] });
      const p = await inn(l);
      await p.card(id).waitFor();
      // The internet is gone as he says «yes».
      await p.act(id, 'confirm');
      await p.ctx.setOffline(true);
      g.down(true);
      await p.yes();
      await p.card(id).locator('.stuck').waitFor();
      const t = await p.card(id).textContent();
      check(/Not sent yet — will be sent when the connection is back/.test(t) && !/CONFIRMED BY/.test(t), 'no connection: «not sent yet», never «confirmed»');
      await p.card(id).scrollIntoViewIfNeeded();
      await see(p, '17-not-sent');
      check(await p.page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('mg.mech.queue.') && /"confirm"/.test(localStorage.getItem(k)))), 'the command is kept on the phone');
      g.down(false);
      await p.ctx.setOffline(false);
      await p.status(id, 'confirmed');
      check(g.events(id, 'confirmed').length === 1, 'back on the net it goes by itself: one event');
      // Heard and done, the answer lost: sent again by the same name.
      await p.act(id2, 'confirm');
      g.deaf(true);
      await p.yes();
      await p.card(id2).locator('.stuck').waitFor();
      check(g.events(id2, 'confirmed').length === 1, 'the garage has done it, the page does not know yet');
      g.deaf(false);
      await p.card(id2).locator('[data-do="resend"]').click();
      await p.status(id2, 'confirmed');
      check(g.events(id2, 'confirmed').length === 1, 'sent twice, done once');
      // Closed with a command not sent, changed meanwhile: not accepted, and said.
      const id3 = uid(23);
      g.item(id3, 'IGNITION COIL');
      await g.boss({ do: 'ask', order: 'job-1', employee: 'emp-1', parts: [id3] });
      await p.page.reload();
      await p.act(id3, 'confirm');
      g.down(true);
      await p.yes();
      await p.card(id3).locator('.stuck').waitFor();
      g.item(id3, 'IGNITION COIL', { qty: 4 });
      g.down(false);
      await p.page.reload();
      await p.card(id3).locator('.notice').waitFor();
      check(!g.events(id3, 'confirmed').length && /not accepted/.test(await p.card(id3).textContent()), 'kept over a closed page; the part changed meanwhile — not accepted, and said');
      g.down(true);
      await p.page.evaluate(() => dispatchEvent(new Event('online')));
      await p.page.locator('[data-strip="offline"]').waitFor();
      await p.page.evaluate(() => scrollTo(0, 0));
      await see(p, '18-offline');
      g.down(false);
      await p.ctx.close();
    }

    if (wants('got')) {
      const p = await inn(l);
      const { page } = p;
      await p.card(OIL).waitFor();
      const words = await p.card(OIL).textContent();
      check(words.includes(NUMBER) && words.includes(OTHER) && /numbers are different/.test(words), 'ordered and received numbers side by side');
      await p.card(OIL).scrollIntoViewIfNeeded();
      await page.evaluate((id) => document.querySelector(`[data-part="${id}"]`).scrollIntoView(), OIL);
      await see(p, '19-received');
      await p.act(OIL, 'wrong');
      check(await page.locator('.sheet [data-do="yes"]').isDisabled(), 'wrong — but what is wrong?');
      await page.locator('.sheet [data-v="box_differs"]').click();
      await page.locator('.sheet textarea').fill('Another filter in the box');
      await page.locator('.sheet [data-pick="camera"] input').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: g.pics.small });
      await page.locator('.editor .btn.main').click();
      await page.locator('.tk img').waitFor();
      await see(p, '20-wrong');
      await p.yes();
      await p.status(OIL, 'wrong');
      const s = g.state(OIL);
      check(s.check?.ok === false && s.check.code === 'box_differs' && s.check.media.length === 1, 'marked wrong with its reason and photo');
      await p.act(RAD, 'right');
      await p.yes();
      await p.status(RAD, 'verified');
      await p.act(RAD, 'installed');
      await p.yes();
      await p.status(RAD, 'installed');
      check(!!g.state(RAD).installed, 'right part, then installed');
      await p.card(OIL).scrollIntoViewIfNeeded();
      await see(p, '21-checked');
      await p.ctx.close();
    }

    if (wants('add')) {
      const p = await inn(l);
      const { page } = p;
      const chromium = browser.browserType().name() === 'chromium';
      await page.locator('[data-do="add"]').click();
      await page.locator('.sheet').waitFor();
      await see(p, '22-add');
      if (chromium) {
        g.ai(true);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await page.keyboard.press('Escape');
        await page.reload();
        await page.locator('[data-do="add"]').click();
        await page.locator('[data-rec="start"]').click();
        await page.locator('.live').waitFor();
        await page.waitForTimeout(1300);
        check(/0:01/.test(await page.locator('.live').textContent()), 'a red clock runs while it records');
        await see(p, '23-recording');
        await page.locator('[data-rec="stop"]').click();
        await page.locator('.heard audio').waitFor();
        await page.locator('[data-do="hear"]').click();
        await page.locator('.quote').waitFor();
        check((await page.locator('.rows .row').count()) === 2 && /two drain plugs/.test(await page.locator('.quote').textContent()), 'heard, written down, still nothing added');
        const before = g.store.parts.partsOfJob('job-1').length;
        await page.locator('.rows').scrollIntoViewIfNeeded();
        await see(p, '24-heard');
        await page.locator('.rows .row').nth(1).locator('[aria-label="More"]').click();
        await p.yes();
        await page.waitForFunction(() => /DRAIN PLUG/.test(document.querySelector('.parts')?.textContent ?? ''));
        const mine = g.store.parts.partsOfJob('job-1').slice(before).map((x) => g.state(x));
        const plug = mine.find((x) => x.spec.name === 'DRAIN PLUG');
        check(mine.length === 2 && plug?.spec.qty === 3 && /main seal chahiye/.test(plug.first.text) && !!plug.first.voice, 'both sent after he looked through them, with his recording and words');
        g.ai(false);
      }
      await page.locator('[data-do="add"]').click();
      await page.locator('.rows input').first().fill('brake pad');
      await p.yes();
      await page.waitForFunction(() => /BRAKE PAD/.test(document.querySelector('.parts')?.textContent ?? ''));
      const pad = page.locator('[data-part]', { hasText: 'BRAKE PAD' });
      check((await pad.getAttribute('data-status')) === 'clarify' && (await pad.locator('[data-do="confirm"]').count()) === 0, 'his own part too is asked «front or rear»');
      await page.evaluate(() => scrollTo(0, 0));
      await see(p, '25-added');
      await p.ctx.close();
    }

    if (wants('own')) {
      g.item(uid(31), 'BRAKE DISC', { orderId: 'job-2' });
      const mine = await g.link('emp-1', '');
      await inn(l).then((p) => p.ctx.close());
      const p = await phone(browser, g.url(mine), { visit });
      await p.page.locator('.jobs').waitFor();
      check((await p.page.locator('.jobrow').count()) === 2, 'his own link: the list of his jobs');
      await see(p, '26-jobs');
      await p.page.locator('[data-job="job-2"]').click();
      await p.card(uid(31)).waitFor();
      await see(p, '27-own-job');
      await p.card(uid(31)).locator('[data-v="front"]').click();
      await p.act(uid(31), 'confirm');
      await p.page.locator('.sheet').waitFor();
      await p.page.goBack();
      check((await p.page.locator('.sheet').count()) === 0 && (await p.card(uid(31)).count()) === 1, 'the phone’s «back» closes the sheet, not the job');
      await p.act(uid(31), 'confirm');
      await p.yes();
      await p.status(uid(31), 'confirmed');
      await p.page.goBack();
      await p.page.locator('.jobs').waitFor();
      check(true, '«back» once more — the list of the jobs');
      await p.ctx.close();
    }

    if (wants('shut')) {
      const p = await phone(browser, g.raw('Gr4ge7short'));
      check(/not complete/.test(await p.page.locator('.gate').textContent()), 'a cut link says it is cut');
      await p.ctx.close();
      const short = await g.link('emp-2', 'job-1', { hours: 1 });
      const o = await phone(browser, g.url(short));
      await o.type('7391');
      await o.type('7391');
      await o.page.locator('.job').waitFor();
      g.clock(2 * 3_600_000);
      await o.page.reload();
      await o.page.locator('.shut').waitFor();
      check(/expired/.test(await o.page.locator('.shut').textContent()) && (await o.page.locator('.part').count()) === 0, 'a link past its time: said, and nothing of the job left');
      check(await o.page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('mg.mech.view.'))), 'nor on the phone');
      await see(o, '28-expired');
      g.clock(0);
      await o.ctx.close();
      const w = await phone(browser, g.url(await g.link('emp-2')));
      await w.page.locator('.pad').waitFor();
      for (let i = 0; i < 4; i++) {
        await w.type('9517');
        await w.page.waitForFunction((n) => document.querySelector('.bad')?.textContent.includes(`left: ${n}`), 4 - i);
      }
      check(true, 'a wrong PIN: how many tries are left');
      await see(w, '29-wrong-pin');
      await w.type('9517');
      await w.page.waitForFunction(() => /Wait 0:|Wait 1:/.test(document.querySelector('.bad')?.textContent ?? ''));
      check(await w.page.locator('[data-key="1"]').isDisabled(), 'five wrong ones: he waits, and sees how long');
      await see(w, '30-pin-wait');
      await w.ctx.close();
      g.old(true);
      const x = await phone(browser, g.url(l), {});
      await x.page.locator('.shut').waitFor();
      check(/garage must update/.test(await x.page.locator('.shut').textContent()), 'an older garage: it must update');
      g.old(false);
      await x.ctx.close();
    }

    if (wants('looks')) {
      g.item(SEAL, 'CRANKSHAFT MAIN OIL SEAL', { mediaIds: ['ph-seal-1', 'ph-seal-2'] });
      g.item(LONG, 'AUTOMATICTRANSMISSIONVALVEBODYSOLENOID KIT WITH GASKET AND FILTER, COMPLETE SET FOR SIX SPEED GEARBOX', { qty: 1.5, unit: 'set', detail: 'Aftermarket' });
      await g.boss({ do: 'ask', order: 'job-1', employee: 'emp-1' });
      await inn(l).then((p) => p.ctx.close());
      const look = async (name, o, open) => {
        const p = await phone(browser, g.url(l), { visit, ...o });
        await p.card(SEAL).waitFor();
        await settle(p.page);
        if (open) await open(p);
        await see(p, name);
        await p.ctx.close();
      };
      const sheetOf = async (p) => {
        await p.card(SEAL).locator('[data-v="rear"]').click();
        await p.act(SEAL, 'confirm');
        await p.page.locator('.sheet').waitFor();
      };
      const choice = (p) => p.card(SEAL).locator('.opts').scrollIntoViewIfNeeded();
      const correct = (p) => p.act(SEAL, 'correct').then(() => p.page.locator('.sheet').waitFor());
      await look('31-dark', { scheme: 'dark' });
      await look('32-dark-sheet', { scheme: 'dark' }, sheetOf);
      await look('33-arabic', { lang: 'ar' });
      await look('34-arabic-choice', { lang: 'ar' }, choice);
      await look('35-arabic-sheet', { lang: 'ar' }, sheetOf);
      await look('36-arabic-correct', { lang: 'ar' }, correct);
      await look('37-urdu', { lang: 'ur', w: 320, h: 640 }, choice);
      await look('38-hindi', { lang: 'hi' }, choice);
      await look('39-russian-320', { lang: 'ru', w: 320, h: 640 });
      await look('40-russian-320-correct', { lang: 'ru', w: 320, h: 640 }, correct);
      await look('41-long-320', { lang: 'ru', w: 320, h: 640 }, (p) => p.page.evaluate((id) => document.querySelector(`[data-part="${id}"]`).scrollIntoView(), LONG));
      await look('42-desk', { w: 1280, h: 900, touch: false });
      await look('43-language', {}, (p) => p.page.locator('[data-do="lang"]').click());
      const a = await phone(browser, g.url(l), { visit, lang: 'ar' });
      await a.card(SEAL).waitFor();
      check((await a.page.evaluate(() => document.documentElement.dir)) === 'rtl' && (await a.card(SEAL).locator('.what bdi').getAttribute('dir')) === 'ltr', 'Arabic: right to left, the part’s name left to right');
      await a.ctx.close();
      const pin = await phone(browser, g.url(l), { lang: 'ur', w: 320, h: 568 });
      await pin.page.locator('.pad').waitFor();
      check(await pin.page.evaluate(() => document.querySelector('[data-pin]').getBoundingClientRect().bottom <= innerHeight), 'the keys whole on the smallest phone');
      await see(pin, '44-pin-320');
      await pin.ctx.close();
    }
    check(g.store.parts.broken() === undefined, 'the garage’s journal agrees with its seal');
  } catch (e) {
    check(false, `stopped: ${e.message.split('\n').slice(0, 3).join(' ')}`, e.stack?.split('\n').find((x) => /mechanic\.cjs:/.test(x)));
    for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: path.join(OUT, `stopped-${i}.png`) }).catch(() => undefined);
  } finally {
    await browser.close();
    g.close();
  }
  console.log(errors.length ? `\n${errors.length} wrong:\n- ${errors.join('\n- ')}` : `\nall good, ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(errors.length ? 1 : 0);
})();
