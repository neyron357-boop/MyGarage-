import { describe, expect, it } from 'vitest';
import { noesOf, saidNoFor } from './saidNo';
import { SAID_NO, withSaidNo, type Ranked } from './supplierRank';
import type { Supplier } from './types';

const NOW = '2026-12-01T06:00:00.000Z';
const ask = (supplierId: string, items: string[], at: string, extra: object = {}) => ({ id: `a-${supplierId}-${at}`, supplierId, phone: '971500000000', at, items, text: '', via: 'server' as const, ...extra });

describe('noesOf', () => {
  it('takes a line variant marked «нет» by a supplier, at the time of its answer', () => {
    const noes = noesOf([
      {
        order: { asks: [ask('s1', ['i1'], '2026-11-29T08:00:00.000Z', { replies: [{ id: 'm1', at: '2026-11-29T08:20:00.000Z', text: 'na', lines: 0 }] })] },
        items: [{ id: 'i1', titleEn: 'FRONT BRAKE PADS', offers: [{ id: 'o1', kind: 'oem', supplierId: 's1', na: true }] }],
        vehicle: { make: 'Toyota', model: 'Camry' },
      },
    ]);
    expect(noes).toEqual([{ supplierId: 's1', part: 'FRONT BRAKE PADS', at: '2026-11-29T08:20:00.000Z', make: 'Toyota', model: 'Camry' }]);
  });

  it('takes the AI’s «no» of a request in turn, and not «has» or «checking»', () => {
    const noes = noesOf([
      {
        order: { asks: [ask('s2', ['i1', 'i2'], '2026-11-30T08:00:00.000Z', { heard: { through: 'm', at: '2026-11-30T09:00:00.000Z', parts: { i1: 'no', i2: 'checking' } } })] },
        items: [
          { id: 'i1', titleEn: 'RADIATOR' },
          { id: 'i2', titleEn: 'FAN MOTOR' },
        ],
        vehicle: { make: 'Nissan', model: 'Patrol' },
      },
    ]);
    expect(noes.map((n) => [n.supplierId, n.part])).toEqual([['s2', 'RADIATOR']]);
  });

  it('a price, not «нет», is nothing', () => {
    expect(noesOf([{ order: { asks: [ask('s1', ['i1'], '2026-11-30T08:00:00.000Z')] }, items: [{ id: 'i1', titleEn: 'RADIATOR', offers: [{ id: 'o', kind: 'oem', supplierId: 's1', costFils: 30000 }] }], vehicle: { make: 'Nissan', model: 'Sunny' } }])).toEqual([]);
  });
});

describe('saidNoFor', () => {
  const noes = [
    { supplierId: 's1', part: 'FRONT BRAKE PADS', at: '2026-11-29T08:20:00.000Z', make: 'Toyota', model: 'Camry' },
    { supplierId: 's2', part: 'FRONT BRAKE PADS', at: '2026-11-10T08:20:00.000Z', make: 'Toyota', model: 'Camry' },
    { supplierId: 's3', part: 'FRONT BRAKE PADS', at: '2026-11-30T08:20:00.000Z', make: 'Nissan', model: 'Sunny' },
    { supplierId: 's4', part: 'REAR BRAKE PADS', at: '2026-11-30T08:20:00.000Z', make: 'Toyota', model: 'Camry' },
    { supplierId: 's5', part: 'FRONT BRAKE PADS', at: '2026-11-30T08:20:00.000Z', make: 'Toyota', model: 'Corolla' },
    { supplierId: 's6', part: 'BRAKE PAD FRONT', at: '2026-11-30T08:20:00.000Z', make: 'TOYOTA' },
  ];
  const job = { make: 'Toyota', model: 'Camry', parts: ['FRONT BRAKE PADS', 'OIL FILTER'] };

  it('the same part, the same make and model, within the days', () => {
    const m = saidNoFor(noes, job, NOW, 7);
    expect([...m.keys()].sort()).toEqual(['s1', 's6']);
    expect(m.get('s1')).toEqual({ part: 'FRONT BRAKE PADS', at: '2026-11-29T08:20:00.000Z' });
  });

  it('older than the days, another make, the other side, another model — not a «нет» for this one', () => {
    const m = saidNoFor(noes, job, NOW, 7);
    for (const id of ['s2', 's3', 's4', 's5']) expect(m.has(id)).toBe(false);
  });

  it('0 days — off; a car with no make — nothing', () => {
    expect(saidNoFor(noes, job, NOW, 0).size).toBe(0);
    expect(saidNoFor(noes, { ...job, make: '' }, NOW, 7).size).toBe(0);
  });
});

describe('withSaidNo', () => {
  const r = (id: string, score: number): Ranked => ({ supplier: { id, name: id } as Supplier, score, use: { orders: 0, parts: 0, returns: 0 } as unknown as Ranked['use'], why: [] });

  it('one that said «нет» goes below the rest with its reason; the others keep their order', () => {
    const out = withSaidNo([r('a', 3500), r('b', 100), r('c', 20)], new Map([['a', { part: 'RADIATOR', at: NOW }]]));
    expect(out.map((x) => x.supplier.id)).toEqual(['b', 'c', 'a']);
    expect(out[2].score).toBe(3500 - SAID_NO);
    expect(out[2].why).toEqual([{ kind: 'saidNo', part: 'RADIATOR', at: NOW }]);
  });

  it('nobody said «нет» — the same list', () => {
    const list = [r('a', 1)];
    expect(withSaidNo(list, new Map())).toBe(list);
  });
});
