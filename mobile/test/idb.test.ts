import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Dexie, liveQuery } from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { pack, standardBlobs, unpack } from '../src/db/idb/clone';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, IdbObjectStore, type IdbOptions } from '../src/db/idb/idb';
import { compareKeys, IdbKeyRange, needKey, textKey } from '../src/db/idb/keys';

const dirs: string[] = [];
const newFile = () => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-idb-'));
  dirs.push(dir);
  return join(dir, 'garage.db');
};
const open = (file = newFile(), o?: IdbOptions) => new IdbFactory(openNodeSqlite(file), o);
const dexie = (idb: IdbFactory, name = 'garage') => new Dexie(name, { indexedDB: idb as never, IDBKeyRange: IdbKeyRange as never, cache: 'disabled' });
const told = <T = any>(req: { onsuccess: unknown; onerror: unknown; result: T; error: Error | null }) =>
  new Promise<T>((ok, no) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
const task = () => new Promise((go) => setImmediate(go));
/** A database with one store, by the bare IndexedDB. */
async function bare(idb: IdbFactory, make: (s: IdbObjectStore) => void = () => {}, o: object = { keyPath: 'id' }) {
  const req = idb.open('bare', 1);
  req.onupgradeneeded = () => make(req.result.createObjectStore('s', o));
  return told(req);
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('keys', () => {
  const inOrder: any[] = [
    -Infinity, -1e300, -2.5, -1, -Number.MIN_VALUE, 0, Number.MIN_VALUE, 0.1, 1, 2, 10, 2 ** 53, 1e300, Infinity,
    new Date(-5), new Date(0), new Date('2026-12-24'),
    '', '\u0000', '\u0000\u0000', '\u0001', '\u0002', '\u0003', ' ', '1', '10', '2', 'A', 'a', 'a\u0000', 'a\u0001', 'a ', 'aa', 'ab', 'я', '\uD7FE', '\uD7FF', '\uD83D', '😀', '😀a', '\uE000', '\uFFFF', '\uFFFF\uFFFF',
    new Uint8Array([]).buffer, new Uint8Array([0]).buffer, new Uint8Array([0, 0]).buffer, new Uint8Array([1]).buffer, new Uint8Array([255]).buffer,
    [], [-1], [1], [1, 'a'], [1, 'a', 0], [1, 'a\u0000'], [1, 'b'], [2], [new Date(0)], ['a'], ['a', 'b'], ['a\u0000'], ['ab'], [[]], [[], 1], [[1]], [['a']],
  ];

  it('stand in SQLite in the very order of IndexedDB, and come back as they were', async () => {
    const texts = inOrder.map(needKey);
    for (let i = 1; i < texts.length; i++) {
      expect(texts[i - 1] < texts[i], `${i}: ${String(inOrder[i])}`).toBe(true);
      expect(Buffer.compare(Buffer.from(texts[i - 1]), Buffer.from(texts[i]))).toBe(-1);
    }
    expect(texts.map(textKey)).toEqual(inOrder);
    expect(compareKeys(-0, 0)).toBe(0);
    const db = await bare(open(), undefined, {});
    const s = db.transaction('s', 'readwrite').objectStore('s');
    for (const k of [...inOrder].reverse()) s.put(1, k);
    expect(await told(s.getAllKeys())).toEqual(inOrder);
  });

  it('are refused when they are none', () => {
    const loop: unknown[] = [];
    loop.push(loop);
    for (const v of [undefined, null, true, NaN, {}, new Date(NaN), [1, undefined], [, 1], loop, () => 1]) expect(() => needKey(v)).toThrow(expect.objectContaining({ name: 'DataError' }));
  });
});

describe('values', () => {
  const back = (v: unknown) => {
    const p = pack(v, standardBlobs);
    return unpack(p.text, (i) => (p.refs[i] as { bytes: Uint8Array }).bytes, (i) => (p.refs[i] as { blob: Blob }).blob);
  };

  it('come back as the structured clone has them', () => {
    class Car {
      a = 1;
      toJSON() {
        return 'no';
      }
    }
    const sparse = [1, , 3];
    const v = {
      u: undefined, list: [undefined, null, 1], sparse, nan: NaN, inf: -Infinity, zero: -0, big: 12n, at: new Date(5), no: new Date(NaN), re: /a+/gi,
      map: new Map<unknown, unknown>([[{ k: 1 }, new Set([1, 'a'])], [undefined, new Date(1)]]), $: 'dollar', deep: { $: 'u' }, bytes: new Uint8Array([1, 2, 3]), floats: new Float64Array([1.5]), buf: new Uint8Array([9]).buffer,
      car: new Car(), err: new TypeError('x'), text: '\u0000\uD83D😀"\\', '1': 1,
    };
    expect(back(v)).toStrictEqual(structuredClone(v));
    expect(Object.keys(back({ a: undefined }) as object)).toEqual(['a']);
    expect(pack({ a: [1, { b: 'x' }], c: null }, standardBlobs).text).toBe('{"a":[1,{"b":"x"}],"c":null}');
  });

  it('keep loops and one object met twice; refuse what cannot be cloned', () => {
    const v: any = { list: [new Date(1)], one: { x: undefined } };
    v.self = v;
    v.two = v.one;
    v.map = new Map([[v.list, v.one]]);
    const b = back(v) as any;
    expect(b.self).toBe(b);
    expect(b.two).toBe(b.one);
    expect(b.map.get(b.list)).toBe(b.one);
    for (const bad of [() => 1, Symbol('s'), { f() {} }, Promise.resolve()]) expect(() => pack(bad, standardBlobs)).toThrow(expect.objectContaining({ name: 'DataCloneError' }));
  });

  it('are taken when put, not when written; each reading is a copy of its own', async () => {
    const db = await bare(open());
    const s = db.transaction('s', 'readwrite').objectStore('s');
    const row = { id: 1, a: [1], bytes: new Uint8Array([1]) };
    s.put(row);
    row.a.push(2);
    row.bytes[0] = 9;
    const [x, y] = await Promise.all([told(s.get(1)), told(s.get(1))]);
    expect(x).toEqual({ id: 1, a: [1], bytes: new Uint8Array([1]) });
    expect(x.a).not.toBe(y.a);
  });
});

describe('transactions', () => {
  it('live while something is asked — through any number of microtasks — and end by themselves', async () => {
    const db = await bare(open());
    const tx = db.transaction('s', 'readwrite');
    const s = tx.objectStore('s');
    let done = false;
    tx.oncomplete = () => (done = true);
    await told(s.put({ id: 1 }));
    for (let i = 0; i < 200; i++) await null;
    await told(s.put({ id: 2 }));
    expect(done).toBe(false);
    await task();
    await task();
    expect(done).toBe(true);
    expect(() => s.put({ id: 3 })).toThrow(expect.objectContaining({ name: 'TransactionInactiveError' }));
  });

  it('are rolled back whole: by hand, by an error nobody took, by a listener that threw', async () => {
    const db = await bare(open(), (s) => void s.createIndex('n', 'n', { unique: true }));
    await told(db.transaction('s', 'readwrite').objectStore('s').put({ id: 0, n: 0 }));
    const all = () => told(db.transaction('s').objectStore('s').getAll());
    const ended = (tx: any) => new Promise<string>((go) => ((tx.onabort = () => go('abort')), (tx.oncomplete = () => go('complete'))));

    let tx = db.transaction('s', 'readwrite');
    let end = ended(tx);
    await told(tx.objectStore('s').put({ id: 0, n: 5 }));
    tx.abort();
    expect(await end).toBe('abort');
    expect(await all()).toEqual([{ id: 0, n: 0 }]);

    tx = db.transaction('s', 'readwrite');
    end = ended(tx);
    tx.objectStore('s').put({ id: 1, n: 1 });
    tx.objectStore('s').add({ id: 2, n: 0 });
    const last = told(tx.objectStore('s').put({ id: 3, n: 3 }));
    await expect(last).rejects.toMatchObject({ name: 'AbortError' });
    expect(await end).toBe('abort');
    expect(tx.error?.name).toBe('ConstraintError');
    expect(await all()).toEqual([{ id: 0, n: 0 }]);

    // An error taken by the listener undoes its own request alone.
    tx = db.transaction('s', 'readwrite');
    end = ended(tx);
    tx.objectStore('s').put({ id: 1, n: 1 });
    tx.objectStore('s').add({ id: 1, n: 7 }).onerror = (ev: any) => ev.preventDefault();
    expect(await end).toBe('complete');
    expect(await all()).toEqual([{ id: 0, n: 0 }, { id: 1, n: 1 }]);
  });

  it('give back the made keys of what was rolled back, and keep going past a key given by hand', async () => {
    const db = await bare(open(), undefined, { autoIncrement: true });
    const s = () => db.transaction('s', 'readwrite').objectStore('s');
    await told(s().add('a'));
    const lost = s();
    lost.add('b');
    expect(await told(lost.put('A', 1))).toBe(1);
    lost.transaction.abort();
    await task();
    expect(await told(s().add('c'))).toBe(2);
    await told(s().add('d', 7.5));
    expect(await told(s().add('e'))).toBe(8);
  });

  it('one that reads waits for the one that wrote before it; one of other stores does not', async () => {
    const idb = open();
    const req = idb.open('two', 1);
    req.onupgradeneeded = () => ['a', 'b'].forEach((n) => req.result.createObjectStore(n));
    const db = await told(req);
    const log: string[] = [];
    const w = db.transaction('a', 'readwrite');
    let n = 0;
    const more = () => (w.objectStore('a').put(++n, 'k').onsuccess = () => (n < 5 ? more() : log.push('written')));
    more();
    const same = told(db.transaction('a').objectStore('a').get('k')).then((v) => log.push(`a=${v}`));
    const other = told(db.transaction('b').objectStore('b').get('k')).then(() => log.push('b'));
    await Promise.all([same, other]);
    expect(log).toEqual(['b', 'written', 'a=5']);
  });
});

describe('the schema', () => {
  it('an upgrade that failed leaves the old one; another connection is asked to let go', async () => {
    const file = newFile();
    const idb = open(file);
    const db = await bare(idb, (s) => void s.createIndex('n', 'n'));
    await told(db.transaction('s', 'readwrite').objectStore('s').put({ id: 1, n: [1] }));
    const heard: string[] = [];
    db.onversionchange = (ev: any) => (heard.push(`${ev.oldVersion}→${ev.newVersion}`), db.close());
    const bad = idb.open('bare', 2);
    bad.onupgradeneeded = () => {
      bad.result.createObjectStore('more');
      bad.transaction!.objectStore('s').deleteIndex('n');
      bad.transaction!.objectStore('s').clear();
      bad.transaction!.objectStore('s').createIndex('m', 'm').name = 'z';
      bad.transaction!.abort();
    };
    await expect(told(bad)).rejects.toMatchObject({ name: 'AbortError' });
    expect(heard).toEqual(['1→2']);
    const again = await told(idb.open('bare'));
    expect([again.version, [...again.objectStoreNames], [...again.transaction('s').objectStore('s').indexNames]]).toEqual([1, ['s'], ['n']]);
    expect(await told(again.transaction('s').objectStore('s').index('n').getAll([1]))).toEqual([{ id: 1, n: [1] }]);

    let blocked = 0;
    const gone = idb.deleteDatabase('bare');
    gone.onblocked = () => (blocked++, again.close());
    await told(gone);
    expect(blocked).toBe(1);
    expect(await idb.databases()).toEqual([]);
    await expect(told(idb.open('bare', 3))).resolves.toMatchObject({ version: 3 });
    await expect(told(idb.open('bare', 2))).rejects.toMatchObject({ name: 'VersionError' });
  });
});

describe('the file', () => {
  it('holds everything after it was closed and opened again: records, indexes, made keys, bytes, the version', async () => {
    const file = newFile();
    let idb = open(file);
    const schema = { jobs: 'id, [car+at], *tags', tombs: '++n, t', files: 'id' };
    let db = dexie(idb);
    db.version(3).stores(schema);
    const jobs = Array.from({ length: 300 }, (_, i) => ({ id: `j${i}`, car: `c${i % 7}`, at: new Date(i * 1000), tags: [`t${i % 3}`, 'all'], note: i % 2 ? undefined : 'Тест 😀' }));
    await db.table('jobs').bulkAdd(jobs);
    await db.table('tombs').bulkAdd([{ t: 'a' }, { t: 'b' }]);
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * i) % 251);
    await db.table('files').put({ id: 'f', blob: new Blob([bytes], { type: 'image/jpeg' }), empty: new Blob([]), raw: bytes });
    db.close();
    idb.closeFile();

    idb = open(file);
    db = dexie(idb);
    db.version(3).stores(schema);
    expect(await db.table('jobs').orderBy('id').toArray()).toEqual([...jobs].sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(await db.table('jobs').where('[car+at]').between(['c1', new Date(8000)], ['c1', new Date(22_000)], true, true).primaryKeys()).toEqual(['j8', 'j15', 'j22']);
    expect(await db.table('jobs').where('tags').equals('t2').count()).toBe(100);
    expect(await db.table('tombs').add({ t: 'c' })).toBe(3);
    const f = await db.table('files').get('f');
    expect([f.blob.type, f.blob.size, f.empty.size]).toEqual(['image/jpeg', 70_000, 0]);
    expect(Buffer.compare(Buffer.from(await f.blob.arrayBuffer()), Buffer.from(bytes))).toBe(0);
    expect(f.raw).toEqual(bytes);
    db.close();
    idb.closeFile();
  });

  it('keeps nothing of a transaction the app died in', async () => {
    const file = newFile();
    const first = await bare(open(file));
    await told(first.transaction('s', 'readwrite').objectStore('s').put({ id: 1 }));
    await task();
    await task();
    const s = first.transaction('s', 'readwrite').objectStore('s');
    let stop = false;
    let n = 1;
    const more = () => (s.put({ id: ++n }).onsuccess = () => !stop && more());
    more();
    while (n < 20) await task();
    // Another process opens the file while the first stands in the middle of its transaction: it sees what was committed.
    const second = await told(open(file).open('bare'));
    expect(await told(second.transaction('s').objectStore('s').getAll())).toEqual([{ id: 1 }]);
    stop = true;
  });

  it('bytes live as long as their record: none left behind, none written twice', async () => {
    const file = newFile();
    const db = await bare(open(file));
    const look = openNodeSqlite(file);
    const ids = () => look.prepare('SELECT id FROM idb_blob ORDER BY id').all([]).map((r) => r[0]);
    const put = async (v: unknown) => {
      const tx = db.transaction('s', 'readwrite');
      const end = new Promise((go) => (tx.oncomplete = tx.onabort = (ev: any) => go(ev.type)));
      tx.objectStore('s').put(v);
      return end;
    };
    await put({ id: 1, blob: new Blob(['one']) });
    const [id] = ids();
    const row = await told(db.transaction('s').objectStore('s').get(1));
    await put({ ...row, note: 'x' });
    expect(ids()).toEqual([id]);
    await put({ ...row, id: 2 });
    expect(ids()).toHaveLength(2);
    // Thrown away in the transaction that brought it.
    const tx = db.transaction('s', 'readwrite');
    tx.objectStore('s').put({ id: 3, blob: new Blob(['three']) });
    const mine = await told(tx.objectStore('s').get(3));
    expect(await mine.blob.text()).toBe('three');
    await new Promise((go) => ((tx.oncomplete = go), db.transaction('s', 'readwrite').objectStore('s').delete(3)));
    await task();
    await told(db.transaction('s', 'readwrite').objectStore('s').delete(IdbKeyRange.bound(1, 2)));
    await task();
    await task();
    expect(ids()).toEqual([]);
    look.close();
  });
});

describe('Dexie on it', () => {
  // As on an iPhone: no setImmediate, a task is a timer.
  it('hooks, a live query, an upgrade of the data, a rollback — with timers for tasks', async () => {
    const idb = open(undefined, { nextTask: (fn) => void setTimeout(fn, 0) });
    // `liveQuery` looks here, not at the database's own options; in the app `install` comes before Dexie is loaded.
    Dexie.dependencies.indexedDB = idb as never;
    let db = dexie(idb);
    db.version(1).stores({ jobs: 'id, sum' });
    await db.table('jobs').bulkAdd([{ id: 1, sum: 100 }, { id: 2, sum: 200 }]);
    db.close();
    db = dexie(idb);
    db.version(1).stores({ jobs: 'id, sum' });
    db.version(2).stores({ jobs: 'id, sum, vat', log: '++n' }).upgrade((tx) => tx.table('jobs').toCollection().modify((j: any) => void (j.vat = j.sum / 20)));
    db.table('jobs').hook('updating', (mods: object, id: unknown, _o: unknown, tx: any) => void tx.table('log').add({ id, mods }));
    const seen: number[] = [];
    const sub = liveQuery(() => db.table('jobs').where('vat').above(5).count()).subscribe((n) => void seen.push(n));
    await expect.poll(() => seen).toEqual([1]);
    await db.transaction('rw', db.table('jobs'), db.table('log'), async () => {
      await db.table('jobs').update(1, { vat: 50 });
      await Promise.all([1, 2].map((id) => db.table('jobs').update(id, { sum: 1 })));
    });
    await expect.poll(() => seen.at(-1)).toBe(2);
    // Two by the upgrade itself, three by the changes.
    expect(await db.table('log').count()).toBe(5);
    const lost = db.transaction('rw', db.table('jobs'), async () => {
      await db.table('jobs').clear();
      throw new Error('no');
    });
    await expect(lost).rejects.toThrow('no');
    expect(await db.table('jobs').count()).toBe(2);
    sub.unsubscribe();
    db.close();
  });
});
