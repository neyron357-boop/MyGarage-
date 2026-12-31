import { describe, expect, it } from 'vitest';
import { tillDay, type LedgerEntry } from './ledger';

const e = (kind: 'in' | 'out', amountFils: number, more: Partial<LedgerEntry> = {}) => ({ purse: 'cash' as const, date: '2026-12-31', kind, amountFils, ...more });

describe('tillDay — what a day did to the till (v1.145)', () => {
  it('in less out, of that day only', () => {
    expect(tillDay([e('in', 50000), e('out', 12050), e('in', 9900, { date: '2026-12-30' })], '2026-12-31')).toEqual({ netFils: 37950, moves: 2 });
  });
  it('the card, the money past the till and a credit do not move it', () => {
    expect(tillDay([e('in', 50000, { purse: 'card' }), e('out', 700, { purse: 'outside' }), e('out', 900, { purse: 'credit' })], '2026-12-31')).toEqual({ netFils: 0, moves: 0 });
  });
  it('came to nothing — still a day with moves; a closing that agreed — not one', () => {
    expect(tillDay([e('in', 100), e('out', 100)], '2026-12-31')).toEqual({ netFils: 0, moves: 2 });
    expect(tillDay([e('in', 0, { source: 'closing' })], '2026-12-31')).toEqual({ netFils: 0, moves: 0 });
  });
  it("a closing's shortage is the day's too", () => {
    expect(tillDay([e('out', 2500, { source: 'closing' })], '2026-12-31')).toEqual({ netFils: -2500, moves: 1 });
  });
});
