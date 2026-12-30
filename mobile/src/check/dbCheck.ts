import Dexie, { liveQuery } from 'dexie';
import { File, Paths } from 'expo-file-system';
import { openDatabaseSync } from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';
import { db, GarageDB, setDb } from '../../../app/src/db/db';
import { loadOrderBundle, loadRowBundles } from '../../../app/src/services/orders';
import { openExpoSqlite } from '../db/idb/driverExpo';
import { garageIdb, newFactory, nextTask } from '../platform/install';
import { AppBlob, appBlobs } from '../platform/blob';
import { demoPhoto } from '../platform/demoPhotos';
import { makeHistory, wholeJob, writeHistory } from './history';
import { writeCost } from './writeCost';

/*
 * The database tried where it is to live: real Hermes, real expo-sqlite, the app's own schema, hooks and services. Built in only by CI
 * (EXPO_PUBLIC_CHECK=1): the first start runs this on a file of its own and leaves `check.json`, the next one is the app itself.
 */
export const CHECKING = process.env.EXPO_PUBLIC_CHECK === '1';
export const checkFile = (name: string) => new File(Paths.document, name);
export function report(name: string, what: unknown) {
  const f = checkFile(name);
  f.create({ overwrite: true });
  f.write(JSON.stringify(what, null, 1));
}

const JOBS = Number(process.env.EXPO_PUBLIC_CHECK_JOBS ?? 1500);
const FILE = 'check.db';
const COST = 'cost.db';
const drop = (file: string) => {
  for (const end of ['', '-wal', '-shm']) {
    const f = new File(Paths.document, 'SQLite', file + end);
    if (f.exists) f.delete();
  }
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const round = (n: number) => +n.toFixed(3);

type Later = (fn: () => void) => unknown;
async function turnOf(later: Later, times = 300): Promise<number> {
  const t = performance.now();
  for (let i = 0; i < times; i++) await new Promise<void>((r) => void later(r));
  return round((performance.now() - t) / times);
}

/** What a turn of the queue costs, by each way there is — and whether every microtask of one is over before the next one comes. */
async function turns() {
  const g = globalThis as any;
  const ways: Record<string, Later | undefined> = {
    'setTimeout(0)': (fn) => setTimeout(fn, 0),
    MessageChannel: typeof g.MessageChannel === 'function' ? (fn) => { const c = new g.MessageChannel(); c.port1.onmessage = fn; c.port2.postMessage(0); } : undefined,
    'scheduler, как у базы': nextTask,
    setImmediate: (fn) => setImmediate(fn),
  };
  const out: Record<string, unknown> = {};
  for (const [name, later] of Object.entries(ways)) {
    if (!later) {
      out[name] = null;
      continue;
    }
    const order: string[] = [];
    await new Promise<void>((done) => {
      later(() => (order.push('task 2'), done()));
      let p = Promise.resolve();
      for (let i = 0; i < 20; i++) p = p.then(() => void order.push('m'));
    });
    out[name] = { ms: await turnOf(later), afterMicrotasks: order.indexOf('task 2') === 20 };
  }
  return out;
}

/** What one small statement costs through expo-sqlite: the database asks several of them for a record. */
function statementMs() {
  const sql = openExpoSqlite(() => openDatabaseSync(':memory:'));
  sql.exec('CREATE TABLE t(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID');
  const [add, get] = [sql.prepare('INSERT INTO t(k, v) VALUES(?,?)'), sql.prepare('SELECT v FROM t WHERE k=?')];
  const per = (n: number, fn: (i: number) => unknown) => {
    const t = performance.now();
    for (let i = 0; i < n; i++) fn(i);
    return round((performance.now() - t) / n);
  };
  sql.exec('BEGIN');
  const out = { insert: per(3000, (i) => add.run([`k${i}`, 'value'])), select: per(3000, (i) => get.all([`k${i}`])) };
  sql.exec('COMMIT');
  sql.close();
  return out;
}

export async function dbCheck() {
  const passed: string[] = [];
  const failed: string[] = [];
  const ms: Record<string, number> = {};
  const g = globalThis as any;
  const about: Record<string, unknown> = {
    hermes: g.HermesInternal?.getRuntimeProperties?.(),
    globals: Object.fromEntries(['TextDecoder', 'TextEncoder', 'structuredClone', 'WeakRef', 'MessageChannel', 'BroadcastChannel', 'EventTarget', 'AbortController', 'Response', 'DecompressionStream', 'Intl'].map((n) => [n, typeof g[n] !== 'undefined'])),
    nativePromise: (async () => 0)() instanceof Promise,
  };
  const save = (done: boolean) => report('check.json', { done, ok: done && !failed.length, passed: passed.length, failed, ms, about, names: passed });
  const test = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await Promise.race([fn(), wait(120_000).then(() => Promise.reject(new Error('no answer in 120 s')))]);
      passed.push(name);
    } catch (e: any) {
      failed.push(`${name}: ${e?.name} ${e?.message} ${String(e?.stack ?? '').slice(0, 600)}`);
    }
    save(false);
  };
  const same = (a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  };
  const time = async (what: string, times: number, fn: (i: number) => Promise<unknown>) => {
    const all: number[] = [];
    for (let i = 0; i < times; i++) {
      const t = performance.now();
      await fn(i);
      all.push(performance.now() - t);
    }
    ms[what] = round(all.sort((a, b) => a - b)[times >> 1]);
  };

  save(false);
  about.turns = await turns();
  about.statementMs = statementMs();

  drop(FILE);
  let idb = newFactory(FILE);
  // Dexie keeps what it found at its loading: the check's own file is given to it by hand.
  const use = () => {
    (Dexie as any).dependencies.indexedDB = idb;
    setDb(new GarageDB('check'));
  };
  db.close();
  use();

  await test('запись и чтение', async () => {
    await db.customers.add({ id: 'c1', name: 'Demo «Ünï» 🚗', phone: '+971500000001', createdAt: '2026-01-01T00:00:00.000Z' } as never);
    same((await db.customers.get('c1'))?.name, 'Demo «Ünï» 🚗');
    same((await db.customers.where('phone').equals('+971500000001').primaryKeys()) as unknown, ['c1']);
  });
  await test('откат транзакции с async/await', async () => {
    const before = await db.customers.count();
    const error = await db
      .transaction('rw', db.customers, async () => {
        await db.customers.add({ id: 'c2', name: 'Gone', phone: '1' } as never);
        await db.customers.update('c1', { name: 'Changed' });
        same(await db.customers.count(), before + 1);
        throw new Error('on purpose');
      })
      .then(() => null, (e: Error) => e.message);
    same(error, 'on purpose');
    same([await db.customers.count(), (await db.customers.get('c1'))?.name], [before, 'Demo «Ünï» 🚗']);
  });
  await test('транзакция ждёт внутри себя и не видна снаружи', async () => {
    // Asked for once the first record is in and not committed: the answer is to wait for the whole of it.
    let added = () => {};
    const half = new Promise<void>((r) => (added = r));
    const inside = db.transaction('rw', db.customers, async () => {
      await db.customers.add({ id: 'c3', name: 'Slow', phone: '3' } as never);
      added();
      for (let i = 0; i < 30; i++) await Promise.resolve();
      await db.customers.update('c3', { name: 'Slower' });
    });
    await half;
    const seen = db.customers.get('c3');
    same([(await seen)?.name, await inside], ['Slower', undefined]);
  });
  await test('вложенная транзакция, Promise.all, два дела разом', async () => {
    const add = (id: string) =>
      db.transaction('rw', db.customers, async () => {
        await db.customers.add({ id, name: id, phone: id } as never);
        await db.customers.get(id);
        await db.customers.update(id, { name: `${id}!` });
      });
    const was = await db.customers.count();
    await db.transaction('rw', db.customers, db.vehicles, async () => {
      await Promise.all([add('n1'), db.vehicles.count(), db.customers.get('c1')]);
      await add('n2');
    });
    await Promise.all([add('p1'), add('p2'), db.vehicles.count()]);
    same((await db.customers.bulkGet(['n1', 'n2', 'p1', 'p2'])).map((c) => c?.name), ['n1!', 'n2!', 'p1!', 'p2!']);
    await db.customers.bulkDelete(['n1', 'n2', 'p1', 'p2']);
    same(await db.customers.count(), was);
  });
  await test('liveQuery слышит запись', async () => {
    const got: number[] = [];
    const sub = liveQuery(() => db.customers.count()).subscribe({ next: (n) => got.push(n) });
    for (let i = 0; i < 40 && !got.length; i++) await wait(25);
    await db.customers.add({ id: 'c4', name: 'Heard', phone: '4' } as never);
    for (let i = 0; i < 40 && got.length < 2; i++) await wait(25);
    sub.unsubscribe();
    same(got, [2, 3]);
  });
  await test('фото: байты в базе, читаются по просьбе, живут после записи', async () => {
    const photo = (await demoPhoto('front', '')) as unknown as AppBlob;
    const want = photo.bytesNow();
    await db.mediaBlobs.put({ id: 'm1', blob: photo as never });
    const row = (await db.mediaBlobs.get('m1'))!;
    const kept = row.blob as unknown as AppBlob;
    same([kept instanceof Blob, kept.size, kept.type], [true, want.length, 'image/jpeg']);
    await db.mediaBlobs.delete('m1');
    same(Array.from(new Uint8Array(await kept.arrayBuffer())), Array.from(want));
  });
  await test('записанное — на диске самом, посреди чужой записи тоже (settle)', async () => {
    const said: boolean[] = [idb.settle()];
    await db.mediaBlobs.put({ id: 's1' });
    said.push(idb.settle(), idb.settle());
    await db.transaction('rw', db.mediaBlobs, async () => {
      await db.mediaBlobs.put({ id: 's2' });
      said.push(idb.settle());
      await db.mediaBlobs.delete('s1');
      await db.mediaBlobs.toArray();
    });
    said.push(idb.settle());
    await db.mediaBlobs.delete('s2');
    said.push(idb.settle());
    same(said, said.map(() => true));
  });
  let first = '';
  await test('приёмка, 6 строк, согласие, инвойс, оплата — сервисами приложения', async () => {
    const { ensureSeed } = await import('../../../app/src/services/seed');
    await ensureSeed();
    first = await wholeJob(7);
    const b = (await loadOrderBundle(first))!;
    same([b.items.length, b.invoices.length, b.payments.map((p) => p.amountFils), b.invoices[0].subtotalFils], [6, 1, [500], 21000]);
  });
  await test('подписанное и отправленное не меняется (хуки)', async () => {
    const [inv] = await db.invoices.where('orderId').equals(first).toArray();
    const e = await db.invoices.update(inv.id, { totalFils: 1 } as never).then(() => null, (x: Error) => x.name);
    if (!e) throw new Error('an invoice was changed');
  });
  await test('закрыть файл и открыть заново', async () => {
    const was = await Promise.all(db.tables.map((t) => t.count()));
    db.close();
    idb.closeFile();
    idb = newFactory(FILE);
    use();
    same(await Promise.all(db.tables.map((t) => t.count())), was);
    same((await loadOrderBundle(first))?.items.length, 6);
  });
  let history = new Map<string, unknown[]>();
  await test(`история ${JOBS} заказов: записать, прочитать, замерить`, async () => {
    const { rows, orders, total } = await makeHistory(JOBS);
    about.records = total;
    history = rows;
    await time('записать историю', 1, () => writeHistory(rows));
    await time('закрыть и открыть базу', 3, async () => {
      db.close();
      idb.closeFile();
      idb = newFactory(FILE);
      use();
      await db.open();
    });
    await time('все строки', 5, () => db.items.toArray());
    await time('весь журнал', 5, () => db.events.toArray());
    await time('заказ целиком', 15, (i) => loadOrderBundle(orders[(i * 37) % orders.length]));
    await time('60 карточек доски', 7, async (i) => loadRowBundles((await db.orders.bulkGet(orders.slice(i * 60, i * 60 + 60))) as never));
    await time('сменить поле у заказа', 25, (i) => db.orders.update(orders[i], { mileage: 1000 + i } as never));
    await time('сменить 500 строк (modify)', 3, (i) => db.items.where('orderId').anyOf(orders.slice(i * 90, i * 90 + 84)).modify({ note: `n${i}` } as never));
    await time('приёмка, 6 строк, согласие, инвойс, оплата', 7, (i) => wholeJob(9000 + i));
    same(await db.orders.count(), JOBS + 1 + 7);
    about.fileMb = round(new File(Paths.document, 'SQLite', FILE).size / 2 ** 20);
  });
  // In a file of its own: the journal lets nothing be taken off, so nothing of a trial goes into the database checked here.
  await test('цена записи по частям и первая синхронизация', async () => {
    drop(COST);
    about.write = await writeCost(openExpoSqlite((o) => openDatabaseSync(COST, o)), { blobs: appBlobs, nextTask }, history, JOBS - 1, (k, v) => Storage.setItemSync(k, v));
    drop(COST);
  });
  about.left = { orders: await db.orders.count(), items: await db.items.count(), events: await db.events.count() };
  db.close();
  save(true);
  (Dexie as any).dependencies.indexedDB = garageIdb;
}

/** The start after: what the killed app had written is all there. */
export async function afterRestart(): Promise<{ left: unknown; found: unknown } | null> {
  const f = checkFile('check.json');
  if (!f.exists) return null;
  const { about } = JSON.parse(f.textSync());
  const idb = newFactory(FILE);
  const Own = Dexie as any;
  const d = new Own('check', { indexedDB: idb }) as Dexie;
  await d.open();
  const found = { orders: await d.table('orders').count(), items: await d.table('items').count(), events: await d.table('events').count() };
  d.close();
  idb.closeFile();
  return { left: about.left, found };
}
