import { describe, expect, it } from 'vitest';
import { newLines, quoteToRemind } from './flow';
import type { OrderItem } from './types';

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
