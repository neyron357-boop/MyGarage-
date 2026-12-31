import { describe, expect, it } from 'vitest';
import { doneByOf, handOverPatch } from './doneBy';
import { boughtOutside } from './profit';
import type { OrderItem } from './types';

const work = (over: Partial<OrderItem> = {}): OrderItem => ({ id: 'i', orderId: 'o', kind: 'labor', block: 'A', approvalState: 'draft', qty: 1, unitPriceFils: 12000, vatRateBp: 500, ...over }) as OrderItem;
const his = { outsource: { state: 'out' as const, supplierId: 'c1' }, costPriceFils: 9000, purchaseVatFils: 0, costBy: { offer: 'x', fils: 9000 } };

describe('v1.154.1: who does a line of work, and his price with him', () => {
  it('ours — no contractor and none of his money', () => {
    const now = { ...work(his), ...handOverPatch(work(his), undefined) };
    expect([now.outsource, now.costPriceFils, now.purchaseVatFils, now.costBy]).toEqual([undefined, undefined, undefined, undefined]);
    expect(boughtOutside(now)).toBe(false);
  });

  it('a price with nobody named is work bought outside too — ours takes it off', () => {
    const wash = work({ costPriceFils: 3500 });
    expect(boughtOutside(wash)).toBe(true);
    expect(boughtOutside({ ...wash, ...handOverPatch(wash, undefined) })).toBe(false);
  });

  it('another contractor — not at the price of the one before', () => {
    const now = { ...work(his), ...handOverPatch(work(his), { state: 'todo', supplierId: 'c2' }) };
    expect([now.outsource?.supplierId, now.costPriceFils, now.costBy]).toEqual(['c2', undefined, undefined]);
  });

  it('the same one on his next step, or the first one named — the price stays', () => {
    expect('costPriceFils' in handOverPatch(work(his), { state: 'back', supplierId: 'c1' })).toBe(false);
    expect('costPriceFils' in handOverPatch(work({ outsource: { state: 'todo' }, costPriceFils: 9000 }), { state: 'todo', supplierId: 'c1' })).toBe(false);
    expect('costPriceFils' in handOverPatch(work({ costPriceFils: 9000 }), { state: 'todo', supplierId: 'c1' })).toBe(false);
  });

  it('paid already — the name put right, the price paid stays', () => {
    expect('costPriceFils' in handOverPatch(work({ ...his, outsource: { ...his.outsource, expenseId: 'e' } }), { state: 'back', supplierId: 'c2', expenseId: 'e' })).toBe(false);
  });

  it('a part keeps its purchase price', () => {
    expect(handOverPatch(work({ ...his, kind: 'part' }), undefined)).toEqual({ outsource: undefined });
  });

  it('what «Отменить» puts back names every field, the empty ones too', () => {
    expect(Object.keys(doneByOf(work())).sort()).toEqual(['costAi', 'costBy', 'costFrom', 'costPriceFils', 'outsource', 'ownCost', 'purchaseVatFils']);
  });
});
