import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rankForJob, supplierUse } from '../domain/supplierRank';
import type { Supplier } from '../domain/types';
import { setAiTransport } from './ai';
import { aiPicksKept, aiPickSuppliers } from './supplierAi';

const mem = new Map<string, string>();
const storage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (n: number) => [...mem.keys()][n] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;

const NOW = '2026-12-04T08:00:00.000Z';
const sup = (id: string, name: string): Supplier => ({ id, name, phone: '+971500000000', createdAt: '2026-01-01T00:00:00.000Z' });
const ranked = rankForJob([sup('a', 'AL NOOR AUTO PARTS'), sup('b', 'SHARJAH RADIATORS LLC'), sup('c', 'GULF TRADING')], supplierUse([]), [], { make: 'Toyota', model: 'Corolla', parts: [{ name: 'RADIATOR', title: 'RADIATOR' }], onJob: new Set() }, NOW);
const job = { make: 'Toyota', model: 'Corolla', year: 2019, parts: ['RADIATOR'] };

beforeAll(() => vi.stubGlobal('localStorage', storage));
afterAll(() => {
  vi.unstubAllGlobals();
  setAiTransport(undefined);
});

describe('the AI’s picks for a request, asked and kept on the device (v1.47)', () => {
  it('asks the server with the short list by keys; its keys back to the suppliers; kept — the next opening asks nothing', async () => {
    const asked: unknown[] = [];
    setAiTransport(async (path, body) => {
      asked.push({ path, body });
      return { picks: [{ id: 's2', fit: 0.9, why: 'радиаторы' }, { id: 's9', fit: 1, why: 'нет такого' }, { id: 's1', fit: 0.5, why: 'Toyota' }] };
    });
    const p = await aiPickSuppliers('job-1', ranked, job, 'ru');
    const q = asked[0] as { path: string; body: { car: string; parts: string[]; list: { key: string; text: string }[]; lang: string } };
    expect(q.path).toBe('suppliers');
    expect(q.body.car).toBe('2019 Toyota Corolla (a Japanese car)');
    expect(q.body.parts).toEqual(['RADIATOR']);
    expect(q.body.lang).toBe('ru');
    const key = (id: string) => q.body.list[ranked.findIndex((r) => r.supplier.id === id)].key;
    expect(q.body.list.find((c) => c.key === key('b'))?.text).toContain('"SHARJAH RADIATORS LLC"');
    // «s2» is the second of the list, «s9» no one's
    expect(p?.get(ranked[1].supplier.id)).toEqual({ fit: 0.9, why: 'радиаторы', n: 0 });
    expect(p?.get(ranked[0].supplier.id)).toEqual({ fit: 0.5, why: 'Toyota', n: 1 });
    expect(p?.size).toBe(2);
    // kept: no second question
    expect(aiPicksKept('job-1', job, 'ru')?.size).toBe(2);
    await aiPickSuppliers('job-1', ranked, job, 'ru');
    expect(asked).toHaveLength(1);
    // other parts — another question
    expect(aiPicksKept('job-1', { ...job, parts: ['CONDENSER'] }, 'ru')).toBeUndefined();
  });

  it('not answered — nothing, and not asked again for a while', async () => {
    let n = 0;
    setAiTransport(async () => {
      n++;
      throw new Error('ai off');
    });
    expect(await aiPickSuppliers('job-2', ranked, job, 'ru')).toBeUndefined();
    expect(await aiPickSuppliers('job-2', ranked, job, 'ru')).toBeUndefined();
    expect(n).toBe(1);
    // nothing to ask: no parts, fewer than two suppliers
    expect(await aiPickSuppliers('job-3', ranked, { ...job, parts: [] }, 'ru')).toBeUndefined();
    expect(await aiPickSuppliers('job-3', ranked.slice(0, 1), job, 'ru')).toBeUndefined();
    expect(n).toBe(1);
  });
});
