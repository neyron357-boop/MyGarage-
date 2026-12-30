import { describe, expect, it } from 'vitest';
import { roughPrice, roughSale, soldPoint, wantsRough } from './roughPrice';
import type { OrderItem, PricePoint } from './types';

const NOW = Date.parse('2026-12-20T08:00:00Z');
let n = 0;
const point = (fils: number, over: Partial<PricePoint> = {}): PricePoint => ({ id: `p${++n}`, part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', supplierId: `s${n}`, costFils: fils, kind: 'oem', via: 'paper', at: '2026-11-01', orderId: `o${n}`, itemId: `i${n}`, updatedAt: '', ...over });
const line = { part: 'FRONT BRAKE PADS', make: 'Toyota', model: 'Camry', itemId: 'mine' };
const item = (over: Partial<OrderItem> = {}) => ({ id: 'mine', orderId: 'job', kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', done: false, ...over }) as OrderItem;

describe('v1.134: a part’s rough price out of the garage’s history', () => {
  it('this very model — one price is enough; the middle of several, not the newest', () => {
    expect(roughPrice([point(20_000)], line, NOW)?.costFils).toBe(20_000);
    expect(roughPrice([point(20_000), point(21_000), point(25_000, { at: '2026-12-10' })], line, NOW)?.costFils).toBe(21_000);
  });

  it('only the make — from three; the model’s own price weighs more', () => {
    const other = (f: number) => point(f, { model: 'Corolla' });
    expect(roughPrice([other(20_000), other(21_000)], line, NOW)).toBeUndefined();
    expect(roughPrice([other(20_000), other(21_000), other(22_000)], line, NOW)?.costFils).toBe(21_000);
    expect(roughPrice([other(20_000), other(21_000), point(26_000)], line, NOW)?.costFils).toBe(26_000);
  });

  it('nothing is said: prices that disagree, another make, another part, a car not known, «not available», work', () => {
    expect(roughPrice([point(10_000), point(30_000)], line, NOW)).toBeUndefined();
    expect(roughPrice([1, 2, 3].map(() => point(20_000, { make: 'Nissan', model: 'Patrol' })), line, NOW)).toBeUndefined();
    expect(roughPrice([point(20_000, { part: 'RADIATOR' })], line, NOW)).toBeUndefined();
    expect(roughPrice([point(20_000)], { part: line.part, itemId: 'mine' }, NOW)).toBeUndefined();
    expect(roughPrice([point(20_000, { na: true })], line, NOW)).toBeUndefined();
    expect(roughPrice([point(20_000, { service: true })], line, NOW)).toBeUndefined();
  });

  it('one paper’s price repeated is one price', () => {
    const same = { model: 'Corolla', supplierId: 's', orderId: '', paper: 'inv' };
    expect(roughPrice([point(20_000, same), point(20_000, same), point(20_000, same)], line, NOW)).toBeUndefined();
  });

  it('one purchase — its paper, its job’s line, two offers of that job — is not three', () => {
    const c = { model: 'Corolla' };
    const once = [point(20_000, { ...c, supplierId: 's', orderId: 'j1' }), point(20_000, { ...c, supplierId: 's', orderId: '', paper: 'inv' }), point(21_000, { ...c, orderId: 'j1' }), point(22_000, { ...c, orderId: 'j1' })];
    expect(roughPrice(once, line, NOW)).toBeUndefined();
    expect(roughPrice([...once, point(21_000, c), point(21_000, c)], line, NOW)?.costFils).toBe(21_000);
  });

  it('three jobs of one shop at one cost are three, whichever of them has its paper', () => {
    const c = { model: 'Corolla', supplierId: 's' };
    const paper = point(20_000, { ...c, orderId: '', paper: 'inv', at: '2026-12-28T08:00:00Z' });
    expect(roughPrice([paper, ...['j1', 'j2', 'j3'].map((orderId) => point(20_000, { ...c, orderId }))], line, NOW)?.costFils).toBe(20_000);
  });

  it('sold on another job: the markup taken off; the refused, the customer’s own — not', () => {
    const car = { make: 'Toyota', model: 'Camry' };
    expect(soldPoint(item({ unitPriceFils: 27_000, approvalState: 'approved' }), car, '2026-11-01', { partMarkup: [3500, 3500, 3500] })?.costFils).toBe(20_000);
    // a draft's price is nobody's yet — a rough one taken there must not feed the next
    expect(soldPoint(item({ unitPriceFils: 27_000 }), car, '', { partMarkup: [3500, 3500, 3500] })).toBeUndefined();
    expect(soldPoint(item({ unitPriceFils: 27_000, approvalState: 'declined' }), car, '', { partMarkup: [3500, 3500, 3500] })).toBeUndefined();
    expect(soldPoint(item({ unitPriceFils: 27_000, approvalState: 'approved', customerSupplied: true }), car, '', { partMarkup: [3500, 3500, 3500] })).toBeUndefined();
  });

  it('to the customer by the markup, to five dirhams, with the quantity and VAT', () => {
    const s = { vatRateBp: 500, pricesIncludeVat: false };
    const r = { costFils: 20_100, loFils: 18_000, hiFils: 22_000 };
    expect(roughSale(item({ qty: 2 }), r, s)).toEqual({ entered: 22_000, lo: 20_000, hi: 24_000, grossFils: 46_200 });
  });

  it('only a draft part with nothing on it asks for one', () => {
    expect(wantsRough(item())).toBe(true);
    for (const over of [{ unitPriceFils: 1 }, { costPriceFils: 1 }, { approvalState: 'approved' }, { customerSupplied: true }, { zeroByHand: true }, { kind: 'labor' }] as Partial<OrderItem>[]) expect(wantsRough(item(over))).toBe(false);
  });
});
