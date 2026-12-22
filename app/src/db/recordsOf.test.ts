import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Customer } from '../domain/types';
import { db, recordsOf } from './db';

/* v1.108: many ids of a table of hundreds — the table in one request; the answer is `bulkGet`'s, whichever way it was read. */

const ids = Array.from({ length: 90 }, (_, i) => `c${(i * 37) % 90}`);

beforeAll(async () => {
  await db.customers.bulkPut(ids.map((id) => ({ id, name: `Customer ${id}`, type: 'person', phone: '', lang: 'en', createdAt: '2026-12-01T06:00:00.000Z', updatedAt: '2026-12-01T06:00:00.000Z' }) as unknown as Customer));
});

describe('recordsOf', () => {
  it('gives the records in the order asked for, whether few or many, with a gap for one that is not there', async () => {
    for (const asked of [[], ['c5', 'none', 'c1'], [...ids.slice(0, 60), 'none', 'c3', ids[0]]]) {
      expect(await recordsOf(db.customers, asked)).toEqual(await db.customers.bulkGet(asked));
    }
  });

  it('many — one request for the table, not one an id', async () => {
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const one = vi.spyOn(IDBObjectStore.prototype, 'get');
    await recordsOf(db.customers, ids);
    expect(all).toHaveBeenCalledTimes(1);
    expect(one).not.toHaveBeenCalled();
    all.mockRestore();
    one.mockRestore();
  });
});
