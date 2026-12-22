import 'fake-indexeddb/auto';
import Dexie, { liveQuery, type Collection, type Table } from 'dexie';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { installQuickReads } from './quickReads';

/*
 * What the quick reads give is what Dexie gives, in its order — the same records in two databases, one read each way (v1.108).
 */

type R = { id: string; stage?: string; n: number; at: string; tags?: string[]; deep?: { k?: string } };
const SCHEMA = { rows: 'id, stage, at, *tags, deep.k', mediaBlobs: 'id, stage' };
const make = (name: string, quick: boolean) => {
  const db = new Dexie(name) as Dexie & { rows: Table<R, string>; mediaBlobs: Table<R, string> };
  db.version(1).stores(SCHEMA);
  if (quick) installQuickReads(db);
  return db;
};
const quick = make('quick', true);
const plain = make('plain', false);
const STAGES = ['booked', 'cancelled', 'closed', 'delivered', 'diagnostics', 'ready'];

// The same «random» every run.
let seed = 7;
const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const rows: R[] = Array.from({ length: 400 }, (_, i) => ({
  id: `${rnd(1e6).toString(36)}-${i}`,
  // (some have no stage: they are not in its index)
  ...(rnd(9) ? { stage: STAGES[rnd(STAGES.length)] } : {}),
  n: rnd(50),
  at: `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`,
  tags: Array.from({ length: rnd(4) }, () => `t${rnd(6)}`),
  deep: rnd(3) ? { k: `k${rnd(20)}` } : {},
}));

beforeAll(async () => {
  for (const db of [quick, plain]) {
    await db.rows.bulkAdd(rows);
    await db.mediaBlobs.bulkAdd(rows.slice(0, 40));
  }
});
afterAll(async () => {
  await quick.delete();
  await plain.delete();
});

const few = (k: number) => Array.from({ length: k }, (_, i) => `k${(i * 3) % 23}`);
const READS: [string, (t: Table<R, string>) => Collection<R, string>][] = [
  ['filter', (t) => t.filter((r) => r.n > 20)],
  ['two filters', (t) => t.filter((r) => r.n > 10).and((r) => r.n < 30)],
  ['a stretch filtered', (t) => t.where('at').above('2026-06').filter((r) => r.n % 2 === 0)],
  ['one key filtered', (t) => t.where('stage').equals('closed').filter((r) => r.n % 2 === 0)],
  ['in an order, filtered', (t) => t.orderBy('at').filter((r) => r.n > 30)],
  ['any of a few', (t) => t.where('stage').anyOf('ready', 'booked', 'nothing')],
  ['any of a list', (t) => t.where('stage').anyOf(['ready', 'closed', 'closed'])],
  ['any of a set', (t) => t.where('stage').anyOf(new Set(['ready', 'closed']) as never)],
  ['any of many (the table at once)', (t) => t.where('deep.k').anyOf(few(16))],
  ['any of many, filtered', (t) => t.where('deep.k').anyOf(few(16)).filter((r) => r.n > 25)],
  ['any of the primary keys', (t) => t.where('id').anyOf([rows[5].id, rows[1].id, 'no such', rows[9].id])],
  ['any of many primary keys', (t) => t.where(':id').anyOf([...rows.slice(3, 40).map((r) => r.id), 'none'])],
  ['any of many entries of a list', (t) => t.where('tags').anyOf(['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'])],
  ['any of none', (t) => t.where('stage').anyOf([])],
  ['none of', (t) => t.where('stage').noneOf(['closed', 'cancelled'])],
  ['none of one, filtered', (t) => t.where('stage').noneOf(['delivered']).filter((r) => r.n < 9)],
  ['none of nothing', (t) => t.where('stage').noneOf([])],
  ['backwards', (t) => t.orderBy('at').reverse()],
  ['one key backwards', (t) => t.where('stage').equals('ready').reverse()],
  ['a filter backwards', (t) => t.filter((r) => r.n > 20).reverse()],
  ['backwards, then a filter', (t) => t.where('at').above('2026-04').reverse().filter((r) => r.n > 20)],
  ['twice turned', (t) => t.filter((r) => r.n > 20).reverse().reverse()],
  ['any of, backwards', (t) => t.where('stage').anyOf(['ready', 'booked']).reverse()],
  ['filtered and limited', (t) => t.filter((r) => r.n > 20).limit(5)],
  ['limited, then filtered', (t) => t.toCollection().limit(30).filter((r) => r.n > 20)],
  ['any of, limited, then filtered', (t) => t.where('stage').anyOf(['ready', 'booked']).limit(12).filter((r) => r.n > 20)],
  ['filtered, backwards, limited', (t) => t.orderBy('at').filter((r) => r.n > 20).reverse().limit(4)],
  ['filtered, past the first', (t) => t.filter((r) => r.n > 20).offset(3)],
  ['until', (t) => t.orderBy('at').filter((r) => r.n > 5).until((r) => r.at > '2026-05')],
  ['a list’s entries, each record once', (t) => t.where('tags').anyOf(['t1', 't2']).distinct()],
  ['this or that', (t) => t.where('stage').equals('ready').or('at').above('2026-11') as Collection<R, string>],
  ['the last ones', (t) => t.orderBy('at').reverse().limit(7)],
];

describe('quick reads give what Dexie gives', () => {
  for (const [name, read] of READS) {
    it(name, async () => {
      const [q, p] = [read(quick.rows), read(plain.rows)];
      expect(await q.toArray()).toEqual(await p.toArray());
      // (a collection is made anew each time: some of Dexie's keep where they stopped)
      expect(await read(quick.rows).count()).toBe(await read(plain.rows).count());
      expect(await read(quick.rows).primaryKeys()).toEqual(await read(plain.rows).primaryKeys());
      expect(await read(quick.rows).first()).toEqual(await read(plain.rows).first());
      expect(await read(quick.rows).sortBy('n')).toEqual(await read(plain.rows).sortBy('n'));
      expect(await read(quick.rows).toArray((l) => l.length)).toBe(await read(plain.rows).toArray((l) => l.length));
    });
  }

  it('the last of a filtered collection', async () => {
    expect(await quick.rows.orderBy('at').filter((r) => r.n > 20).last()).toEqual(await plain.rows.orderBy('at').filter((r) => r.n > 20).last());
  });

  it('a filter that throws — the read fails, as Dexie’s', async () => {
    const bad = (r: R) => (r.n > 20 ? (undefined as unknown as { x: boolean }).x : true);
    await expect(plain.rows.filter(bad).toArray()).rejects.toThrow();
    await expect(quick.rows.filter(bad).toArray()).rejects.toThrow();
  });

  it('a collection kept: a filter put on a copy does not reach the first', async () => {
    const all = quick.rows.where('at').above('2026-03');
    const some = all.clone().filter((r) => r.n > 40);
    expect((await all.toArray()).length).toBeGreaterThan((await some.toArray()).length);
  });

  it('writes over a collection — Dexie’s own way', async () => {
    for (const db of [quick, plain]) {
      await db.rows.where('stage').anyOf(['ready']).modify({ n: 100 });
      await db.rows.filter((r) => r.n === 100 && r.at > '2026-10').delete();
      await db.rows.where('stage').noneOf(['ready', 'closed', 'booked', 'cancelled', 'delivered']).modify({ n: 7 });
    }
    expect(await quick.rows.toArray()).toEqual(await plain.rows.toArray());
  });

  it('inside a transaction: what was written a moment before is read', async () => {
    const id = rows[2].id;
    const n = await quick.transaction('rw', quick.rows, async () => {
      await quick.rows.update(id, { n: 777 });
      const got = await quick.rows.filter((r) => r.n === 777).toArray();
      const any = await quick.rows.where('stage').anyOf(STAGES).filter((r) => r.n === 777).count();
      await quick.rows.update(id, { n: 1 });
      return got.length + any;
    });
    expect(n).toBeGreaterThanOrEqual(1);
  });

  it('no cursor for them — one for the photos’ files, a step at a time', async () => {
    const cursors = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
    const byIndex = vi.spyOn(IDBIndex.prototype, 'openCursor');
    await quick.rows.filter((r) => r.n > 3).toArray();
    await quick.rows.where('stage').anyOf(['ready', 'closed']).sortBy('at');
    await quick.rows.where('stage').noneOf(['closed']).toArray();
    await quick.rows.where('stage').equals('ready').reverse().sortBy('at');
    expect(cursors).not.toHaveBeenCalled();
    expect(byIndex).not.toHaveBeenCalled();
    expect((await quick.mediaBlobs.filter((r) => r.n >= 0).toArray()).length).toBe(40);
    expect(cursors).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('a live query hears what it read this way', async () => {
    const seen: number[] = [];
    const stop = [
      liveQuery(() => quick.rows.filter((r) => r.at === '2030-01-01').count()).subscribe((n) => void seen.push(n)),
      liveQuery(() => quick.rows.where('deep.k').anyOf(few(16)).count()).subscribe((n) => void seen.push(1000 + n)),
    ];
    await vi.waitFor(() => expect(seen.length).toBe(2));
    await quick.rows.add({ id: 'new', n: 1, at: '2030-01-01', deep: { k: 'k0' } });
    await vi.waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(4));
    expect(seen).toContain(1);
    expect(Math.max(...seen)).toBe(Math.max(...seen.slice(0, 2)) + 1);
    stop.forEach((s) => s.unsubscribe());
  });
});
