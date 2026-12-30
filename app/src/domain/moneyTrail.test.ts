import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from './ledger';
import { hasTrail, moneyTrail } from './moneyTrail';

/* Where a money that came in went (v1.141). Invented sums, jobs and cars. */

type Bit = Partial<LedgerEntry> & { id: string; at: string; amountFils: number };
/** The book as `buildLedger` gives it: in order, the cash box after each. */
function book(bits: Bit[], start = 0): LedgerEntry[] {
  let cash = start;
  return bits.map((b) => {
    const e = { source: 'expense', kind: 'out', purse: 'cash', method: 'cash', category: 'parts', date: b.at.slice(0, 10), ...b } as LedgerEntry;
    if (e.purse === 'cash') cash += e.kind === 'in' ? e.amountFils : -e.amountFils;
    return { ...e, cashAfter: cash, cardAfter: 0 };
  });
}
const pay = (b: Bit): Bit => ({ source: 'payment', kind: 'in', category: 'prepayment', orderId: 'job', vehicleId: 'car', ...b });
const codes = new Map([['sal', 'salaries'], ['dbt', 'debts']]);
const mine = { orders: new Set(['job']), vehicles: new Set(['car']) };
const trail = (entries: LedgerEntry[], id = 'p', till = '2027-03-10', source: LedgerEntry['source'] = 'payment') => moneyTrail({ entries, ref: { source, id }, till, mine, codes })!;

describe('where the money went', () => {
  it('the money, each minus after it with what was left, the cash box at the end', () => {
    const t = trail(
      book(
        [
          { id: 'old', at: '2027-03-01T10', amountFils: 900 },
          pay({ id: 'p', at: '2027-03-02T10', amountFils: 300_000 }),
          { id: 'a', at: '2027-03-02T12', amountFils: 120_000, orderId: 'job', vehicleId: 'car' },
          { id: 'b', at: '2027-03-03T10', amountFils: 40_000, orderId: 'other' },
          { id: 'c', at: '2027-03-03T11', amountFils: 25_000, source: 'credit', category: 'credit_payment' },
          { id: 'd', at: '2027-03-03T12', amountFils: 30_000, category: 'sal' },
          { id: 'card', at: '2027-03-03T13', amountFils: 77_000, purse: 'card', method: 'card' },
          pay({ id: 'q', at: '2027-03-04T10', amountFils: 5_000, orderId: 'other', vehicleId: 'v2' }),
          { id: 'e', at: '2027-03-04T11', amountFils: 10_000, source: 'movement', category: 'collection' },
          { id: 'f', at: '2027-03-04T12', amountFils: 2_000 },
        ],
        2_500,
      ),
    );
    expect([t.beforeFils, t.startFils]).toEqual([1_600, 301_600]);
    expect(t.rows.map((r) => [r.e.id, r.to, r.leftFils])).toEqual([
      ['a', 'car', 181_600],
      ['b', 'cars', 141_600],
      ['c', 'debts', 116_600],
      ['d', 'staff', 86_600],
      ['q', undefined, 91_600],
      ['e', 'owner', 81_600],
      ['f', 'garage', 79_600],
    ]);
    expect([t.outFils, t.otherInFils, t.leftFils]).toEqual([227_000, 5_000, 79_600]);
    expect(t.beforeFils + t.entry.amountFils + t.otherInFils - t.outFils).toBe(t.leftFils);
    expect(t.groups.map((g) => [g.to, g.fils, g.n])).toEqual([['car', 120_000, 1], ['cars', 40_000, 1], ['debts', 25_000, 1], ['staff', 30_000, 1], ['garage', 2_000, 1], ['owner', 10_000, 1]]);
  });

  it('a debt paid for this very car is this car’s; a customer’s money returned is a return', () => {
    const t = trail(book([pay({ id: 'p', at: '2027-03-02T10', amountFils: 90_000 }), { id: 'c', at: '2027-03-03T10', amountFils: 10_000, source: 'credit', category: 'credit_payment', orderId: 'job' }, { id: 'r', at: '2027-03-03T11', amountFils: 5_000, source: 'payment', category: 'refund', orderId: 'other' }]));
    expect(t.rows.map((r) => r.to)).toEqual(['car', 'refunds']);
  });

  it('up to a day; a count that found nothing is not a line, a difference is', () => {
    const e = book([
      pay({ id: 'p', at: '2027-03-02T10', amountFils: 50_000 }),
      { id: 'z', at: '2027-03-02T20', amountFils: 0, source: 'closing', kind: 'out' },
      { id: 'y', at: '2027-03-03T20', amountFils: 700, source: 'closing', kind: 'out' },
      { id: 'a', at: '2027-03-05T10', amountFils: 9_000 },
    ]);
    expect(trail(e).rows.map((r) => r.e.id)).toEqual(['y', 'a']);
    const t = trail(e, 'p', '2027-03-03');
    expect([t.rows.length, t.countFils, t.outFils, t.leftFils]).toEqual([1, -700, 0, 49_300]);
    expect(trail(e, 'p', '2027-03-02').rows).toEqual([]);
  });

  it('the money typed in the evening, what was bought with it — by day: that is after it, the start is not below zero', () => {
    const e = book([
      { id: 'x', at: '2027-03-02T09', amountFils: 500 },
      { id: 'a', at: '2027-03-02T12', amountFils: 20_000, orderId: 'job' },
      { id: 'b', at: '2027-03-02T13', amountFils: 4_000 },
      pay({ id: 'p', at: '2027-03-02T20', amountFils: 60_000 }),
      { id: 'c', at: '2027-03-03T10', amountFils: 1_000 },
    ], 1_500);
    const t = trail(e);
    expect(t.beforeFils).toBe(1_000);
    expect(t.rows.map((r) => [r.e.id, r.leftFils])).toEqual([['a', 41_000], ['b', 37_000], ['c', 36_000]]);
    expect(t.leftFils).toBe(e.at(-1)!.cashAfter);
  });

  it('below zero since the day before — said as it is, nothing moved', () => {
    const t = trail(book([{ id: 'a', at: '2027-03-01T12', amountFils: 3_000 }, pay({ id: 'p', at: '2027-03-02T10', amountFils: 10_000 })]));
    expect([t.beforeFils, t.leftFils, t.rows.length]).toEqual([-3_000, 7_000, 0]);
  });

  it('by card: only what went by card since, never below zero — the rest came from money received earlier', () => {
    const t = trail(
      book([
        pay({ id: 'o', at: '2027-03-01T10', amountFils: 80_000, purse: 'card', method: 'card', orderId: 'x', vehicleId: 'x' }),
        pay({ id: 'p', at: '2027-03-02T10', amountFils: 30_000, purse: 'card', method: 'transfer' }),
        { id: 'cash', at: '2027-03-02T11', amountFils: 999 },
        { id: 'a', at: '2027-03-02T12', amountFils: 20_000, purse: 'card', method: 'card' },
        { id: 'b', at: '2027-03-03T12', amountFils: 15_000, purse: 'card', method: 'card' },
        pay({ id: 'q', at: '2027-03-04T10', amountFils: 7_000, purse: 'card', method: 'card', orderId: 'x', vehicleId: 'x' }),
      ]),
    );
    expect(t.rows.map((r) => [r.e.id, r.leftFils, r.earlierFils])).toEqual([['a', 10_000, undefined], ['b', 0, 5_000], ['q', 7_000, undefined]]);
    expect(t.entry.amountFils + t.otherInFils + t.earlierFils - t.outFils).toBe(t.leftFils);
  });

  it('what is still not paid for this car — bought on credit, whenever; another car’s is not said', () => {
    const credit = { purse: 'credit', method: 'credit' } as const;
    const t = trail(
      book([
        { id: 'u0', at: '2027-03-01T10', amountFils: 40_000, ...credit, leftFils: 15_000, vehicleId: 'car' },
        pay({ id: 'p', at: '2027-03-02T10', amountFils: 30_000 }),
        { id: 'u1', at: '2027-03-03T10', amountFils: 8_000, ...credit, leftFils: 8_000, orderId: 'job' },
        { id: 'u2', at: '2027-03-03T11', amountFils: 6_000, ...credit, leftFils: 0, orderId: 'job' },
        { id: 'u3', at: '2027-03-03T12', amountFils: 5_000, ...credit, leftFils: 5_000, orderId: 'other' },
      ]),
    );
    expect([t.unpaid.map((x) => x.e.id), t.unpaidFils, t.rows.length]).toEqual([['u0', 'u1'], 23_000, 0]);
  });

  it('what was not paid by an earlier day: bought later — not said, paid later — still owed then', () => {
    const credit = { purse: 'credit', method: 'credit' } as const;
    const e = book([
      pay({ id: 'p', at: '2027-03-02T10', amountFils: 90_000 }),
      { id: 'u1', at: '2027-03-02T11', amountFils: 20_000, ...credit, leftFils: 0, orderId: 'job', vouchers: [{ date: '2027-03-06', fils: 5_000 }] },
      { id: 'u2', at: '2027-03-05T10', amountFils: 8_000, ...credit, leftFils: 8_000, orderId: 'job' },
      { id: 'c', at: '2027-03-05T11', amountFils: 15_000, source: 'credit', category: 'credit_payment', orderId: 'job', credit: { expenseId: 'u1', categoryId: 'x' } },
    ]);
    const unpaid = (till: string) => trail(e, 'p', till).unpaid.map((x) => [x.e.id, x.leftFils]);
    expect([unpaid('2027-03-03'), unpaid('2027-03-05'), unpaid('2027-03-10')]).toEqual([[['u1', 20_000]], [['u1', 5_000], ['u2', 8_000]], [['u2', 8_000]]]);
  });

  it('no trail: money out, a count, a cancelled one, the owner’s own; an unknown one', () => {
    const base = { kind: 'in', source: 'payment', purse: 'cash' } as const;
    expect(hasTrail(base)).toBe(true);
    expect(hasTrail({ ...base, purse: 'outside' })).toBe(false);
    expect(hasTrail({ ...base, kind: 'out' })).toBe(false);
    expect(hasTrail({ ...base, source: 'closing' })).toBe(false);
    expect(hasTrail({ ...base, cancelled: true } as never)).toBe(false);
    expect(trail(book([]))).toBeUndefined();
  });
});
