import { describe, expect, it } from 'vitest';
import { slotAt, slotsOf, slotTapped, wholeOf } from './profitDays';

const step = (at: string, came: number, went = 0) => ({ at, in: came, out: went });

describe('the days under the net profit (v1.162, №36 «Сначала дни»)', () => {
  it('a column each day of the whole month — the days to come too', () => {
    expect(wholeOf('month', { from: '2027-02-01', to: '2027-02-03' })).toBe('2027-02-28');
    expect(wholeOf('month', { from: '2026-12-01', to: '2026-12-31' })).toBe('2026-12-31');
    expect(wholeOf('week', { from: '2026-12-28', to: '2027-01-01' })).toBe('2027-01-03');
    expect(wholeOf('custom', { from: '2026-12-05', to: '2026-12-09' })).toBe('2026-12-09');
    const s = slotsOf([step('2027-02-02', 500), step('2027-02-03', 0, 40)], 'day', '2027-02-01', '2027-02-28');
    expect(s).toHaveLength(28);
    expect(s[0]).toEqual({ at: '2027-02-01', in: 0, out: 0, blank: true });
    expect(s[2]).toEqual({ at: '2027-02-03', in: 0, out: 40, blank: false });
  });
  it('months begin with the first that has anything and go over the year', () => {
    expect(slotsOf([step('2026-11', 5), step('2027-01', 7)], 'month', '2020-01-01', '2027-01-15').map((s) => s.at)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
  it('nothing came and nothing went — no columns at all', () => {
    expect(slotsOf([], 'day', '2027-01-01', '2027-01-31')).toEqual([]);
    expect(slotsOf([step('2027-01-02', 0, 0)], 'day', '2027-01-01', '2027-01-31')).toEqual([]);
  });
  it('the column under the finger, held to the ends and to today', () => {
    expect(slotAt(0, 310, 31)).toBe(0);
    expect(slotAt(75, 310, 31)).toBe(7);
    expect(slotAt(-40, 310, 31)).toBe(0);
    expect(slotAt(900, 310, 31)).toBe(30);
    expect(slotAt(300, 310, 31, 5)).toBe(4);
    expect(slotAt(10, 0, 31)).toBe(-1);
    expect(slotAt(10, 310, 0)).toBe(-1);
  });
  it('a tap beside a bar means the bar; on a bar — that very one; far from any — the empty day', () => {
    const days = slotsOf([step('2027-03-08', 900), step('2027-03-12', 300)], 'day', '2027-03-01', '2027-03-31');
    // (ten pixels a day: the 8th — 70…80, the 12th — 110…120)
    expect(slotTapped(days, 75, 310)).toBe(7);
    expect(slotTapped(days, 85, 310)).toBe(7);
    expect(slotTapped(days, 62, 310)).toBe(7);
    expect(slotTapped(days, 100, 310)).toBe(11);
    expect(slotTapped(days, 92, 310)).toBe(7);
    expect(slotTapped(days, 200, 310)).toBe(20);
    // A neighbour with its own money is never skipped for another.
    const two = slotsOf([step('2027-03-08', 1), step('2027-03-09', 9000)], 'day', '2027-03-01', '2027-03-31');
    expect(slotTapped(two, 79, 310)).toBe(7);
  });
  it('a day still to come is not taken, however near', () => {
    const days = slotsOf([step('2027-03-02', 900)], 'day', '2027-03-01', '2027-03-31');
    expect(slotTapped(days, 200, 310, 3)).toBe(-1);
    expect(slotTapped(days, 42, 310, 3)).toBe(2);
    expect(slotTapped(days, 29, 310, 3)).toBe(1);
  });
});
