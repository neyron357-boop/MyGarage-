import { describe, expect, it } from 'vitest';
import { openMoney } from './archiveCheck';
import { leftWithOriginal } from './jobCopy';
import type { Order } from './types';

describe('v1.139: money still open on a job going to the archive', () => {
  const f = { invoiced: true, dueFils: 10_000, paidFils: 0, spentFils: 0, canDebt: true, canCancel: true };
  it('an unpaid invoice — on credit or cancelled; part paid — not cancelled; paid — nothing to say', () => {
    expect(openMoney(f)).toEqual({ kind: 'invoice', fils: 10_000, debt: true, cancel: true });
    expect(openMoney({ ...f, paidFils: 2_000, dueFils: 8_000 })).toEqual({ kind: 'invoice', fils: 8_000, debt: true, cancel: false });
    expect(openMoney({ ...f, dueFils: 0, paidFils: 10_000 })).toBeUndefined();
  });
  it('no invoice: what was bought for it; all given back, or nothing — nothing to say', () => {
    expect(openMoney({ ...f, invoiced: false, spentFils: 3_000 })).toEqual({ kind: 'spent', fils: 3_000 });
    expect(openMoney({ ...f, invoiced: false })).toBeUndefined();
  });
  it('money taken and no invoice — said; a debt signed before — on it again, the invoice not cancelled under it', () => {
    expect(openMoney({ ...f, invoiced: false, paidFils: 5_000 })).toEqual({ kind: 'prepaid', fils: 5_000 });
    expect(openMoney({ ...f, invoiced: false, paidFils: 5_000, spentFils: 1_000 })).toEqual({ kind: 'spent', fils: 1_000 });
    expect(openMoney({ ...f, signed: true })).toEqual({ kind: 'invoice', fils: 10_000, debt: true, cancel: false, signed: true });
  });
});

describe('v1.139: a copy whose car left with its original', () => {
  const o = (id: string, x: Partial<Order> = {}) => ({ id, stage: 'diagnostics', arrivedAt: '2026-12-01T06:00:00Z', createdAt: '2026-12-01T06:00:00Z', stageChangedAt: '2026-12-01T06:00:00Z', ...x }) as Order;
  const of = (id: string) => ({ copyOf: { id, number: 1 } }) as Partial<Order>;
  const left = (copy: Order, ...up: Order[]) => leftWithOriginal(copy, new Map(up.map((x) => [x.id, x])));
  const gone = o('a', { stage: 'closed', closedAt: '2026-12-03T10:00:00Z' });
  it('handed over — gone; still in the workshop, cancelled or not known — says nothing', () => {
    expect(left(o('b', of('a')), gone)).toBe(true);
    expect(left(o('b', of('a')), o('a', { stage: 'delivered', deliveredAt: '2026-12-03T10:00:00Z' }))).toBe(true);
    expect(left(o('b', of('a')), o('a'))).toBe(false);
    expect(left(o('b', of('a')), o('a', { stage: 'cancelled' }))).toBe(false);
    expect(left(o('b', of('a')))).toBe(false);
    expect(left(o('b'), gone)).toBe(false);
  });
  it('its original said to have stayed (by hand) — it stayed too', () => {
    expect(left(o('c', of('b')), o('b', { ...of('a'), boardTab: 'here' }), gone)).toBe(false);
  });
  it('a copy of a copy too; a booking, or a car that came again after — not; a loop does not hang', () => {
    expect(left(o('c', of('b')), o('b', of('a')), gone)).toBe(true);
    expect(left(o('b', { ...of('a'), stage: 'booked' }), gone)).toBe(false);
    expect(left(o('b', { ...of('a'), arrivedAt: '2026-12-05T06:00:00Z' }), gone)).toBe(false);
    expect(left(o('b', of('c')), o('c', of('b')))).toBe(false);
  });
});
