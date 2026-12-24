import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, install } from '../src/db/idb/idb';

/*
 * An invented history of 1 500 jobs, read and written by the web app's own services: this database beside `fake-indexeddb`.
 *   cd app && MG_DB=sqlite npx vite-node --config ../mobile/vitest.app.config.mts ../mobile/bench/bench.ts
 *   cd app && MG_DB=fake   npx vite-node --config ../mobile/vitest.app.config.mts ../mobile/bench/bench.ts
 */
const JOBS = Number(process.env.JOBS ?? 1500);
const sqlite = process.env.MG_DB !== 'fake';
const dir = mkdtempSync(join(tmpdir(), 'mg-bench-'));
const file = join(dir, 'garage.db');
let idb: IdbFactory | null = null;
if (sqlite) install((idb = new IdbFactory(openNodeSqlite(file))));
else await import('../../app/node_modules/fake-indexeddb/auto/index.mjs' as string);

const { db: first, GarageDB, setDb, uid } = await import('../../app/src/db/db');
const live = await import('../../app/src/db/db');
const { ensureSeed } = await import('../../app/src/services/seed');
const { checkIn, loadOrderBundle, loadRowBundles } = await import('../../app/src/services/orders');
const { addItem } = await import('../../app/src/services/estimate');
const { approveAll } = await import('../../app/src/services/flow');
const { addPayment, quickInvoice } = await import('../../app/src/services/money');
const { addNote } = await import('../../app/src/services/notes');
first.close();
setDb(new GarageDB('bench'));
const now = () => live.db;

const lines: [string, number][] = [];
async function time(what: string, times: number, fn: (i: number) => Promise<unknown>) {
  const all: number[] = [];
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    await fn(i);
    all.push(performance.now() - t);
  }
  all.sort((a, b) => a - b);
  lines.push([what, all[Math.floor(all.length / 2)]]);
}

process.on('unhandledRejection', (e: any) => (console.error('ERR', e?.name, e?.message, e?.inner, e?.failures?.[0] ?? e), process.exit(1)));
await ensureSeed();
const tables = now().tables;
const before = new Map<string, Set<unknown>>();
for (const t of tables) before.set(t.name, new Set(await t.toCollection().primaryKeys()));

async function job(n: number) {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(30000 + n) }, make: 'Toyota', model: 'Camry', name: `Customer ${n}`, phone: `050 000 ${1000 + (n % 9000)}`, docLanguage: 'en', arrivedNow: true, complaint: 'Oil service' } as never);
  for (let k = 0; k < 6; k++) await addItem(o.id, { kind: k % 2 ? 'part' : 'labor', block: 'A', titleEn: `Line ${n}.${k}`, unitPriceFils: 1000 * (k + 1) } as never);
  await approveAll(o.id);
  await quickInvoice(o.id);
  await addPayment(o.id, { kind: 'payment', amountFils: 500, method: 'cash' } as never);
  await addNote(o.id, { text: `Note ${n}` } as never);
  return o.id;
}

// One whole job made by the services, then the same with other ids, plates and days — so many times as there are jobs.
await job(0);
const mould: [string, string][] = [];
for (const t of tables) {
  if (t.name === 'counters' || t.name === 'syncTombs' || t.name === 'mediaBlobs') continue;
  for (const r of await t.toArray()) if (typeof r.id === 'string' && !before.get(t.name)!.has(r.id)) mould.push([t.name, JSON.stringify(r)]);
}
const ids = [...new Set(mould.flatMap(([, r]) => r.match(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f-]{21}/g) ?? []))].filter((id) => mould.some(([, r]) => r.includes(`"id":"${id}"`)));
const rows = new Map<string, unknown[]>();
const orders: string[] = [];
for (let n = 1; n < JOBS; n++) {
  const fresh = new Map(ids.map((id) => [id, uid()]));
  const day = new Date(Date.UTC(2024, 0, 1) + ((n * 86400e3 * 1000) / JOBS)).toISOString().slice(0, 10);
  for (const [t, text] of mould) {
    let r = text.replace(/\d{4}-\d\d-\d\d(?=T)/g, day).replace(/30000/g, String(30000 + n)).replace(/Customer 0/g, `Customer ${n}`);
    for (const [a, b] of fresh) r = r.replaceAll(a, b);
    const row = JSON.parse(r);
    if (t === 'orders') orders.push(row.id);
    if (!rows.has(t)) rows.set(t, []);
    rows.get(t)!.push(row);
  }
}
const total = [...rows.values()].reduce((s, l) => s + l.length, 0);
await time(`записать историю (${total} записей, хуки приложения)`, 1, () =>
  now().transaction('rw', now().tables, async () => {
    for (const [t, list] of rows) await now().table(t).bulkAdd(list);
  }),
);
await time('закрыть и открыть базу', 3, async () => {
  now().close();
  if (idb) {
    idb.closeFile();
    install((idb = new IdbFactory(openNodeSqlite(file))));
  }
  if (idb) Object.getPrototypeOf(GarageDB).dependencies.indexedDB = idb;
  setDb(new GarageDB('bench'));
  await now().open();
});
await time(`все строки (items, ${(await now().items.count())})`, 7, () => now().items.toArray());
await time(`все заказы (${await now().orders.count()})`, 7, () => now().orders.toArray());
await time(`весь журнал (events, ${await now().events.count()})`, 7, () => now().events.toArray());
await time('строки одного заказа, 200 раз', 5, async (k) => {
  for (let i = 0; i < 200; i++) await now().items.where('orderId').equals(orders[(k * 200 + i * 7) % orders.length]).toArray();
});
await time('запись по id, 200 раз', 5, async (k) => {
  for (let i = 0; i < 200; i++) await now().orders.get(orders[(k * 200 + i * 7) % orders.length]);
});
await time('заказ целиком (loadOrderBundle)', 15, (i) => loadOrderBundle(orders[(i * 37) % orders.length]));
await time('60 карточек доски (loadRowBundles)', 7, async (i) => loadRowBundles((await now().orders.bulkGet(orders.slice(i * 60, i * 60 + 60))) as never));
await time('курсором по 2 000 записей (each)', 5, () => now().events.limit(2000).each(() => {}));
await time('сменить поле у одного заказа', 25, (i) => now().orders.update(orders[i], { mileage: 1000 + i } as never));
await time('modify 500 строк', 3, (i) => now().items.where('orderId').anyOf(orders.slice(i * 90, i * 90 + 84)).modify({ note: `n${i}` } as never));
await time('приёмка, 6 строк, согласие, инвойс, оплата', 7, (i) => job(9000 + i));

console.log(JSON.stringify({ base: sqlite ? 'sqlite' : 'fake', jobs: await now().orders.count(), mb: sqlite ? +(statSync(file).size / 2 ** 20).toFixed(1) : null, ms: Object.fromEntries(lines.map(([w, n]) => [w, +n.toFixed(2)])) }, null, 1));
now().close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
