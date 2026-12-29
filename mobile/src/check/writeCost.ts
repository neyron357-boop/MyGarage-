import Dexie from 'dexie';
import { db, GarageDB, setDb } from '../../../app/src/db/db';
import { markRemote } from '../../../app/src/db/syncHooks';
import { applyChanges, type Change } from '../../../app/src/services/sync/engine';
import { pack } from '../db/idb/clone';
import { IdbFactory, type IdbOptions } from '../db/idb/idb';
import { indexTexts } from '../db/idb/keys';
import type { SqlDatabase } from '../db/idb/sql';

/*
 * Where the time of writing goes, part by part (portion 2б): in the app itself (dbCheck.ts) and on a computer (bench/write.ts) — the same
 * way before a change and after it. Everything is written into databases of its own, in a file of its own.
 */
const round = (n: number) => +n.toFixed(4);

/** The same SQLite, its time and the tasks of the queue counted. */
function metered(sql: SqlDatabase, o: IdbOptions) {
  const spent = { sql: 0, statements: 0, tasks: 0 };
  const count = <T>(fn: () => T): T => {
    const t = performance.now();
    try {
      return fn();
    } finally {
      spent.sql += performance.now() - t;
      spent.statements++;
    }
  };
  const idb = new IdbFactory(
    {
      exec: (text) => count(() => sql.exec(text)),
      prepare(text) {
        const st = sql.prepare(text);
        return { run: (p) => count(() => st.run(p)), all: (p) => count(() => st.all(p)) };
      },
      close: () => sql.close(),
    },
    { ...o, nextTask: o.nextTask && ((fn) => (spent.tasks++, o.nextTask!(fn))) },
  );
  return { idb, spent };
}

/** The history as the server gives it to a device that starts from nothing: job after job, the tables mixed, a thousand a page. */
export function pagesOf(rows: Map<string, unknown[]>, jobs: number): Change[][] {
  const all: Change[] = [];
  const parts = [...rows].map(([t, list]) => ({ t, list: list as Record<string, unknown>[], each: list.length / jobs }));
  for (let n = 0; n < jobs; n++)
    for (const { t, list, each } of parts)
      for (const { _t, ...d } of list.slice(n * each, (n + 1) * each)) all.push({ t, k: String(d.id), d });
  const pages: Change[][] = [];
  for (let i = 0; i < all.length; i += 1000) pages.push(all.slice(i, i + 1000));
  return pages;
}

export async function writeCost(sql: SqlDatabase, o: IdbOptions, rows: Map<string, unknown[]>, jobs: number) {
  const { idb, spent } = metered(sql, o);
  const Own = Dexie as unknown as { dependencies: { indexedDB: unknown } };
  const [was, wasIdb] = [db, Own.dependencies.indexedDB];
  const out: Record<string, unknown> = {};
  /** Milliseconds a record: all of it, of it in SQLite; the statements and the tasks of the queue a record. */
  const cost = async (what: string, n: number, fn: () => unknown) => {
    Object.assign(spent, { sql: 0, statements: 0, tasks: 0 });
    const t = performance.now();
    await fn();
    const all = performance.now() - t;
    out[what] = { n, totalMs: Math.round(all), ms: round(all / n), sqlMs: round(spent.sql / n), statements: round(spent.statements / n), tasks: round(spent.tasks / n) };
  };
  try {
    Own.dependencies.indexedDB = idb;
    setDb(new GarageDB('cost'));
    await db.open();

    const store = globalThis.localStorage as Storage | undefined;
    if (store) {
      await cost('localStorage.setItem', 1000, () => {
        for (let i = 0; i < 1000; i++) store.setItem('check.cost', String(i));
      });
      store.removeItem('check.cost');
    }

    // One table, the same records and indexes: without the app's hooks; with them, as brought by the server (no stamp); with them, as made here.
    const events = rows.get('events') as Record<string, unknown>[];
    const some = (from: string) => events.slice(0, 4000).map((r) => ({ ...r, id: `${from}${r.id}` }));
    const { primKey, indexes } = db.events.schema;
    const plain = new Dexie('plain', { indexedDB: idb as never, cache: 'disabled' });
    plain.version(1).stores({ events: [primKey, ...indexes].map((x) => x.src).join(', ') });
    await plain.open();
    const [a, b, c] = [some('a'), some('b'), some('c')];
    const paths = indexes.map((x) => x.keyPath);
    await cost('events: упаковать и найти ключи индексов', a.length, () => {
      for (const r of a) {
        pack(r, o.blobs ?? { is: (_v): _v is never => false, read: undefined as never, make: undefined as never });
        for (const p of paths) indexTexts(r, p as string, false);
      }
    });
    await cost('events: bulkAdd без хуков', a.length, () => plain.table('events').bulkAdd(a));
    plain.close();
    await cost('events: bulkAdd с хуками, как с сервера', b.length, () =>
      db.transaction('rw', db.events, async () => {
        markRemote(Dexie.currentTransaction);
        await db.events.bulkAdd(b as never);
      }),
    );
    await cost('events: bulkAdd с хуками, как здесь', c.length, () => db.events.bulkAdd(c as never));

    // The first sync: the very function that writes what the server sends (services/sync/engine.ts), page by page.
    const pages = pagesOf(rows, jobs);
    const total = pages.reduce((n, p) => n + p.length, 0);
    const few = pages.slice(0, 10);
    const bring = async (list: Change[][]) => {
      for (const p of list) await applyChanges(p);
    };
    await cost('синхронизация: вся история с нуля', total, () => bring(pages));
    out.counts = Object.fromEntries(await Promise.all([...rows.keys()].map(async (t) => [t, (await db.table(t).count()) === rows.get(t)!.length + (t === 'events' ? 8000 : 0)])));
    await cost('синхронизация: те же записи ещё раз', few.length * 1000, () => bring(few));
    await cost('синхронизация: 10 000 изменённых записей', few.length * 1000, () => bring(few.map((p) => p.map((x) => ({ ...x, d: { ...x.d, checkNote: 'changed' } })))));
    await cost('синхронизация: по одному изменению, 200 раз', 200, () => bring(few[0].slice(0, 200).map((x) => [{ ...x, d: { ...x.d, checkNote: 'one' } }])));
    // The parts of a record of a sync alone, in one transaction.
    const items = (rows.get('items') as { id: string }[]).slice(0, 4000);
    await cost('items: get по одному в транзакции', items.length, () =>
      db.transaction('rw', db.items, async () => {
        markRemote(Dexie.currentTransaction);
        for (const r of items) await db.items.get(r.id);
      }),
    );
    await cost('items: put по одному в транзакции', items.length, () =>
      db.transaction('rw', db.items, async () => {
        markRemote(Dexie.currentTransaction);
        for (const r of items) await db.items.put({ ...r, note: 'x' } as never);
      }),
    );
    await cost('items: bulkPut в транзакции', items.length, () =>
      db.transaction('rw', db.items, async () => {
        markRemote(Dexie.currentTransaction);
        await db.items.bulkPut(items.map((r) => ({ ...r, note: 'y' })) as never);
      }),
    );
  } finally {
    db.close();
    idb.closeFile();
    Own.dependencies.indexedDB = wasIdb;
    setDb(was);
  }
  return out;
}
