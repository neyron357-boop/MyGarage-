/*
 * Съёмка настоящего приложения для ролика. Время страницы замедляется в K раз (часы, таймеры, rAF, CSS-движения), кадры
 * снимаются снимками высокого разрешения со своей виртуальной меткой времени — потом клип играет ровно, как живой экран.
 * Касания пишутся рядом (taps): палец и звук рисует монтаж.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
// Ролик 2 пишет кадры в свою папку: PROMO_BUILD.
const BUILD = process.env.PROMO_BUILD || path.join(__dirname, '..', 'build');
const PHOTOS = path.join(__dirname, '..', 'assets', 'photos');

const shim = () => {
  const R = { date: Date, now: Date.now.bind(Date), perf: performance.now.bind(performance), st: window.setTimeout.bind(window), si: window.setInterval.bind(window), raf: window.requestAnimationFrame.bind(window) };
  let K = 1, r0 = R.perf(), v0 = r0, base = (window.__clock0 ?? 0) + Number(localStorage.getItem('promo.clock') || 0) + R.now() - r0;
  const v = () => v0 + (R.perf() - r0) / K;
  window.__slow = (k) => { v0 = v(); r0 = R.perf(); K = k; };
  window.__v = v;
  window.__jump = (ms) => { base += ms; localStorage.setItem('promo.clock', String(Number(localStorage.getItem('promo.clock') || 0) + ms)); };
  performance.now = () => v();
  const D = R.date;
  window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(base + v()); } static now() { return Math.floor(base + v()); } };
  window.setTimeout = (f, ms = 0, ...a) => R.st(f, ms * K, ...a);
  window.setInterval = (f, ms = 0, ...a) => R.si(f, ms * K, ...a);
  window.requestAnimationFrame = (f) => R.raf(() => f(v()));
  localStorage.setItem('mygarage.feedback', '0');
  localStorage.setItem('mygarage.uiSound', '0');
};

/** Снимки настоящих машин вместо нарисованных «DEMO». */
const COLORS = { '#c3c8d0': 'patrol', '#f4f5f7': 'camry', '#hilux': 'hilux', '#22252b': 'lexus', '#c0392b': 'sportage', '#2f5fb3': 'accord' };

/** clock — который час в мастерской на съёмке, «ЧЧ:ММ» по Дубаю. */
async function open({ dpr = 3, width = 390, height = 844, clock = '10:12' } = {}) {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--force-color-profile=srgb', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, locale: 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: 'light' });
  const day = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  const shift = Date.parse(`${day}T${clock}:00+04:00`) - Date.now();
  await ctx.addInitScript((ms) => { window.__clock0 = ms; }, shift);
  await ctx.addInitScript(shim);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.route('**/promo-photo/*', (r) => r.fulfill({ path: path.join(PHOTOS, r.request().url().split('/').pop() + '.jpg'), contentType: 'image/jpeg' }));
  await page.route('**/src/services/demoPhotos.ts*', async (r) => {
    const res = await r.fetch();
    let js = await res.text();
    js = js.replace(/export (async )?function demoPhoto\(/, 'export $1function __drawn(');
    js += `\nconst __C=${JSON.stringify(COLORS)};export async function demoPhoto(slot,color){if(slot==='dashboard'||!__C[color])return __drawn(slot,color);return (await fetch('/promo-photo/'+__C[color])).blob();}`;
    await r.fulfill({ response: res, body: js });
  });
  await page.route('**/src/services/demo.ts*', async (r) => {
    const res = await r.fetch();
    const js = (await res.text()).replace(/(intake\(debt\.id,\s*)["']#f4f5f7["']/, '$1"#hilux"');
    await r.fulfill({ response: res, body: js });
  });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 54, topMax: 54, bottom: 26, bottomMax: 26, left: 0, right: 0 } }).catch((e) => console.log('safe area:', e.message));
  await cdp.send('Animation.enable');
  return { browser, ctx, page, cdp, errors };
}

async function seed(page) {
  await page.goto(BASE + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.getByText('Демо-данные загружены').first().waitFor({ timeout: 90000 });
  await page.evaluate(seedStory);
}

/** Поверх демо: вымышленная мастерская и прошлый визит Patrol два месяца назад (открытый заказ на него — долой). */
async function seedStory() {
  const { db } = await import('/src/db/db.ts');
  const { saveSettings } = await import('/src/services/settings.ts');
  const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
  const O = await import('/src/services/orders.ts');
  const E = await import('/src/services/estimate.ts');
  const M = await import('/src/services/money.ts');
  await db.customers.toCollection().modify((c) => { if (c.name === 'Иван Петров') { c.preferredChannel = 'whatsapp'; delete c.notes; if (c.phone) c.phone = '+971500000001'; if (c.phones) c.phones = ['+971500000001']; } });
  const icon = await (await fetch('/icon-512.png')).blob();
  const logo = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(icon); });
  await saveSettings({ name: 'MY GARAGE', nameAr: 'ماي كراج', address: 'Al Quoz Industrial 3, Dubai UAE', addressAr: 'القوز الصناعية 3، دبي', phone: '+971500000000', email: 'hello@example.com', trn: '100000000000003', logoDataUrl: logo });
  const car = (await db.vehicles.toArray()).find((v) => v.model === 'Patrol');
  const open = (await db.orders.where('vehicleId').equals(car.id).toArray())[0];
  const customerId = open.customerId;
  // the drawn act photos of that job become the past visit's: the visit moved back, finished and paid
  const back = (h, f) => runAt(addDays(nowIso(), -h / 24), f);
  const past = await back(24 * 63, () => O.createOrder({ customerId, vehicleId: car.id, complaint: 'ТО', arrivedNow: true }));
  await back(24 * 63 - 1, async () => {
    const tpl = await db.jobTemplates.where('code').equals('oil_service').first();
    if (tpl) await E.addTemplate(past.id, tpl.id);
    const v = await E.sendVersion(past.id, { via: 'in_person' });
    await E.recordDecisions(v.id, v.items.map((i) => ({ itemId: i.itemId, decision: 'approve' })), 'in_person');
    for (const s of ['in_progress']) await O.changeStage(past.id, s).catch((e) => console.log('stage', s, String(e)));
    for (const i of await db.items.where('orderId').equals(past.id).toArray()) if (i.approvalState === 'approved' && !i.done) await E.setDone(i.id, true);
    await M.issueInvoice(past.id);
    const b = await O.loadOrderBundle(past.id);
    await M.addPayment(past.id, { kind: 'payment', method: 'cash', amountFils: O.bundleAmountDue(b) });
  });
  const I = await import('/src/services/inspections.ts');
  const act = await I.getOrCreateInspection(past.id, 'intake');
  for (const slot of ['front', 'left']) await I.addInspectionPhoto(act.id, slot, await (await fetch('/promo-photo/patrol')).blob()).catch((e) => console.log('photo', String(e)));
  await O.changeStage(past.id, 'closed').catch((e) => console.log('close', String(e)));
  await O.deleteJob(open.id, { withRecords: true });
  window.__car = car.id;
}

/** Снимок страницы ×3 — строго по одному: два сразу (кадр записи и отдельный снимок) сбивают размеры, и приложение становится видом ПК. */
const grab = ({ page, cdp }, o) => (cdp.queue = (cdp.queue ?? Promise.resolve()).then(() => cdp.send('Page.captureScreenshot', { ...o, clip: { x: 0, y: 0, ...page.viewportSize(), scale: 3 } })));
async function snap(o, file) {
  const { data } = await grab(o, { format: 'png' });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

function recorder({ page, cdp }, name, K = 12) {
  const dir = path.join(BUILD, 'clips', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const frames = [], taps = [], marks = {};
  let on = false, loop, t0 = 0;
  const vnow = () => page.evaluate(() => window.__v());
  const start = async () => {
    await page.evaluate((k) => window.__slow(k), K);
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / K });
    t0 = await vnow();
    on = true;
    loop = (async () => {
      let n = 0;
      while (on) {
        const t = await vnow().catch(() => null);
        if (t === null) continue;
        const { data } = await grab({ page, cdp }, { format: 'jpeg', quality: 92, optimizeForSpeed: true }); // ×3: без масштаба снимок — в точках CSS, 390×844, и при наезде камеры мягкий
        const f = `${String(n++).padStart(5, '0')}.jpg`;
        fs.writeFileSync(path.join(dir, f), Buffer.from(data, 'base64'));
        frames.push([Math.round(t - t0), f]);
      }
    })();
  };
  const stop = async () => {
    on = false;
    await loop;
    await page.evaluate(() => window.__slow(1));
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
    fs.writeFileSync(path.join(dir, 'clip.json'), JSON.stringify({ name, ms: frames.at(-1)?.[0], frames, taps, marks }));
    console.log(name, 'frames', frames.length, 'virtual ms', frames.at(-1)?.[0], 'gap', Math.round((frames.at(-1)?.[0] || 0) / frames.length));
  };
  const at = async () => Math.round((await vnow()) - t0);
  /** Ждать виртуальные мс. */
  const wait = (ms) => page.waitForTimeout(ms * K);
  const mark = async (n) => (marks[n] = await at());
  const box = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  /** Палец появляется за ~180 мс до касания; касание — настоящее. */
  const tap = async (loc, { dx = 0, dy = 0, lead = 260, hold = 70, raw, slow = true } = {}) => {
    const p = raw || (await box(loc));
    const x = p.x + dx, y = p.y + dy;
    await wait(lead);
    taps.push({ t: await at(), x, y });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (slow) await wait(hold);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const swipe = async (from, to, ms = 600, ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2)) => {
    const s = { t: await at(), x: from.x, y: from.y, path: [] };
    taps.push(s);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
    const begin = await vnow();
    for (;;) {
      const u = Math.min(1, ((await vnow()) - begin) / ms), e = ease(u);
      const x = from.x + (to.x - from.x) * e, y = from.y + (to.y - from.y) * e;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
      s.path.push([await at(), x, y]);
      if (u >= 1) break;
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  return { start, stop, wait, tap, swipe, mark, at, K, box };
}
/** Новый заказ Ивана на Patrol — сразу в нужном состоянии (сцены снимаются порознь). upto: open · mark · lines · sent · agreed · paid */
async function newJob(page, upto = 'open') {
  return page.evaluate(async (upto) => {
    const at = ['open', 'mark', 'lines', 'sent', 'agreed', 'paid'].indexOf(upto);
    const { db } = await import('/src/db/db.ts');
    const O = await import('/src/services/orders.ts');
    const E = await import('/src/services/estimate.ts');
    const I = await import('/src/services/inspections.ts');
    const M = await import('/src/services/money.ts');
    const car = (await db.vehicles.toArray()).find((v) => v.model === 'Patrol');
    const last = (await db.orders.where('vehicleId').equals(car.id).toArray())[0];
    const o = await O.createOrder({ customerId: last.customerId, vehicleId: car.id, complaint: 'Скрип при торможении', arrivedNow: true });
    const blob = async (n) => (await fetch('/promo-photo/' + n)).blob();
    const act = await I.getOrCreateInspection(o.id, 'intake');
    await I.addInspectionPhoto(act.id, 'front', await blob('patrol')).catch((e) => console.log('photo', String(e)));
    if (at >= 1) {
      window.__jump(3 * 60e3); // 10:15 — обход, царапина и её снимок
      const mark = await I.addDamageMark(act.id, { type: 'scratch', view: 'left', x: 0.2, y: 0.52 });
      await I.addMarkPhoto(mark.id, await blob('scratch'));
    }
    if (at >= 2) {
      window.__jump(16 * 60e3); // 10:31 — смета
      const tpl = await db.jobTemplates.where('code').equals('brake_pads_front').first();
      await E.addTemplate(o.id, tpl.id);
      for (const i of await db.items.where('orderId').equals(o.id).toArray()) { if (i.kind === 'part') await E.updateItem(i.id, { costPriceFils: 13000 }); if (/SKIMMING/i.test(i.titleEn || '')) await E.removeItem(i.id); }
    }
    if (at >= 3) {
      const v = await E.sendVersion(o.id, { via: 'whatsapp' });
      if (at >= 4) await E.recordDecisions(v.id, v.items.map((i) => ({ itemId: i.itemId, decision: 'approve' })), 'messenger');
    }
    if (at >= 5) {
      await M.issueInvoice(o.id);
      const b = await O.loadOrderBundle(o.id);
      await M.addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: O.bundleAmountDue(b) });
    }
    return o.id;
  }, upto);
}
const CSS = `.screen *{overflow-wrap:normal!important;word-break:normal!important}
.zam-says{display:none!important}
.mantine-Notifications-root{display:none!important}
.jc-full,.jc-top,.jc-foot,.jc-main,.jc-stage,.jc-panel{max-width:390px!important;box-sizing:border-box}
.jc-top>*{min-width:0}.jc-top>.jc-pdf,.jc-top>.jc-close{flex:none}
.jc-views .mantine-SegmentedControl-label{padding-inline:2px!important;font-size:11.5px!important;letter-spacing:-.02em}`;
module.exports = { snap, newJob, CSS, open, seed, recorder, shim, BASE, PHOTOS };
