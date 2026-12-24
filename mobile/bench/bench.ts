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

const { db: first, GarageDB, setDb } = await import('../../app/src/db/db');
const live = await import('../../app/src/db/db');
const { loadOrderBundle, loadRowBundles } = await import('../../app/src/services/orders');
const { makeHistory, wholeJob, writeHistory } = await import('../src/check/history');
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
const { rows, orders, total } = await makeHistory(JOBS);
await time(`записать историю (${total} записей, хуки приложения)`, 1, () => writeHistory(rows));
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
await time('приёмка, 6 строк, согласие, инвойс, оплата', 7, (i) => wholeJob(9000 + i));

console.log(JSON.stringify({ base: sqlite ? 'sqlite' : 'fake', jobs: await now().orders.count(), mb: sqlite ? +(statSync(file).size / 2 ** 20).toFixed(1) : null, ms: Object.fromEntries(lines.map(([w, n]) => [w, +n.toFixed(2)])) }, null, 1));
now().close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
