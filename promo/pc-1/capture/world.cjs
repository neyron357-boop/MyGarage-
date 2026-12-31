/*
 * Съёмка ПК и телефона сразу: два настоящих приложения и настоящий сервер мастерской (server/src/main.mjs) на пустой базе здесь же.
 * Синхронизация не разыграна. Время обеих страниц замедлено одинаково (K), кадры обоих устройств — по одним часам.
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const { shim, BASE, newJob } = require('../../reel-1/capture/rec.cjs');
const BUILD = process.env.PROMO_BUILD || path.join(__dirname, '..', 'build');
const REPO = path.join(__dirname, '..', '..', '..');
const PHOTO = (n) => ['pc-1', 'reel-1', 'reel-2'].map((r) => path.join(REPO, 'promo', r, 'assets', 'photos', n + '.jpg')).find((f) => fs.existsSync(f));

/** Сервер на пустой папке; наружу ничего не оставляет (RELAY_URL пуст, туннеля нет). */
async function server(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-promo-'));
  const child = spawn('node', [path.join(REPO, 'server/src/main.mjs')], { env: { ...process.env, DATA_DIR: dir, PORT: port, ADMIN_PORT: port + 1, RELAY_URL: '', TUNNEL_EXE: '', WA_PORT: port + 2, ALLOWED_ORIGINS: 'http://localhost:5173' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 200)); }
  const code = async () => (await (await fetch(`http://127.0.0.1:${port + 1}/code`, { method: 'POST' })).json()).code;
  return { url: `http://localhost:${port}`, code, stop: () => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

async function device(kind, { clock = '10:12', scheme = 'light', width = 1440, height = 900 } = {}) {
  const pc = kind === 'pc';
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--force-color-profile=srgb', ...(pc ? [] : ['--hide-scrollbars'])] });
  const ctx = await browser.newContext({ viewport: pc ? { width, height } : { width: 390, height: 844 }, deviceScaleFactor: pc ? 2 : 3, ...(pc ? {} : { hasTouch: true, isMobile: true }), locale: 'ru-RU', timezoneId: 'Asia/Dubai', colorScheme: scheme });
  const day = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  await ctx.addInitScript((ms) => { window.__clock0 = ms; }, Date.parse(`${day}T${clock}:00+04:00`) - Date.now());
  await ctx.addInitScript(shim);
  await ctx.addInitScript(() => { localStorage.setItem('mygarage.swipeHint', '1'); localStorage.setItem('mygarage.lang', 'ru'); });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(70000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.route('**/promo-photo/*', (r) => r.fulfill({ path: PHOTO(r.request().url().split('/').pop()), contentType: 'image/jpeg' }));
  const cdp = await ctx.newCDPSession(page);
  if (!pc) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 54, topMax: 54, bottom: 26, bottomMax: 26, left: 0, right: 0 } }).catch(() => {});
  await cdp.send('Animation.enable');
  await page.goto(BASE + '#/'); await page.waitForTimeout(1500);
  return { kind, browser, ctx, page, cdp, errors, scale: pc ? 2 : 3 };
}

/** Придуманная мастерская: пять машин в разных шагах, Patrol Ивана — прошлым визитом. */
const garage = (page) => page.evaluate(async () => {
  const { db } = await import('/src/db/db.ts');
  const { ensureSeed } = await import('/src/services/seed.ts');
  const { saveSettings } = await import('/src/services/settings.ts');
  const { checkIn, changeStage } = await import('/src/services/orders.ts');
  const { addItem, setDone, sendVersion } = await import('/src/services/estimate.ts');
  const { approveAll } = await import('/src/services/flow.ts');
  const { addPayment, issueInvoice } = await import('/src/services/money.ts');
  const { setCover } = await import('/src/services/cover.ts');
  const { runAt, addDays, nowIso } = await import('/src/domain/dates.ts');
  const O = await import('/src/services/orders.ts');
  await ensureSeed();
  const logo = await new Promise(async (ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(await (await fetch('/icon-512.png')).blob()); });
  await saveSettings({ name: 'MY GARAGE', address: 'Al Quoz Industrial 3, Dubai UAE', phone: '+971500000000', logoDataUrl: logo });
  const pic = async (n) => (await fetch('/promo-photo/' + n)).blob();
  const RU = { 'OIL SERVICE': 'ЗАМЕНА МАСЛА', 'AC REPAIR': 'РЕМОНТ КОНДИЦИОНЕРА', 'CABIN FILTER': 'САЛОННЫЙ ФИЛЬТР', 'CLUTCH KIT': 'КОМПЛЕКТ СЦЕПЛЕНИЯ', 'LABOUR CHARGES': 'ОПЛАТА ТРУДА', 'SPARK PLUGS': 'СВЕЧИ ЗАЖИГАНИЯ', 'WATER PUMP': 'ПОМПА', THERMOSTAT: 'ТЕРМОСТАТ', 'BRAKE DISCS': 'ТОРМОЗНЫЕ ДИСКИ', RADIATOR: 'РАДИАТОР' };
  const job = (ago, name, phone, make, model, year, plate, photo, lines, how) => runAt(addDays(nowIso(), -ago / 24), async () => {
    const j = await checkIn({ plate, make, model, year, docLanguage: 'ru', complaint: '', arrivedNow: true, name, phone });
    const made = [];
    for (const [kind, titleEn, unitPriceFils] of lines) made.push(await addItem(j.id, { kind, block: 'A', titleEn, titleRu: RU[titleEn], qty: 1, ...(unitPriceFils ? { unitPriceFils } : {}) }));
    if (photo) await setCover(j.vehicleId, await pic(photo), j.id);
    if (how === 'sent') await sendVersion(j.id, { via: 'whatsapp' });
    if (how === 'work' || how === 'done' || how === 'past') { await approveAll(j.id); await changeStage(j.id, 'in_progress').catch(() => {}); }
    if (how === 'done' || how === 'past') for (const i of made) if (i?.id) await setDone(i.id, true).catch(() => {});
    if (how === 'past') { await issueInvoice(j.id); await addPayment(j.id, { kind: 'payment', method: 'cash', amountFils: O.bundleAmountDue(await O.loadOrderBundle(j.id)) }); await changeStage(j.id, 'closed').catch(() => {}); }
    return j.id;
  });
  await db.settings.update('main', { cashStartFils: 70600 });
  const ids = {};
  ids.past = await job(24 * 63, 'Иван', '+971500000001', 'Nissan', 'Patrol', 2016, { emirate: 'SHJ', code: '3', number: '45678' }, 'patrol', [['labor', 'OIL SERVICE', 28000]], 'past');
  ids.accord = await job(49, 'Олег', '+971500000045', 'Honda', 'Accord', 2018, { emirate: 'DXB', code: 'K', number: '71204' }, 'accord', [['part', 'RADIATOR', 52000], ['labor', 'LABOUR CHARGES', 25000]], 'work');
  ids.sportage = await job(30, 'Елена', '+971500000043', 'Kia', 'Sportage', 2020, { emirate: 'DXB', code: 'W', number: '18360' }, 'sportage', [['part', 'BRAKE DISCS', 48000], ['labor', 'LABOUR CHARGES', 20000]], 'work');
  ids.lexus = await job(27, 'Мария', '+971500000041', 'Lexus', 'RX350', 2017, { emirate: 'DXB', code: 'R', number: '58204' }, 'lexus', [['labor', 'AC REPAIR', 64000], ['part', 'CABIN FILTER', 9000]], 'done');
  ids.hilux = await job(22, 'Сергей', '+971500000013', 'Toyota', 'Hilux', 2015, { emirate: 'AJM', code: 'B', number: '30715' }, 'hilux', [['part', 'CLUTCH KIT', 120000], ['labor', 'LABOUR CHARGES', 60000]], 'work');
  ids.camry = await job(3, 'Анна', '+971500000012', 'Toyota', 'Camry', 2019, { emirate: 'DXB', code: 'M', number: '40627' }, 'camry', [['part', 'SPARK PLUGS', 32000], ['labor', 'LABOUR CHARGES', 18000]], 'sent');
  ids.prado = await job(1.5, 'Тимур', '+971500000011', 'Toyota', 'Prado', 2018, { emirate: 'DXB', code: 'F', number: '24618' }, 'prado', [['part', 'WATER PUMP', 37500], ['part', 'THERMOSTAT', 11500], ['labor', 'LABOUR CHARGES', 35000]], 'work');
  return ids;
});

/** Связать: ПК — главный, телефон берёт всё с сервера. */
const pair = async (d, s, how, name) => { const code = (await s.code()); return d.page.evaluate(async ([url, code, how, name]) => {
  const e = await import('/src/services/sync/engine.ts');
  await e.finishPairing(await e.pairDevice(url, code, name), how); await e.syncNow();
}, [s.url, code, how, name]); };

const HIDE = `.zam-says{display:none!important}`;
async function world({ port = 8900, clock = '10:12', phone = true, before, pcSize } = {}) {
  const s = await server(port), pc = await device('pc', { clock, ...pcSize });
  const ids = await garage(pc.page); await before?.(pc, ids);
  await pair(pc, s, 'main', 'ПК мастерской');
  const o = { s, pc, ids, base: BASE };
  if (phone) { o.phone = await device('phone', { clock }); await pair(o.phone, s, 'take', 'iPhone'); await o.phone.page.waitForTimeout(1500); }
  for (const d of [pc, o.phone].filter(Boolean)) { await d.page.goto(BASE + '#/'); await d.page.reload(); await d.page.addStyleTag({ content: HIDE }); }
  await pc.page.waitForTimeout(2500);
  o.close = async () => { await pc.browser.close(); await o.phone?.browser.close(); s.stop(); };
  return o;
}
module.exports = { world, server, device, garage, pair, BUILD, BASE, REPO, PHOTO, HIDE };
