import { describe, expect, it } from 'vitest';
import { leavesPaid } from './stages';

describe('v1.138: «Выдать машину» with the payment', () => {
  const x = { kind: 'payment' as const, stage: 'ready' as const, invoiced: true, reissue: false, dueFils: 35_175, recordedFils: 35_175 };
  it('the invoice paid in full, the car here', () => {
    expect(leavesPaid(x)).toBe(true);
    expect(leavesPaid({ ...x, stage: 'in_progress' })).toBe(true);
    expect(leavesPaid({ ...x, recordedFils: 40_000 })).toBe(true);
  });
  it('a part of it, an advance, a refund, no invoice, one open for changes, a booking, a car gone already — no', () => {
    for (const o of [{ recordedFils: 35_174 }, { kind: 'prepayment' as const }, { kind: 'refund' as const }, { invoiced: false }, { reissue: true }, { stage: 'booked' as const }, { stage: 'delivered' as const }, { stage: 'closed' as const }, { dueFils: 0, recordedFils: 0 }])
      expect(leavesPaid({ ...x, ...o }), JSON.stringify(o)).toBe(false);
  });
});
