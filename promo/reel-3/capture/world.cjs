/*
 * Гараж для части 3: настоящий сервер мастерской (лента владельца, инвойсы, слова уведомления) над вымышленными записями
 * app/e2e/ownerdata.cjs и настоящее приложение владельца (app/dist-site: `node scripts/site.cjs --owner`). Имена, машины, номера,
 * магазины и суммы придуманы; Тимур и его Prado — из части 2 (заказ 359 на 882.00).
 */
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const APP = path.join(__dirname, '..', '..', '..', 'app'), PROMO = path.join(__dirname, '..', '..');
const SITE = path.join(APP, 'dist-site');
const DAY = '2026-12-31';
// Часы сервера и страницы — 17:42 этого дня, когда бы ни снимали.
const real = Date.now.bind(Date), SHIFT = Date.parse(`${DAY}T17:42:00+04:00`) - real();
const RealDate = Date;
global.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(real() + SHIFT); } static now() { return real() + SHIFT; } };
const CARS = { 'toyota-camry': 'reel-1/assets/photos/camry.jpg', 'nissan-patrol': 'reel-1/assets/photos/patrol.jpg', 'honda-accord': 'reel-1/assets/photos/accord.jpg', 'toyota-hilux': 'reel-1/assets/photos/hilux.jpg', 'lexus-lx': 'reel-1/assets/photos/lexus.jpg', 'kia-sportage': 'reel-1/assets/photos/sportage.jpg', 'toyota-land-cruiser-prado': 'reel-2/assets/photos/prado.jpg' };
const photo = (f) => fs.readFileSync(path.join(PROMO, CARS[f.replace(/\.jpg$/, '')] ?? CARS['toyota-camry']));

function records() {
  const file = path.join(APP, 'e2e', 'ownerdata.cjs');
  let js = fs.readFileSync(file, 'utf8');
  const put = (a, b) => { if (!js.includes(a)) throw new Error('нет в ownerdata: ' + a); js = js.split(a).join(b); };
  put('Palm Hill Garage', 'MY GARAGE'); put('PALM HILL AUTO REPAIR GARAGE LLC', 'MY GARAGE'); put('كراج تلة النخيل', 'ماي كراج'); put('+97140000000', '+971500000000');
  put('Industrial Area 4, Dubai', 'Al Quoz Industrial 3, Dubai'); put('المنطقة الصناعية الرابعة، دبي', 'القوز الصناعية 3، دبي');
  put("'Al Noor Auto Spare Parts Trading LLC', 'Falcon Used Parts', 'City Lubricants', 'Star AC Parts'", "'Kite Parts', 'Camel Auto Parts', 'Oasis Lubricants', 'Dune Spares'");
  put('Desert Line Transport LLC', 'Sand Fox Delivery'); put('Blue Palm Laundry LLC', 'Blue Kite Laundry'); put('DEWA bill', 'Water and electricity'); put("'Hamdan'", "'Owner'");
  put("['Toyota', 'Hiace'], ['Hyundai', 'H-1'], ['Mercedes-Benz', 'E-Class']", "['Toyota', 'Hilux'], ['Kia', 'Sportage'], ['Nissan', 'Patrol']"); put("['Mitsubishi', 'Canter']", "['Toyota', 'Hilux']"); put("['Ford', 'Explorer']", "['Lexus', 'LX 570']");
  put('let number = 400;', 'let number = 306;'); put("put('orders', { id: id('o'), number: number++", "put('orders', { id: id('o'), eaglecartNo: number, number: number++"); // (сервер даёт номера ниже 350 только старым заказам)
  const m = { exports: {} }; new Function('module', 'exports', 'require', js)(m, m.exports, require);
  const w = m.exports.records(DAY), t = w.tables, at = (h) => new Date(`${DAY}T${h}:00+04:00`).toISOString();
  // Prado Тимура: купили помпу и термостат, починили, выдали.
  t.customers.push({ id: 'c:timur', name: 'Тимур', type: 'person' });
  t.vehicles.push({ id: 'v:prado', make: 'Toyota', model: 'Prado', year: 2018, customerId: 'c:timur', plate: { emirate: 'DXB', code: 'F', number: '24618' } });
  t.media.push({ id: 'cv-prado', ownerType: 'vehicle', ownerId: 'v:prado', slot: 'cover', kind: 'photo', createdAt: at('10:41') }); w.covers.push(['cv-prado', 'toyota-land-cruiser-prado']);
  t.orders.push({ id: 'o:prado', number: 359, customerId: 'c:timur', vehicleId: 'v:prado', stage: 'closed', createdAt: at('09:14'), arrivedAt: at('10:40'), closedAt: at('17:38'), gross: 88200 });
  const line = (description, kind, gross) => ({ description, kind, qty: 1, unit: 'pcs', unitPriceFils: Math.round(gross / 1.05), net: Math.round(gross / 1.05), vatRateBp: 500, vat: gross - Math.round(gross / 1.05), gross });
  const lines = [line('WATER PUMP', 'part', 39375), line('THERMOSTAT', 'part', 12075), line('LABOUR CHARGES', 'labor', 36750)], sum = (k) => lines.reduce((a, l) => a + l[k], 0);
  t.invoices.push({ ...t.invoices.at(-1), id: 'i-prado', orderId: 'o:prado', number: 'INV-2026-359', issuedAt: at('17:38'), buyer: { name: 'Тимур', phone: '+971500000011' }, lines, subtotalFils: sum('net'), vatFils: sum('vat'), totalFils: sum('gross') });
  const buy = (id, h, shop, name, f) => {
    t.expenses.push({ id, date: DAY, categoryId: 'cat:parts', amountFils: f, vatFils: 0, method: 'cash', createdAt: at(h), vendor: shop, supplierId: t.suppliers.find((s) => s.name === shop).id, orderId: 'o:prado', lines: [{ name, qty: 1 }] });
    t.cashMovements.push({ id: 'm:' + id, at: at(h), direction: 'out', amountFils: f, reason: 'expense', expenseId: id });
    t.media.push({ id: 'ph-' + id, ownerType: 'expense', ownerId: id, slot: 'receipt', kind: 'photo', createdAt: at(h) }); w.photos.push('ph-' + id);
  };
  buy('x-pump', '10:52', 'Kite Parts', 'WATER PUMP', 34000); buy('x-thermo', '11:20', 'Dune Spares', 'THERMOSTAT', 9500);
  // (683 за один масляный фильтр — не цена: та же покупка, другая деталь)
  Object.assign(t.expenses.find((e) => e.date === DAY && e.amountFils === 68300), { lines: [{ name: 'ALTERNATOR', qty: 1 }], vendor: 'Camel Auto Parts', supplierId: t.suppliers.find((s) => s.name === 'Camel Auto Parts').id });
  w.live = [
    ['payments', { id: 'p-timur', orderId: 'o:prado', customerId: 'c:timur', kind: 'payment', method: 'cash', amountFils: 88200, receiptNumber: 'RC-359', receivedAt: at('17:41'), typedAt: at('17:41') }],
    ['cashMovements', { id: 'm:p-timur', at: at('17:41'), direction: 'in', amountFils: 88200, reason: 'payment', paymentId: 'p-timur', orderId: 'o:prado' }],
  ];
  return w;
}

/** Чек на каждую покупку — нарисован: магазин, строки и итог те же, что в записи. */
const slip = (e, i) => {
  const f = (x) => (x / 100).toFixed(2), L = e.lines ?? [{ name: e.note ?? 'GOODS', qty: 1 }], rest = L.slice(1).map((l, k) => ({ ...l, f: (k + 1) * 1500 })), first = { ...L[0], f: e.amountFils - rest.reduce((a, l) => a + l.f, 0) };
  const rows = [first, ...rest].map((l) => `<tr><td>${l.name}</td><td>${l.qty}</td><td>${f(l.f)}</td></tr>`).join(''), vat = e.amountFils - Math.round(e.amountFils / 1.05);
  const [y, m, d] = e.date.split('-'), wood = ['#8b7b69', '#77797c', '#6f7c78', '#93826b'][i % 4];
  return `<body style="margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(120% 90% at 30% 20%,#ffffff40,#00000045),repeating-linear-gradient(${88 + (i % 3)}deg,${wood} 0 90px,color-mix(in srgb,${wood} 92%,#000) 90px 94px)"><div style="zoom:1.42;width:560px;box-sizing:border-box;padding:46px 44px 60px;background:linear-gradient(100deg,#fffefa,#f5f2ea 60%,#fbf9f3);font:600 25px/1.55 'Liberation Mono','Courier New',monospace;color:#26262a;box-shadow:0 26px 60px rgba(0,0,0,.45);transform:rotate(${[-2.2, 1.4, -1, 2][i % 4]}deg);clip-path:polygon(${Array.from({ length: 29 }, (_, k) => `${(k / 28) * 100}% ${k % 2 ? 100 : 98.9}%`).reverse().join(',')},0 0,100% 0)">
<div style="text-align:center;font-size:38px;line-height:1.2">${(e.vendor ?? 'PETROL STATION').toUpperCase()}</div><div style="text-align:center;font-size:21px">TAX INVOICE · DUBAI</div><div style="text-align:center;font-size:19px;margin-top:4px">Cash &amp; credit sales · All parts</div><div style="font-size:21px;margin:20px 0;border-block:2px dashed #777;padding:8px 0;display:flex;justify-content:space-between"><span>No. ${1040 + i * 7}</span><span>${d}/${m}/${y}</span></div>
<style>td{vertical-align:top;padding:3px 0}td:nth-child(2){width:50px;text-align:center}td:last-child{text-align:right;width:120px}</style><table style="margin:26px 0 30px;width:100%;border-collapse:collapse">${rows}</table><div style="border-top:2px dashed #777;margin-top:18px;padding-top:12px;display:flex;justify-content:space-between;font-size:21px"><span>incl. VAT 5%</span><span>${f(vat)}</span></div><div style="display:flex;justify-content:space-between;font-size:40px;font-weight:700;margin-top:6px"><span>TOTAL</span><span>${f(e.amountFils)}</span></div><div style="text-align:center;font-size:21px;margin-top:24px">${e.method === 'cash' ? 'PAID CASH' : e.method === 'credit' ? 'ON ACCOUNT' : 'PAID CARD'} · THANK YOU</div></div>`;
};

async function garage() {
  const src = (f) => import(path.join(APP, '..', 'server', 'src', f));
  const [{ createApi, createPairing }, { loadConfig }, { createOwner }, { createPush }, { createRelay }, { openStore }] = await Promise.all(['api.mjs', 'config.mjs', 'owner.mjs', 'push.mjs', 'relay.mjs', 'store.mjs'].map(src));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promo-owner-')), store = openStore(dir, { keepBackups: 1 });
  const push = createPush({ store, fetchImpl: async () => new Response('', { status: 201 }) });
  let owner; const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async () => new Response('{}'), extra: () => owner?.relayHash() ?? [] });
  owner = createOwner({ store, push, relay, every: 500 });
  const w = records(), all = Object.entries(w.tables).flatMap(([t, rows]) => rows.map((d) => ({ t, k: d.id, d })));
  for (let i = 0; i < all.length; i += 200) store.push('dev', all.slice(i, i + 200));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  const keep = (id, v, type, bytes) => { const tmp = path.join(dir, `f-${id}-${v}.tmp`); fs.writeFileSync(tmp, bytes); store.keepFile(id, v, type, tmp, bytes.length, `${id}${v}`); };
  let i = 0;
  for (const id of w.photos) { const e = w.tables.expenses.find((x) => `ph-${x.id}` === id) ?? { date: DAY, amountFils: 100000, vendor: 'BANK CHEQUE', note: 'CHEQUE' }; await page.setContent(slip(e, i++)); const b = await page.screenshot({ type: 'jpeg', quality: 88 }); for (const v of ['thumb', 'card', 'blob']) keep(id, v, 'image/jpeg', b); }
  await page.setViewportSize({ width: 600, height: 220 }); await page.setContent('<body style="margin:0;background:#fff"><svg width="600" height="220"><path d="M60 150C110 20 150 20 140 120s50 40 80-20 40 10 60 20 60-70 90-30 50 40 150-10" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round"/></svg>');
  const sign = await page.screenshot(); w.signs.forEach((id) => keep(id, 'blob', 'image/png', sign)); await browser.close();
  w.covers.forEach(([id, f]) => ['thumb', 'card'].forEach((v) => keep(id, v, 'image/jpeg', photo(f))));
  const api = http.createServer(createApi({ store, config: loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' }), pairing: createPairing(), log: () => {}, onSeen: () => {}, relay, push, owner }));
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', ttf: 'font/ttf', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p.startsWith('/garage/')) { req.url = req.url.slice(7); return api.emit('request', req, res); }
    if (p.startsWith('/MyGarage-/cars/')) return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(photo(path.basename(p)));
    const f = path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
    if (!f.startsWith(SITE) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${site.address().port}`; owner.start(); const { key } = owner.manage({ do: 'make' }).link;
  return { base, key, w, store, SHIFT, url: `${base}/owner/?server=${encodeURIComponent(`${base}/garage`)}#${key}`, pay: () => store.push('dev', w.live.map(([t, d]) => ({ t, k: d.id, d }))),
    close: () => { owner.stop(); relay.stop(); site.closeAllConnections(); site.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
module.exports = { garage, DAY, SHIFT, SITE };
