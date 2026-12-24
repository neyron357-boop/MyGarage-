import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, IdbKeyRange } from '../src/db/idb/idb';

/*
 * The same thousands of random requests to this database and to `fake-indexeddb` (which passes the browsers' own tests of the standard):
 * the answers, the errors and what is left are the same.
 *
 * One thing is not compared: the next made key after an abort. The standard takes it back whole; `fake-indexeddb` 6.2.7, putting an
 * overwritten record back, moves it on. So the stores that make keys are walked without aborts here (idb.test.ts has that case by itself).
 */

/** A number at random, the same each run. */
function dice(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

const KEYS: any[] = [-1.5, 0, 1, 2, 3, 10, new Date(0), new Date(1), '', 'a', 'a\u0000', 'aa', 'b', 'я', '😀', '\uFFFF', new Uint8Array([1]).buffer, [], [1], [1, 'a'], ['a']];
const ODD: any[] = [undefined, null, true, NaN, { x: 1 }];
const DIRS = ['next', 'nextunique', 'prev', 'prevunique'];

const plain = (v: any): any =>
  v instanceof Date ? `date ${v.getTime()}` : v instanceof ArrayBuffer ? `bytes ${[...new Uint8Array(v)]}` : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v === undefined ? 'undefined' : v;

async function run(idb: any, Range: any, seed: number, form: { keyPath?: string; autoIncrement?: boolean }): Promise<string[]> {
  const log: string[] = [];
  const roll = dice(seed);
  const one = (list: any[]) => list[roll(list.length)];
  const key = () => (roll(25) ? one(KEYS) : one(ODD));
  const range = () => {
    if (roll(3) === 0) return undefined;
    if (roll(3) === 0) return one(KEYS);
    const [a, b] = [one(KEYS), one(KEYS)];
    const [lo, hi] = idb.cmp(a, b) > 0 ? [b, a] : [a, b];
    if (idb.cmp(lo, hi) === 0) return Range.only(lo);
    return one([() => Range.bound(lo, hi, !roll(2), !roll(2)), () => Range.lowerBound(lo, !roll(2)), () => Range.upperBound(hi, !roll(2))])();
  };
  const value = () => ({ ...(form.keyPath && roll(4) ? { id: key() } : {}), n: key(), u: roll(60), tags: roll(4) ? Array.from({ length: roll(4) }, key) : key(), sub: { m: one(KEYS) } });
  const db: any = await new Promise((ok, no) => {
    const r = idb.open(`twin${seed}`, 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore('s', form);
      s.createIndex('n', 'n');
      s.createIndex('tags', 'tags', { multiEntry: true });
      s.createIndex('two', ['n', 'sub.m']);
      s.createIndex('u', 'u', { unique: true });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const say = (what: string, v: unknown) => log.push(`${log.length} ${what}: ${JSON.stringify(plain(v))}`);

  for (let t = 0; t < 12; t++) {
    const tx = db.transaction('s', 'readwrite');
    const s = tx.objectStore('s');
    const end = new Promise<void>((go) => {
      tx.oncomplete = () => (say('complete', 0), go());
      tx.onabort = () => (say('abort', tx.error?.name), go());
    });
    const ask = (what: string, make: () => any, as = (v: any) => v) =>
      new Promise<void>((go) => {
        let r: any;
        try {
          r = make();
        } catch (e) {
          say(`${what} threw`, (e as Error).name);
          return go();
        }
        r.onsuccess = () => (say(what, as(r.result)), go());
        r.onerror = (ev: any) => {
          say(`${what} error`, r.error.name);
          if (roll(12) || form.autoIncrement) ev.preventDefault();
          go();
        };
      });
    const walk = (from: any, keysOnly: boolean) =>
      new Promise<void>((go) => {
        const dir = one(DIRS);
        const r = keysOnly ? from.openKeyCursor(range(), dir) : from.openCursor(range(), dir);
        let steps = 0;
        r.onerror = () => go();
        r.onsuccess = () => {
          const c = r.result;
          if (!c) return say(`walk ${dir} end`, 0), go();
          say(`walk ${dir}`, [c.key, c.primaryKey, keysOnly ? 0 : c.value]);
          if (++steps > 60) return go();
          try {
            const act = roll(10);
            if (act === 0 && !keysOnly) c.delete();
            else if (act === 1 && !keysOnly) c.update({ ...c.value, n: one(KEYS), u: 1000 + roll(1e6) });
            const how = roll(8);
            if (how === 0) c.advance(1 + roll(3));
            else if (how === 1) c.continue(one(KEYS));
            else if (how === 2 && from !== s) c.continuePrimaryKey(one(KEYS), one(KEYS));
            else c.continue();
          } catch (e) {
            say('walk threw', (e as Error).name);
            try {
              c.continue();
            } catch {
              go();
            }
          }
        };
      });
    try {
      for (let i = 0; i < 25; i++) {
        const from = roll(2) ? s : s.index(one(['n', 'tags', 'two', 'u']));
        const act = roll(20);
        if (act < 7) await ask('put', () => (form.keyPath ? s.put(value()) : s.put(value(), form.autoIncrement && roll(2) ? undefined : key())));
        else if (act < 9) await ask('add', () => (form.keyPath ? s.add(value()) : s.add(value(), form.autoIncrement && roll(2) ? undefined : key())));
        else if (act < 10) await ask('delete', () => s.delete(roll(3) ? key() : range()));
        else if (act < 11) await ask('get', () => from.get(key()));
        else if (act < 12) await ask('getKey', () => from.getKey(range()));
        else if (act < 13) await ask('count', () => from.count(range()));
        else if (act < 14) await ask('getAll', () => from.getAll(range(), roll(3) ? undefined : roll(5)));
        else if (act < 15) await ask('getAllKeys', () => from.getAllKeys(range(), roll(3) ? undefined : roll(5)));
        else if (act < 16) await ask('records', () => from.getAllRecords({ query: range(), direction: one(DIRS), count: roll(2) ? undefined : 1 + roll(5) }), (list) => list.map((r: any) => [r.key, r.primaryKey, r.value]));
        else if (act < 19) await walk(from, !roll(3));
        else if (roll(15) === 0) await ask('clear', () => s.clear());
        else if (roll(8) === 0 && !form.autoIncrement) tx.abort();
      }
    } catch (e) {
      say('over', (e as Error).name);
    }
    await end;
  }
  db.close();
  return log;
}

describe('beside fake-indexeddb', () => {
  const forms = [{ keyPath: 'id' }, { keyPath: 'id', autoIncrement: true }, {}, { autoIncrement: true }];
  it.each(forms)('answers the same to the same requests: %o', async (form) => {
    let asked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const theirs = await run(new IDBFactory(), IDBKeyRange, seed, form);
      const mine = await run(new IdbFactory(openNodeSqlite(':memory:')), IdbKeyRange, seed, form);
      const at = mine.findIndex((l, i) => l !== theirs[i]);
      expect({ seed, was: at < 0 ? '' : mine.slice(Math.max(0, at - 2), at + 1) }).toEqual({ seed, was: at < 0 ? '' : theirs.slice(Math.max(0, at - 2), at + 1) });
      expect(mine.length).toBe(theirs.length);
      asked += mine.length;
    }
    expect(asked).toBeGreaterThan(5000);
  }, 120_000);
});
