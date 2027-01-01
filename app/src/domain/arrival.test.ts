import { describe, expect, it } from 'vitest';
import { arrivalAfter, asksArrival, awaitsArrival } from './arrival';

const TODAY = '2027-01-10';
const asks = (o: Partial<Parameters<typeof asksArrival>[0]>) => asksArrival({ method: 'transfer', kind: 'in', date: TODAY, ...o }, TODAY);

describe('v1.163 (№37): a transfer in asks whether it came to the account', () => {
  it('asked: a transfer in of these days', () => {
    expect(asks({})).toBe(true);
    expect(asks({ date: '2027-01-03' })).toBe(true);
  });
  it('not asked: any other way, money out, one written down long after its day', () => {
    for (const method of ['cash', 'card', 'cheque', 'outside'] as const) expect(asks({ method })).toBe(false);
    expect(asks({ kind: 'out' })).toBe(false);
    expect(asks({ date: '2027-01-02' })).toBe(false);
  });
  it('waits only while it is a transfer nobody said has come; one from before the question is silent', () => {
    expect(awaitsArrival({ method: 'transfer', arrived: false })).toBe(true);
    expect(awaitsArrival({ method: 'transfer', arrived: '2027-01-10T07:00:00.000Z' })).toBe(false);
    expect(awaitsArrival({ method: 'transfer' })).toBe(false);
    expect(awaitsArrival({ method: 'cash', arrived: false })).toBe(false);
    expect(awaitsArrival({})).toBe(false);
  });
  it('the way changed: become a transfer — asked; gone from it — nothing left; a transfer still — as it was', () => {
    const now = { kind: 'in' as const, date: TODAY };
    expect(arrivalAfter({ method: 'cash' }, { ...now, method: 'transfer' }, TODAY)).toBe(false);
    expect(arrivalAfter({ method: 'cash' }, { ...now, method: 'transfer', date: '2026-11-01' }, TODAY)).toBeUndefined();
    expect(arrivalAfter({ method: 'transfer', arrived: 'x' }, { ...now, method: 'card' }, TODAY)).toBeUndefined();
    expect(arrivalAfter({ method: 'transfer', arrived: 'x' }, { ...now, method: 'transfer' }, TODAY)).toBe('x');
    expect(arrivalAfter({ method: 'transfer' }, { ...now, method: 'transfer' }, TODAY)).toBeUndefined();
  });
});
