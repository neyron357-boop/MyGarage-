import { describe, expect, it } from 'vitest';
import { agreedGross, discountLines, discountOn, grossOf, settledDiscount } from './discount';
import { toInvoice } from './oldDiscount';
import { liveLines } from './flow';
import type { ApprovalState, OrderItem } from './types';

const line = (id: string, gross: number, approvalState: ApprovalState, more: Partial<OrderItem> = {}): OrderItem => ({ id, orderId: 'o', kind: 'fee', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: gross, vatRateBp: 0, approvalState, done: false, createdAt: '2026-12-01T08:00:00Z', titleEn: id, ...more });
/** 10 % told of these lines (none — told to nobody yet). */
const pct = (gross: number, approvalState: ApprovalState, discountOf?: string[]) => line('d', gross, approvalState, { kind: 'discount', discountPctBp: 1000, discountOf });
const settled = (items: OrderItem[], ids: string[], told = true) => {
  const { state, parts } = settledDiscount(items, items.filter((i) => ids.includes(i.id) && i.approvalState !== 'declined'), told);
  return [state, parts?.reduce((s, p) => s + p.grossFils, 0)];
};

describe('a percentage — of its own lines, where they stand (v1.154.1)', () => {
  it('one still to go — a draft; one waits — waits; all agreed — agreed; none left — a draft of nothing', () => {
    const of = (a: ApprovalState, b: ApprovalState) => settled([line('a', 1000, a), line('b', 5000, b), line('c', 9000, 'approved'), pct(600, 'pending', ['a', 'b'])], ['a', 'b']);
    expect(of('draft', 'approved')).toEqual(['draft', 600]);
    expect(of('pending', 'approved')).toEqual(['pending', 600]);
    expect(of('approved', 'approved')).toEqual(['approved', 600]);
    expect(of('approved', 'declined')).toEqual(['approved', 100]);
    expect(of('declined', 'pending')).toEqual(['pending', 500]);
    expect(of('declined', 'declined')).toEqual(['draft', 0]);
    expect(settled([line('a', 1000, 'approved'), pct(100, 'draft')], ['a'], false)).toEqual(['draft', 100]);
  });

  it('an amount stays as given: agreed with its lines, a draft once it is more than the job comes to', () => {
    const items = (off: number) => [line('a', 1000, 'approved'), line('d', off, 'pending', { kind: 'discount', discountOf: ['a'] })];
    expect(settled(items(400), ['a'])).toEqual(['approved', undefined]);
    expect(settled(items(1400), ['a'])).toEqual(['draft', undefined]);
  });

  it('on some of its lines: its share of them — not of a line it was not told of', () => {
    const items = [line('a', 1000, 'approved'), line('b', 5000, 'pending'), line('c', 9000, 'approved'), pct(600, 'pending', ['a', 'b'])];
    expect(grossOf(discountOn(items, [items[0]]))).toBe(-100);
    expect(discountOn(items, [items[2]])).toEqual([]);
    expect(agreedGross(items)).toBe(9900);
    expect(toInvoice({ items, versions: [], decisions: [] }).map((i) => [i.id, i.approvalState])).toEqual([['a', 'approved'], ['c', 'approved'], ['d', 'approved']]);
    expect(grossOf(toInvoice({ items, versions: [], decisions: [] }))).toBe(9900);
    // nobody told yet — of every line
    expect(grossOf(discountOn([items[0], items[2], pct(1000, 'draft')], [items[0], items[2]]))).toBe(-1000);
  });

  it('told before its lines were kept: the sum as it is', () => {
    const items = [line('a', 1000, 'approved'), line('b', 5000, 'declined'), pct(600, 'approved')];
    expect(agreedGross(items)).toBe(400);
    expect(grossOf(toInvoice({ items, versions: [], decisions: [] }))).toBe(400);
  });

  it('one of nothing is not seen, nor any on a job with no lines', () => {
    expect(liveLines([line('a', 1000, 'approved'), pct(0, 'draft', ['b'])]).map((i) => i.id)).toEqual(['a']);
    expect(liveLines([line('a', 1000, 'declined'), line('d', 500, 'draft', { kind: 'discount' })])).toEqual([]);
    expect(discountLines([pct(0, 'draft')])).toHaveLength(1);
  });
});
