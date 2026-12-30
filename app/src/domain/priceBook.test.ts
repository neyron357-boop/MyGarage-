import { describe, expect, it } from 'vitest';
import { bookMakes, boughtLinePoint, groupPrices, historyPick, pointsOf, priceHints, purchaseHints } from './priceBook';
import type { OrderItem, PricePoint } from './types';

const NOW = '2026-11-27T08:00:00.000Z';
const item = (over: Partial<OrderItem> = {}): OrderItem =>
  ({ id: 'i1', orderId: 'o1', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, done: false, approvalState: 'draft', titleEn: 'FRONT BRAKE PADS', createdAt: NOW, updatedAt: NOW, ...over }) as OrderItem;
const pt = (over: Partial<PricePoint>): PricePoint => ({ id: Math.random().toString(36).slice(2), part: 'FRONT BRAKE PADS', kind: 'oem', via: 'wa', at: NOW, orderId: 'o1', itemId: 'i1', updatedAt: NOW, supplierId: 's1', costFils: 18000, ...over });

describe('the price book (v0.91.7)', () => {
  it('a line’s offers become records with its car; the moment of the answer; none without a supplier; work — none', () => {
    const it1 = item({
      offers: [
        { id: 'wa:x:0:0', kind: 'oem', costFils: 18000, supplierId: 's1', msg: 'M1' },
        { id: 'wa:x:0:1', kind: 'aftermarket', costFils: 9500, supplierId: 's1', msg: 'M1', brand: 'TRW', ai: true },
        { id: 'wa:y:0:0', kind: 'oem', supplierId: 's2', msg: 'M2', na: true },
        { id: 'h1', kind: 'oem', costFils: 20000 },
      ],
    });
    const order = { id: 'o1', asks: [{ id: 'a', supplierId: 's1', phone: '9715', at: NOW, items: ['i1'], text: '', via: 'server' as const, replies: [{ id: 'M1', at: '2026-11-26T10:00:00.000Z', text: '', lines: 1 }] }] };
    const out = pointsOf(it1, order, { make: 'Toyota', model: 'Camry', year: 2018, vin: 'JTNB11HK103456789' }, NOW);
    expect(out.map((p) => [p.id, p.costFils, p.kind, p.brand, p.na, p.ai, p.at, p.make, p.model, p.vin])).toEqual([
      ['wa:x:0:0', 18000, 'oem', undefined, undefined, undefined, '2026-11-26T10:00:00.000Z', 'Toyota', 'Camry', 'JTNB11HK103456789'],
      ['wa:x:0:1', 9500, 'aftermarket', 'TRW', undefined, true, '2026-11-26T10:00:00.000Z', 'Toyota', 'Camry', 'JTNB11HK103456789'],
      ['wa:y:0:0', undefined, 'oem', undefined, true, undefined, NOW, 'Toyota', 'Camry', 'JTNB11HK103456789'],
    ]);
    expect(pointsOf(item({ kind: 'labor', offers: [{ id: 'z', kind: 'oem', costFils: 1, supplierId: 's1' }] }), undefined, undefined, NOW)).toEqual([]);
  });

  it('by part, the most recent first; the lowest price the best; a make, a model, a VIN, a brand found', () => {
    const list = [
      pt({ part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', costFils: 18000, at: '2026-11-20T00:00:00Z' }),
      pt({ part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', costFils: 9500, kind: 'aftermarket', brand: 'TRW', supplierId: 's2', at: '2026-11-21T00:00:00Z' }),
      pt({ part: 'OIL FILTER', make: 'Nissan', model: 'Patrol', costFils: 2500, at: '2026-11-25T00:00:00Z' }),
      pt({ part: 'OIL FILTER', make: 'Nissan', na: true, costFils: undefined, at: '2026-11-26T00:00:00Z' }),
    ];
    const g = groupPrices(list);
    expect(g.map((x) => [x.part, x.points.length, x.best?.costFils, x.suppliers, x.makes])).toEqual([
      ['OIL FILTER', 2, 2500, 1, ['Nissan']],
      ['FRONT BRAKE PADS', 2, 9500, 2, ['Toyota']],
    ]);
    expect(groupPrices(list, { query: 'trw' }).map((x) => x.part)).toEqual(['FRONT BRAKE PADS']);
    expect(groupPrices(list, { query: 'patrol' }).map((x) => x.part)).toEqual(['OIL FILTER']);
    expect(groupPrices(list, { make: 'Toyota' }).map((x) => x.part)).toEqual(['FRONT BRAKE PADS']);
    expect(bookMakes(list)).toEqual([
      { make: 'Nissan', n: 2 },
      { make: 'Toyota', n: 2 },
    ]);
  });

  it('the prices for a line: the same part — this car, the model, the make first; another make’s left out; one per supplier and kind', () => {
    const list = [
      pt({ id: 'a', make: 'Toyota', model: 'Corolla', costFils: 15000, at: '2026-11-25T00:00:00Z' }),
      pt({ id: 'b', make: 'Toyota', model: 'Camry', costFils: 18000, at: '2026-11-20T00:00:00Z' }),
      pt({ id: 'c', make: 'Toyota', model: 'Camry', costFils: 17000, at: '2026-11-22T00:00:00Z' }),
      pt({ id: 'd', make: 'Nissan', model: 'Sunny', costFils: 9000, supplierId: 's3' }),
      pt({ id: 'e', part: 'BRAKE PADS FRONT', make: 'Toyota', model: 'Camry', costFils: 9500, kind: 'aftermarket', supplierId: 's2' }),
      pt({ id: 'f', part: 'OIL FILTER', make: 'Toyota', model: 'Camry', costFils: 2500 }),
    ];
    const h = priceHints(list, { part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry' });
    // The Camry's first (the newest of s1 oem; s2's copy), then the Corolla's (the same make) — s1's oem only once.
    expect(h.map((x) => [x.point.id, x.near])).toEqual([
      ['e', 2],
      ['c', 2],
    ]);
    expect(priceHints(list, { part: 'FRONT BRAKE PADS' }).length).toBeGreaterThan(0);
  });
});

describe('v1.62: a price of the history taken in «+ Цена»', () => {
  it('the supplier and where the cost came from go on the line; the part’s number only where there is none; no supplier said — the line’s stays', () => {
    const point = { id: 'paper:p1:2', costFils: 17500, supplierId: 's9', at: '2026-11-20T10:00:00.000Z', partNumber: '04465-0K090' };
    expect(historyPick({ supplierId: 's1' }, point)).toEqual({ supplierId: 's9', costFrom: { point: 'paper:p1:2', fils: 17500, at: point.at, supplierId: 's9' }, costAi: undefined, costBy: undefined, partNumber: '04465-0K090' });
    expect(historyPick({ partNumber: 'X1' }, point).partNumber).toBeUndefined();
    expect('supplierId' in historyPick({ supplierId: 's1' }, { ...point, supplierId: undefined })).toBe(false);
  });
});

describe('v1.98 (note #87): the history of purchases in the offers’ screen', () => {
  it('a job’s line bought from a supplier is a purchase — its kind from its description, else the offer it was bought by', () => {
    const car = { make: 'Toyota', model: 'Camry' };
    const bought = boughtLinePoint(item({ id: 'b1', orderId: 'o9', supplierId: 's1', costPriceFils: 30000, procurementStatus: 'received', detail: 'AFTERMARKET', brand: 'TRW', orderedAt: '2026-10-01T08:00:00.000Z' }), car)!;
    expect(bought).toMatchObject({ id: 'job:b1', part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', supplierId: 's1', costFils: 30000, kind: 'aftermarket', brand: 'TRW', at: '2026-10-01T08:00:00.000Z', orderId: 'o9' });
    expect(bought.unsure).toBeUndefined();
    // the kind of the offer it was bought by (the same seller and cost)
    const byOffer = boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, done: true, offers: [{ id: 'o', kind: 'oem', costFils: 30000, supplierId: 's1' }] }), car)!;
    expect(byOffer.kind).toBe('oem');
    expect(byOffer.unsure).toBeUndefined();
    // nobody said — a guess, said so
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, procurementStatus: 'ordered' }), car)!.unsure).toBe(true);
    // not bought: a draft with a supplier's word only, refused, the customer's, off our shelf, sent back
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000 }), car)).toBeUndefined();
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, done: true, approvalState: 'declined' }), car)).toBeUndefined();
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, done: true, customerSupplied: true }), car)).toBeUndefined();
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, done: true, fromStock: { id: 'x', qty: 1, at: NOW } }), car)).toBeUndefined();
    expect(boughtLinePoint(item({ supplierId: 's1', costPriceFils: 30000, procurementStatus: 'returned' }), car)).toBeUndefined();
  });

  it('one row a supplier and kind — this car first, the newest within, how many times; another make never', () => {
    const line = { part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', itemId: 'me' };
    const rows = purchaseHints(
      [
        pt({ id: 'p1', supplierId: 's1', costFils: 17000, make: 'Toyota', model: 'Corolla', at: '2026-09-01T08:00:00.000Z', via: 'paper' }),
        pt({ id: 'p2', supplierId: 's1', costFils: 18000, make: 'Toyota', model: 'Camry', at: '2026-08-01T08:00:00.000Z', via: 'paper' }),
        pt({ id: 'p3', supplierId: 's1', costFils: 18500, make: 'Toyota', model: 'Camry', at: '2026-10-01T08:00:00.000Z', via: 'hand' }),
        pt({ id: 'p4', supplierId: 's2', costFils: 9000, kind: 'aftermarket', make: 'Toyota', model: 'Camry', at: '2026-07-01T08:00:00.000Z', via: 'paper' }),
        pt({ id: 'p5', supplierId: 's3', costFils: 12000, make: 'Nissan', model: 'Altima', via: 'paper' }),
        pt({ id: 'p6', supplierId: 's4', costFils: 5000, part: 'FRONT BRAKE PADS SENSOR', make: 'Toyota', model: 'Camry', via: 'paper' }),
        pt({ id: 'p7', supplierId: 's5', costFils: 1000, part: 'WHEEL ALIGNMENT', service: true, via: 'paper' }),
      ],
      line,
    );
    expect(rows.map((r) => [r.point.id, r.near, r.times])).toEqual([
      ['p3', 2, 2],
      ['p4', 2, 1],
    ]);
  });
});

describe('v1.140 (№19): the middle price; one make however it was written', () => {
  it('one misread price is not the part’s price', () => {
    const [g] = groupPrices([pt({ costFils: 100 }), pt({ costFils: 18000, supplierId: 's2' }), pt({ costFils: 19000, supplierId: 's3' })]);
    expect([g.usual, g.best?.costFils]).toEqual([18000, 100]);
  });
  it('«MERCEDES» and «Mercedes-Benz» — one make, in the list and as the filter', () => {
    const points = [pt({ make: 'MERCEDES' }), pt({ make: 'Mercedes-Benz', supplierId: 's2' }), pt({ make: 'Toyota', supplierId: 's3' })];
    expect(bookMakes(points).map((m) => m.make)).toEqual(['Mercedes-Benz', 'Toyota']);
    expect(groupPrices(points, { make: 'Mercedes-Benz' })[0].makes).toEqual(['Mercedes-Benz']);
    expect(groupPrices(points, { make: 'Mercedes-Benz' })[0].points).toHaveLength(2);
  });
});
