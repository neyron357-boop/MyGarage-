/*
 * The labour price list against every labour charge the garage ever made (v1.85, the owner: «очень глубоко изучить цены за оплаты
 * труда которые выставляем, прямо из сервера… хочется полностью довериться приложению»): each job of the garage with its labour
 * priced by the garage itself, priced again by the app's own rules (domain/labourRates.ts) — how often the same, how far off.
 *
 * To be run before any change of the list's prices or rules, and after it: the second must not be worse. The numbers of 16/12/2026
 * (162 jobs): the same 39 %, within 50 AED 68 %, within a fifth 73 %, off by 70 AED on average — about as often as the garage itself
 * charges the same twice for the same work on the same kind of car (40 % · 74 % · 68 %: nothing more is to be had out of the list).
 *
 * Read-only: the base is opened read-only, nothing is written anywhere. The screen gets numbers only; `--off` — the jobs the furthest
 * off too (the job's number, the car, the works, the two prices) — for the garage's computer, never into the repository.
 *
 * On the garage's computer, in app/:  node e2e/labourlive.cjs [папка данных, по умолчанию C:\MyGarage] [--since 2026-11-10] [--off 20]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const esbuild = require('esbuild');

const argv = process.argv.slice(2);
const value = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const DATA = argv.find((a, i) => !a.startsWith('--') && !['--since', '--off'].includes(argv[i - 1])) || process.env.DATA_DIR || (process.platform === 'win32' ? 'C:\\MyGarage' : '/data');
const SINCE = value('--since') ?? '';
const OFF = Number(value('--off')) || 0;

(async () => {
  const { DatabaseSync } = require('node:sqlite');
  const file = path.join(DATA, 'Служебное', 'garage.db');
  if (!fs.existsSync(file)) throw new Error(`нет базы: ${file}`);
  const db = new DatabaseSync(file, { readOnly: true });
  const all = (t) => db.prepare('select data from records where tbl = ? and deleted = 0').all(t).map((r) => JSON.parse(r.data));
  const [orders, items, vehicles, settings] = [all('orders'), all('items'), all('vehicles'), all('settings')];
  db.close();

  // The app's own rules, as they are in this folder now.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-labour-'));
  const out = path.join(dir, 'rules.mjs');
  const src = (f) => JSON.stringify(path.join(__dirname, '..', 'src', 'domain', f));
  await esbuild.build({ stdin: { contents: `export * from ${src('labourRates.ts')}; export { isLabourCharge } from ${src('linePrices.ts')}; export { lineName } from ${src('items.ts')};`, resolveDir: __dirname, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
  const R = await import(pathToFileURL(out).href);

  const own = settings.find((s) => s.labourRates)?.labourRates;
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const byJob = new Map();
  for (const i of items) byJob.set(i.orderId, [...(byJob.get(i.orderId) ?? []), i]);
  const title = (i) => R.lineName((i.titleEn || i.titleRu || '').trim());
  const isCharge = (i) => i.kind === 'labor' && !i.outsource && R.isLabourCharge(i.titleEn || i.titleRu || '');

  const rows = [];
  const seen = new Set();
  let unknown = 0;
  for (const o of orders) {
    const at = o.arrivedAt ?? o.createdAt;
    if (o.stage === 'cancelled' || at < SINCE) continue;
    const lines = (byJob.get(o.id) ?? []).filter((i) => !['declined', 'cancelled'].includes(i.approvalState) && !i.unconfirmed);
    const charges = lines.filter((i) => isCharge(i) && i.unitPriceFils > 0);
    if (!charges.length) continue;
    // (the app's price nobody has looked at yet is no price of the garage's)
    if (charges.some((i) => i.labourGuess && i.unitPriceFils === i.labourGuess.fils && i.approvalState === 'draft' && !i.doneAt)) continue;
    const net = charges.reduce((s, i) => s + i.unitPriceFils * (i.qty || 1), 0) / 100;
    // A job and its copy (the same works at the same price the same day) — once.
    const key = `${o.number}|${net}|${at.slice(0, 10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const part = (i) => ({ title: title(i), qty: i.qty || 1, paid: i.unitPriceFils });
    const parts = lines.filter((i) => i.kind === 'part').map(part);
    const flush = lines.filter((i) => i.kind === 'labor' && !isCharge(i) && i.unitPriceFils > 0 && i.unitPriceFils < 10_000 && R.workOfLine(title(i))?.id === 'flush').map(part);
    const cls = R.labourClassOf(cars.get(o.vehicleId));
    const words = charges.flatMap((i) => R.worksInWords(title(i)));
    let list = R.listPrice(parts.length ? [...parts, ...flush] : words, cls, own);
    if (!list.works.length && words.length) list = R.listPrice(words, cls, own);
    const guess = R.listGuess(list, cls, undefined, 500, false);
    if (!guess) {
      unknown++;
      continue;
    }
    const car = cars.get(o.vehicleId);
    rows.push({ no: o.number, at, cls, car: [car?.make, car?.model].filter(Boolean).join(' '), net, app: guess.fils / 100, works: list.works.map((w) => `${w.id}${w.pieces > 1 ? `×${w.pieces}` : ''}`).join(' ') });
  }
  fs.rmSync(dir, { recursive: true, force: true });

  const say = (name, of) => {
    if (!of.length) return;
    const pct = (f) => `${String(Math.round((of.filter(f).length / of.length) * 100)).padStart(3)} %`;
    const d = (r) => Math.abs(r.app - r.net);
    const ratio = of.map((r) => r.app / r.net).sort((a, b) => a - b)[Math.floor(of.length / 2)];
    console.log(`${name.padEnd(24)} ${String(of.length).padStart(4)}   то же ${pct((r) => d(r) < 1)}   до 50 AED ${pct((r) => d(r) <= 50)}   до 20 % ${pct((r) => d(r) <= r.net * 0.2)}   в среднем мимо на ${Math.round(of.reduce((s, r) => s + d(r), 0) / of.length)} AED   медиана ${ratio.toFixed(2)}`);
  };
  say('все работы', rows);
  for (const [cls, name] of [['car', 'седан'], ['suv', 'SUV, пикап, фургон'], ['big', 'грузовик, автобус'], ['premium', 'премиум']]) say(`  ${name}`, rows.filter((r) => r.cls === cls));
  const month = new Date(Date.now() - 30 * 86_400_000).toISOString();
  say('последние 30 дней', rows.filter((r) => r.at >= month));
  console.log(`прайс не знает работу: ${unknown}`);
  if (OFF) for (const r of [...rows].sort((a, b) => Math.abs(b.app - b.net) - Math.abs(a.app - a.net)).slice(0, OFF)) console.log(`№${r.no} ${r.at.slice(0, 10)} ${r.car} (${r.cls}): было ${r.net}, прайс ${r.app} · ${r.works}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
