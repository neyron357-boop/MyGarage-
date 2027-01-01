import { describe, expect, it } from 'vitest';
import { bookMonths, cashBefore, cashToday, type LedgerEntry } from './ledger';

/* v1.164 (№38 «Касса в заголовке»): the cash in the screen's head — now, and by how much it changed since the morning; the months of the chip. */

const line = (date: string, p: Partial<LedgerEntry>): LedgerEntry => ({ id: `${date}${Math.random()}`, source: 'income', at: `${date}T10:00:00.000`, date, kind: 'in', purse: 'cash', amountFils: 0, category: 'x', cashAfter: 0, cardAfter: 0, ...p });
/** The book as `buildLedger` has it: oldest first, the running cash on each line. */
const book = (cashStartFils: number, lines: LedgerEntry[]) => {
  let box = cashStartFils;
  const entries = lines.map((e) => {
    if (e.purse === 'cash') box += e.kind === 'in' ? e.amountFils : -e.amountFils;
    return { ...e, cashAfter: box };
  });
  return { cashStartFils, entries, cash: box };
};
const DAY = '2027-01-15';

describe('the cash since the morning', () => {
  it('from what the day began with: in, out, put in and taken out, the count’s difference', () => {
    const b = book(100_000, [
      line('2027-01-14', { amountFils: 5_000 }),
      line(DAY, { amountFils: 26_250 }),
      line(DAY, { kind: 'out', source: 'expense', amountFils: 11_400 }),
      line(DAY, { source: 'movement', category: 'adjustment', amountFils: 1_000 }),
      line(DAY, { source: 'closing', kind: 'out', category: 'closing', amountFils: 50 }),
    ]);
    expect(cashToday(b, DAY)).toEqual({ nowFils: 120_800, sinceFils: 26_250 - 11_400 + 1_000 - 50 });
  });

  it('no operation before today — from what the book began with; an empty book — nothing', () => {
    expect(cashToday(book(12_000, [line(DAY, { amountFils: 300 })]), DAY)).toEqual({ nowFils: 12_300, sinceFils: 300 });
    expect(cashToday(book(12_000, []), DAY)).toEqual({ nowFils: 12_000, sinceFils: 0 });
  });

  it('not today’s: cash of an earlier day, a card, the owner’s money, a purchase on credit — silent', () => {
    const b = book(50_000, [
      line('2027-01-13', { kind: 'out', amountFils: 7_000 }),
      line(DAY, { purse: 'card', amountFils: 90_000 }),
      line(DAY, { purse: 'outside', kind: 'out', amountFils: 1_000 }),
      line(DAY, { purse: 'credit', kind: 'out', amountFils: 2_000 }),
    ]);
    expect(cashToday(b, DAY)).toEqual({ nowFils: 43_000, sinceFils: 0 });
  });

  it('below zero, and back where it was', () => {
    const b = book(1_000, [line(DAY, { kind: 'out', amountFils: 4_000 })]);
    expect(cashToday(b, DAY)).toEqual({ nowFils: -3_000, sinceFils: -4_000 });
    expect(cashToday(book(1_000, [line(DAY, { kind: 'out', amountFils: 400 }), line(DAY, { amountFils: 400 })]), DAY).sinceFils).toBe(0);
    expect(cashBefore(b.entries, b.cashStartFils, '2027-01-16')).toBe(-3_000);
  });
});

describe('the months of the book', () => {
  const b = book(10_000, [
    line('2026-11-03', { amountFils: 2_000 }),
    line('2026-11-30', { purse: 'card', amountFils: 30_000 }),
    line('2027-01-01', { kind: 'out', amountFils: 500 }),
    line('2027-01-02', { purse: 'credit', kind: 'out', amountFils: 700 }),
  ]);
  it('the newest first, each with its ways and the cash from its start to its end', () => {
    const m = bookMonths(b);
    expect(m.map((x) => [x.month, x.startFils, x.endFils])).toEqual([
      ['2027-01', 12_000, 11_500],
      ['2026-11', 10_000, 12_000],
    ]);
    expect(m[1].totals.cash).toEqual({ inFils: 2_000, outFils: 0 });
    expect(m[1].totals.card).toEqual({ inFils: 30_000, outFils: 0 });
    // (on credit — no money of the month)
    expect([m[0].totals.cash.outFils, m[0].totals.credit.outFils]).toEqual([500, 700]);
  });
  it('a month with nothing is there only when asked for, the cash carried through it', () => {
    expect(bookMonths(b, ['2026-12', '2027-01']).map((x) => [x.month, x.startFils, x.endFils])[1]).toEqual(['2026-12', 12_000, 12_000]);
    expect(bookMonths({ entries: [], cashStartFils: 900 }, ['2027-01'])).toMatchObject([{ month: '2027-01', startFils: 900, endFils: 900 }]);
  });
});
