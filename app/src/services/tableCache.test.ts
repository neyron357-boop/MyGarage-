import 'fake-indexeddb/auto';
import Dexie, { liveQuery } from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { onTables } from '../db/onTables';
import type { Supplier } from '../domain/types';
import { keptRead, wholeTable } from './tableCache';

const shop = (id: string): Supplier => ({ id, name: id, createdAt: '2026-12-01T08:00:00.000Z' });

beforeEach(async () => {
  await db.suppliers.clear();
});

describe('a whole table kept in memory (v1.108)', () => {
  it('is read once until it changes', async () => {
    await db.suppliers.put(shop('a'));
    const first = await wholeTable(db.suppliers);
    expect(await wholeTable(db.suppliers)).toBe(first);
    await db.suppliers.put(shop('b'));
    expect((await wholeTable(db.suppliers)).map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('a screen told of a change is given the table as it is now — though it began to listen before the table was ever kept', async () => {
    const seen: string[][] = [];
    let asked: Promise<unknown> = Promise.resolve();
    const stop = onTables(['suppliers'], () => {
      asked = wholeTable(db.suppliers).then((l) => seen.push(l.map((s) => s.id)));
    });
    await wholeTable(db.suppliers);
    await db.suppliers.put(shop('a'));
    await asked;
    await db.suppliers.put(shop('b'));
    await asked;
    stop();
    expect(seen).toEqual([['a'], ['a', 'b']]);
  });

  it('what was counted from tables is counted again when one of them changes, and only then', async () => {
    let times = 0;
    const count = () => keptRead('test:suppliers', ['suppliers'], async () => (times++, (await wholeTable(db.suppliers)).length));
    await db.suppliers.put(shop('a'));
    expect([await count(), await count()]).toEqual([1, 1]);
    await db.drivers.put({ id: 'd', name: 'D', createdAt: '2026-12-01T08:00:00.000Z' } as never);
    await count();
    expect(times).toBe(1);
    await db.suppliers.put(shop('b'));
    expect(await count()).toBe(2);
    expect(times).toBe(2);
  });

  it('inside a transaction what it has written is seen — and is kept for no one else, not when it is given up', async () => {
    await db.suppliers.put(shop('a'));
    await wholeTable(db.suppliers);
    await db
      .transaction('rw', db.suppliers, async () => {
        await db.suppliers.put(shop('b'));
        expect((await wholeTable(db.suppliers)).length).toBe(2);
        throw new Error('given up');
      })
      .catch(() => undefined);
    expect((await wholeTable(db.suppliers)).map((s) => s.id)).toEqual(['a']);
  });

  it('a live query reads the table itself, though it is kept — or it would never hear of a change', async () => {
    await db.suppliers.put(shop('a'));
    await wholeTable(db.suppliers);
    await keptRead('test:names', ['suppliers'], async () => (await wholeTable(db.suppliers)).map((s) => s.id).join());
    const seen: string[] = [];
    const sub = liveQuery(async () => {
      const all = await wholeTable(db.suppliers);
      const names = await keptRead('test:names', ['suppliers'], async () => (await wholeTable(db.suppliers)).map((s) => s.id).join());
      return `${all.length}:${names}`;
    }).subscribe((x) => seen.push(x));
    const until = async (n: number) => {
      for (let i = 0; i < 100 && seen.length < n; i++) await new Promise((r) => setTimeout(r, 5));
    };
    await until(1);
    await db.suppliers.put(shop('b'));
    await until(2);
    sub.unsubscribe();
    expect(seen).toEqual(['1:a', '2:a,b']);
  });

  it('the page back out of the browser’s own keeping: anything may have changed — nothing kept is believed, every listener is told', async () => {
    await db.suppliers.put(shop('a'));
    const kept = await wholeTable(db.suppliers);
    let told = 0;
    const stop = onTables(['drivers'], () => told++);
    (Dexie as unknown as { on: { storagemutated: { fire: (parts: unknown) => void } } }).on.storagemutated.fire({ all: true });
    stop();
    expect(told).toBe(1);
    expect(await wholeTable(db.suppliers)).not.toBe(kept);
  });

  it('its records are everyone’s: changed in place, it is heard at once', async () => {
    await db.suppliers.put(shop('a'));
    const [a] = await wholeTable(db.suppliers);
    expect(() => {
      a.name = 'other';
    }).toThrow();
  });
});
