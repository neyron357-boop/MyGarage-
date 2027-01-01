import { describe, expect, it } from 'vitest';
import { newLines, quoteToRemind } from './flow';
import { itemAmounts } from './items';
import type { OrderItem, SnapshotItem } from './types';
import { saidNow, sameQuote } from './wholeQuote';

/* v1.154.1: the one rule of «Напомнить» — the job, the customer's card, «Зам» and the job's «＋» ask it here. */
const line = (o: Partial<OrderItem>): OrderItem => ({ id: 'i', orderId: 'o', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 10000, vatRateBp: 500, approvalState: 'draft', createdAt: '2026-12-20T08:00:00Z', ...o }) as OrderItem;
const asked = line({ id: 'a', approvalState: 'pending', lastVersionId: 'v1' });
const versions = [{ id: 'v1' }, { id: 'v2' }];

describe('the quote he can be reminded of', () => {
  it('the last one with lines that wait for his answer', () => {
    expect(quoteToRemind([asked], versions)?.id).toBe('v1');
    expect(quoteToRemind([asked, line({ id: 'b', approvalState: 'pending', lastVersionId: 'v2' })], versions)?.id).toBe('v2');
  });
  it('something new he has not been told of — none, priced or not', () => {
    expect(quoteToRemind([asked, line({ id: 'n' })], versions)).toBeUndefined();
    expect(quoteToRemind([asked, line({ id: 'n', unitPriceFils: 0 })], versions)).toBeUndefined();
  });
  it('what is not news to him does not stop it: agreed, refused, not confirmed by the garage, of another group, a discount', () => {
    const rest = [line({ approvalState: 'approved' }), line({ approvalState: 'declined' }), line({ approvalState: 'cancelled' }), line({ unconfirmed: true }), line({ unconfirmed: 'group' }), line({ kind: 'discount', unitPriceFils: -500 })];
    expect(newLines(rest)).toEqual([]);
    expect(quoteToRemind([asked, ...rest], versions)?.id).toBe('v1');
  });
  it('nothing waits, or its quote is not ours — none', () => {
    expect(quoteToRemind([line({ approvalState: 'approved', lastVersionId: 'v1' })], versions)).toBeUndefined();
    expect(quoteToRemind([line({ approvalState: 'pending', lastVersionId: 'gone' })], versions)).toBeUndefined();
  });
});

/* What that quote says when it goes again: what counts now, not what stood in it. */
describe('a quote going again — the job as he is told it now', () => {
  const told = (o: Partial<OrderItem>) => line({ approvalState: 'pending', lastVersionId: 'v1', ...o });
  const off = (o: Partial<OrderItem>) => line({ kind: 'discount', titleEn: 'Discount 10%', vatRateBp: 0, discountPctBp: 1000, ...o });
  const v = { language: 'en' as const, items: [{ itemId: 'd', kind: 'discount', title: 'Discount 10%' } as SnapshotItem], fixedGross: 0, maxGross: 0, recommendedGross: 0 };
  const ids = (list: OrderItem[]) => list.map((i) => i.id);
  it('refused, taken off, another group’s — not in it; agreed and waiting — in it', () => {
    expect(ids(saidNow(v, [told({ id: 'a' }), told({ id: 'b', approvalState: 'approved' }), told({ id: 'c', approvalState: 'declined' }), told({ id: 'd', approvalState: 'cancelled' }), line({ id: 'e', unconfirmed: 'group' })]))).toEqual(['a', 'b']);
    expect(saidNow(v, [told({ id: 'c', approvalState: 'declined' }), off({ id: 'd', approvalState: 'approved' })])).toEqual([]);
  });
  it('its percentage counted anew goes with it — the total is the job’s own', () => {
    expect(ids(saidNow(v, [told({ id: 'a' }), off({ id: 'd', unitPriceFils: -1050 })]))).toEqual(['a', 'd']);
  });
  it('beside something new: the lines he was told, the percentage of them alone — and none he was not told of', () => {
    const items = [told({ id: 'a' }), line({ id: 'n', unitPriceFils: 50000 }), off({ id: 'd', vatRateBp: 500, unitPriceFils: 6000 })];
    const again = saidNow(v, items);
    expect(ids(again)).toEqual(['a', 'd']);
    expect(again.reduce((n, i) => n + itemAmounts(i).gross, 0)).toBe(10500 - 1050);
    expect(ids(saidNow({ ...v, items: [] }, items))).toEqual(['a']);
    expect(ids(saidNow(v, [items[0], items[1], off({ id: 'd', titleEn: 'Discount', discountPctBp: undefined })]))).toEqual(['a']);
  });
  it('the same — whatever the order; another line, price or discount — not', () => {
    const s = (itemId: string, gross: number, kind = 'part') => ({ itemId, gross, kind }) as SnapshotItem;
    const q = (items: SnapshotItem[]) => ({ items, fixedGross: items.reduce((n, i) => n + i.gross, 0), maxGross: 0, recommendedGross: 0 });
    const one = q([s('a', 100), s('b', 200), s('d', -30, 'discount')]);
    expect(sameQuote(one, q([s('b', 200), s('a', 100), s('x', -10, 'discount'), s('y', -20, 'discount')]))).toBe(true);
    for (const other of [q([s('a', 100), s('d', -30, 'discount')]), q([s('a', 200), s('b', 100), s('d', -30, 'discount')]), q([s('a', 100), s('b', 200)]), q([s('a', 100), s('c', 200), s('d', -30, 'discount')])]) expect(sameQuote(one, other)).toBe(false);
  });
});
