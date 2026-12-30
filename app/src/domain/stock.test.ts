import { describe, expect, it } from 'vitest';
import { holdsStock, stockCar, stockFit, stockFits, stockLeft, stockPartName, stockPatch, wantsPart } from './stock';
import type { OrderItem, StockPart } from './types';

/* v1.24: the garage's own stock — what fits a job's line, how many are left. Every part and car is made up. */

const part = (p: Partial<StockPart>): StockPart => ({ id: p.id ?? 's1', name: 'FRONT BUMPER', qty: 1, createdAt: '2026-11-01T08:00:00.000Z', ...p });
const line = (p: Partial<OrderItem>): OrderItem =>
  ({ id: 'i1', orderId: 'o1', kind: 'part', block: 'A', titleEn: 'FRONT BUMPER', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', done: false, createdAt: '2026-12-01T08:00:00.000Z', ...p }) as OrderItem;

describe('which stock part is the line’s', () => {
  it('the same number — the very part, whatever its name or car', () => {
    expect(stockFit(part({ name: 'BUMPER COVER FR', partNumber: '52119-AB123', make: 'Toyota', model: 'Camry' }), { part: 'FRONT BUMPER', partNumber: '52119AB123', make: 'Toyota', model: 'Corolla' })).toBe(3);
    // both numbers known and not the same — another part
    expect(stockFit(part({ partNumber: '52119-AB123' }), { part: 'FRONT BUMPER', partNumber: '52119-XY999', make: 'Toyota', model: 'Camry' })).toBe(0);
  });

  it('the same part for the same model — sure; another model or make — never', () => {
    const p = part({ make: 'Toyota', model: 'Camry' });
    expect(stockFit(p, { part: 'FRONT BUMPER', make: 'Toyota', model: 'Camry' })).toBe(2);
    expect(stockFit(p, { part: 'Front bumper', make: 'TOYOTA', model: 'camry' })).toBe(2);
    expect(stockFit(p, { part: 'FRONT BUMPER', make: 'Toyota', model: 'Corolla' })).toBe(0);
    expect(stockFit(p, { part: 'FRONT BUMPER', make: 'Nissan', model: 'Altima' })).toBe(0);
    // the model written longer
    expect(stockFit(part({ make: 'Toyota', model: 'Land Cruiser' }), { part: 'FRONT BUMPER', make: 'Toyota', model: 'Land Cruiser 200' })).toBe(2);
  });

  it('another part, or a piece of it — not it', () => {
    const p = part({ name: 'TAIL LIGHT', make: 'Toyota', model: 'Camry' });
    expect(stockFit(p, { part: 'TAIL LIGHT COVER', make: 'Toyota', model: 'Camry' })).toBe(0);
    expect(stockFit(part({ name: 'OIL FILTER' }), { part: 'AIR FILTER', make: 'Toyota', model: 'Camry' })).toBe(0);
    expect(stockFit(part({ name: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry' }), { part: 'REAR BRAKE PADS', make: 'Toyota', model: 'Camry' })).toBe(0);
    // lamp = light
    expect(stockFit(part({ name: 'TAIL LAMP LH', make: 'Toyota', model: 'Camry' }), { part: 'TAIL LIGHT LEFT', make: 'Toyota', model: 'Camry' })).toBe(2);
  });

  it('a car not said (the part’s or the job’s), or only the make — the same part, to check', () => {
    expect(stockFit(part({}), { part: 'FRONT BUMPER', make: 'Toyota', model: 'Camry' })).toBe(1);
    expect(stockFit(part({ make: 'Toyota' }), { part: 'FRONT BUMPER', make: 'Toyota', model: 'Camry' })).toBe(1);
    expect(stockFit(part({ make: 'Toyota', model: 'Camry' }), { part: 'FRONT BUMPER' })).toBe(1);
  });

  it('the car read off the part’s name when none is picked', () => {
    const p = part({ name: 'CAMRY FRONT BUMPER' });
    expect(stockCar(p)).toEqual({ make: 'Toyota', model: 'Camry' });
    expect(stockPartName(p)).toBe('FRONT BUMPER');
    expect(stockFit(p, { part: 'FRONT BUMPER', make: 'Toyota', model: 'Camry' })).toBe(2);
    expect(stockFit(p, { part: 'FRONT BUMPER', make: 'Toyota', model: 'Corolla' })).toBe(0);
  });
});

describe('pieces left', () => {
  it('what came less what the live lines took; a refused or cancelled line gives them back', () => {
    const p = part({ qty: 3 });
    const took = (q: number, extra: Partial<OrderItem> = {}) => line({ fromStock: { id: 's1', qty: q, at: '2026-12-01T09:00:00.000Z' }, ...extra });
    expect(stockLeft(p, [])).toBe(3);
    expect(stockLeft(p, [took(1), took(1, { approvalState: 'approved' })])).toBe(1);
    expect(stockLeft(p, [took(2, { approvalState: 'declined' }), took(1, { approvalState: 'cancelled' })])).toBe(3);
    expect(stockLeft(p, [took(5)])).toBe(0);
    expect(stockLeft({ ...p, goneAt: '2026-12-01T10:00:00.000Z' }, [])).toBe(0);
    expect(holdsStock(took(1, { procurementStatus: 'returned' }))).toBe(false);
  });

  it('a line wants its part while it is to find, not the customer’s, not taken off the stock', () => {
    expect(wantsPart(line({}))).toBe(true);
    expect(wantsPart(line({ procurementStatus: 'ordered' }))).toBe(false);
    expect(wantsPart(line({ customerSupplied: true }))).toBe(false);
    expect(wantsPart(line({ approvalState: 'declined' }))).toBe(false);
    expect(wantsPart(line({ kind: 'labor' }))).toBe(false);
    expect(wantsPart(line({ fromStock: { id: 's1', qty: 1, at: '' } }))).toBe(false);
  });

  it('only parts with pieces left are offered, the surest first', () => {
    const a = part({ id: 'a', make: 'Toyota' });
    const b = part({ id: 'b', make: 'Toyota', model: 'Camry' });
    const c = part({ id: 'c', make: 'Toyota', model: 'Camry' });
    const fits = stockFits([{ ...line({}), car: { make: 'Toyota', model: 'Camry' } }], [a, b, c], new Map([['a', 1], ['b', 2], ['c', 0]]));
    expect(fits.get('i1')!.map((f) => [f.part.id, f.near, f.left])).toEqual([
      ['b', 2, 2],
      ['a', 1, 1],
    ]);
  });

  it('v1.100.1 (note #98): «Нет» — the part said not to fit is not offered to that line again; to another line — still', () => {
    const a = part({ id: 'a', make: 'Toyota' });
    const b = part({ id: 'b', make: 'Toyota', model: 'Camry' });
    const lefts = new Map([['a', 1], ['b', 2]]);
    const car = { make: 'Toyota', model: 'Camry' };
    const fits = stockFits([{ ...line({ stockNo: ['b'] }), car }, { ...line({ id: 'i2' }), car }], [a, b], lefts);
    expect(fits.get('i1')!.map((f) => f.part.id)).toEqual(['a']);
    expect(fits.get('i2')!.map((f) => f.part.id)).toEqual(['b', 'a']);
    // both said «Нет» — nothing under the line
    expect(stockFits([{ ...line({ stockNo: ['a', 'b'] }), car }], [a, b], lefts).has('i1')).toBe(false);
  });
});

describe('what taking writes on the line', () => {
  const s = { partMarkup: [3000, 3000, 3000] as [number, number, number], vatRateBp: 500, pricesIncludeVat: false };
  it('its cost and the customer’s price by the markup on a draft without one; here when all pieces are', () => {
    const p = stockPatch(line({ qty: 1 }), part({ costFils: 10000, partNumber: 'X-1', brand: 'DEPO' }), 1, '2026-12-01T09:00:00.000Z', s);
    expect(p).toMatchObject({ fromStock: { id: 's1', qty: 1 }, costPriceFils: 10000, unitPriceFils: 13000, partNumber: 'X-1', brand: 'DEPO', procurementStatus: 'received' });
  });

  it('a price typed stays; fewer pieces than it needs — still to find', () => {
    const p = stockPatch(line({ qty: 2, unitPriceFils: 50000 }), part({ costFils: 10000 }), 1, '2026-12-01T09:00:00.000Z', s);
    expect(p.unitPriceFils).toBeUndefined();
    expect(p.procurementStatus).toBeUndefined();
    expect(p.fromStock).toMatchObject({ qty: 1 });
  });

  it('a sent line’s price is not touched', () => {
    const p = stockPatch(line({ approvalState: 'approved', unitPriceFils: 0 }), part({ costFils: 10000 }), 1, '2026-12-01T09:00:00.000Z', s);
    expect('unitPriceFils' in p).toBe(false);
    expect(p.costPriceFils).toBe(10000);
  });
});

describe('v1.24: what the phone is told', () => {
  const now = '2026-12-01T12:00:00.000Z';
  const camry = { make: 'Toyota', model: 'Camry' };
  it('only the sure ones, only new; another part of the job that fits — another key', async () => {
    const { stockNewsOf } = await import('./stock');
    const sure = part({ id: 'a', make: 'Toyota', model: 'Camry', createdAt: '2026-11-01T08:00:00.000Z' });
    const anyCar = part({ id: 'b', name: 'OIL FILTER', createdAt: '2026-11-01T08:00:00.000Z' });
    const lefts = new Map([['a', 1], ['b', 3]]);
    const bumper = line({ id: 'i1', createdAt: '2026-12-01T11:00:00.000Z' });
    const filter = line({ id: 'i2', titleEn: 'OIL FILTER', createdAt: '2026-12-01T11:00:00.000Z' });
    const told = stockNewsOf([{ orderId: 'o1', car: camry, items: [bumper, filter] }], [sure, anyCar], lefts, now);
    // the oil filter with no car fits every job: not told
    expect(told.map((n) => [n.orderId, n.parts.map((p) => [p.itemId, p.part.id])])).toEqual([['o1', [['i1', 'a']]]]);
    // an old line and an old shelf part: seen on the job long ago
    expect(stockNewsOf([{ orderId: 'o1', car: camry, items: [{ ...bumper, createdAt: '2026-11-20T08:00:00.000Z' }] }], [sure], lefts, now)).toEqual([]);
    // the part put on the shelf today: the old job is told
    expect(stockNewsOf([{ orderId: 'o1', car: camry, items: [{ ...bumper, createdAt: '2026-11-20T08:00:00.000Z' }] }], [{ ...sure, createdAt: '2026-12-01T10:00:00.000Z' }], lefts, now)).toHaveLength(1);
    // one more part of the job fits — said again, with both (another key)
    const pads = part({ id: 'c', name: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', createdAt: '2026-12-01T10:00:00.000Z' });
    const padsLine = line({ id: 'i3', titleEn: 'FRONT BRAKE PADS', createdAt: '2026-12-01T11:30:00.000Z' });
    const two = stockNewsOf([{ orderId: 'o1', car: camry, items: [bumper, padsLine] }], [sure, pads], new Map([['a', 1], ['c', 1]]), now);
    expect(two[0].parts).toHaveLength(2);
    expect(two[0].key).not.toBe(told[0].key);
    expect(two[0].key.length).toBeLessThanOrEqual(120);
    // taken off the stock — nothing more to tell
    expect(stockNewsOf([{ orderId: 'o1', car: camry, items: [{ ...bumper, fromStock: { id: 'a', qty: 1, at: now } }] }], [sure], lefts, now)).toEqual([]);
  });
});
